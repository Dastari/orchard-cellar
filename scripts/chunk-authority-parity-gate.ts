import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRuntimeManifest } from '../packages/sim/src/chunk-runtime.js';
import {
  compareManifests, connectWorld, loadMaterialized, materializeLiveRows, readLiveRows, readTokenFile, subscribeChunkInputs,
  type LiveRows, type ManifestComparison, type MaterializedChunks,
} from './chunk-authority-live-rows.js';

/**
 * Static-world live-row parity gate (release time, before any head or blob publish).
 *
 * READ-ONLY. It connects with a credentialed SDK connection, subscribes to the public
 * `live_map_document`, `content_definition`, `content_head`, `world_chunk_shadow` and
 * `world_chunk_head` tables, copies the rows, and disconnects. It never calls a reducer
 * or a procedure. It then runs
 * `materialize-world-chunks.ts --input <row> --content-rows <rows>` (which fails unless
 * chunk and authority parity against the server oracle pass) and compares the heads it
 * produces (the whole canonical manifest: every head, the map source and all metadata
 * the runtime reads) with:
 *
 * - `--candidate DIR` (required to pass): the materialized output the release would
 *   stage and publish (`manifest.json` and blobs). Build the candidate and run the gate
 *   with the same `--atlas-index` / `--asset-revision` inputs, or the blob hashes differ.
 *   Without a candidate the gate still materializes and reports, but never passes
 *   (`no_candidate`).
 * - the manifest currently published on the world (reported; a first publish has none).
 *   With `--require-published` it must exist and equal the live-row materialization too
 *   (`published.vsLive.equal`): the check after a publish that what the world serves is
 *   exactly what the live rows produce (S5c runbook gap G8).
 *
 * The connection is a full sign-in for the credential's identity, not a passive read.
 * `client_connected` runs: it writes connection audit rows, statistics and time played,
 * marks the player online and posts a chat notice; on disconnect the world returns the
 * player's inventory cursor and cancels any trade, fishing cast or bow charge. Use the
 * agent development account (`orchard-agent-dev`, the account the release credential
 * handoff uses) while it is not in play, never a player's account.
 *
 * The token comes from the file named by `CHUNK_PARITY_TOKEN_FILE` (optionally
 * `CHUNK_PARITY_TOKEN_LABEL` for a rejoin credential file). It is never printed.
 *
 *   CHUNK_PARITY_TOKEN_FILE=/private/path npm run world:chunks:parity-gate -- \
 *     --host https://HOST --database DATABASE --candidate DIR \
 *     [--atlas-index PATH] [--asset-revision REV] [--out DIR] [--require-published]
 */

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

export interface ParityGateOptions {
  readonly host: string;
  readonly database: string;
  readonly tokenFile: string;
  readonly tokenLabel: string | undefined;
  readonly candidate: string | null;
  readonly atlasIndex: string | undefined;
  readonly assetRevision: string | undefined;
  readonly out: string;
  /** Fail unless the published manifest exists and equals the live-row materialization. */
  readonly requirePublished: boolean;
}

export class ParityGateUsageError extends Error {}

const USAGE = 'Usage: CHUNK_PARITY_TOKEN_FILE=PATH tsx scripts/chunk-authority-parity-gate.ts --host URL --database NAME --candidate DIR [--atlas-index PATH] [--asset-revision REV] [--out DIR] [--require-published]';

export function parseParityGateArgs(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): ParityGateOptions {
  const known = new Set(['--host', '--database', '--candidate', '--out', '--atlas-index', '--asset-revision']);
  const values = new Map<string, string>();
  let requirePublished = false;
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index]!, value = argv[index + 1];
    if (flag === '--require-published') { requirePublished = true; index -= 1; continue; }
    // Tokens only ever come from a file: a token on the command line would show in `ps`.
    if (/token/iu.test(flag)) throw new ParityGateUsageError('pass the token file with CHUNK_PARITY_TOKEN_FILE, never on the command line');
    if (!known.has(flag) || value === undefined || value.startsWith('--')) throw new ParityGateUsageError(USAGE);
    values.set(flag, value);
  }
  const host = values.get('--host'), database = values.get('--database'), tokenFile = env['CHUNK_PARITY_TOKEN_FILE'];
  if (host === undefined || database === undefined || tokenFile === undefined || tokenFile.length === 0) throw new ParityGateUsageError(USAGE);
  try {
    const url = new URL(host);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error();
  } catch {
    throw new ParityGateUsageError('invalid --host');
  }
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-');
  return {
    host, database, tokenFile, tokenLabel: env['CHUNK_PARITY_TOKEN_LABEL'],
    candidate: values.get('--candidate') ?? null,
    atlasIndex: values.get('--atlas-index'),
    assetRevision: values.get('--asset-revision'),
    out: values.get('--out') ?? resolve(REPO_ROOT, 'output', `chunk-parity-gate-${stamp}`),
    requirePublished,
  };
}

export interface ParityGateReport {
  readonly schema: 1;
  readonly passed: boolean;
  readonly failures: readonly string[];
  readonly target: { readonly host: string; readonly database: string };
  readonly readAt: string;
  readonly liveRows: {
    readonly mapRevision: number | null;
    readonly mapHash: string | null;
    readonly contentHead: LiveRows['contentHead'];
    readonly contentRows: number | 'bootstrap';
  };
  readonly materialized: MaterializedChunks['summary'] & { readonly materializeMs: number; readonly chunks: number } | null;
  readonly registryMatchesContentHead: boolean | null;
  readonly candidate: ManifestComparison | null;
  readonly published: {
    readonly shadowRevision: number | null;
    readonly heads: number;
    readonly vsLive: ManifestComparison | null;
    /** Whether `--require-published` made `vsLive.equal` a pass condition. */
    readonly required: boolean;
  };
}

function comparisonParts(comparison: ManifestComparison): string {
  const parts = [
    ...(comparison.heads.differences.length > 0 ? [`${comparison.heads.differences.length} chunk head(s)`] : []),
    ...(comparison.heads.source.equal ? [] : ['map source']),
    ...(comparison.fields.length > 0 ? [`fields ${comparison.fields.join(',')}`] : []),
    ...(comparison.metadata.length > 0 ? [`metadata ${comparison.metadata.join(',')}`] : []),
  ];
  return parts.length > 0 ? parts.join('; ') : 'canonical JSON';
}

/** Pure decision over the gathered inputs, so the gate's pass rule is unit-tested. */
export function parityGateReport(input: {
  readonly target: { readonly host: string; readonly database: string };
  readonly readAt: string;
  readonly rows: LiveRows;
  readonly live: Pick<MaterializedChunks, 'summary' | 'manifest' | 'materializeMs'> | null;
  readonly materializeError: string | null;
  readonly candidate: Pick<MaterializedChunks, 'manifest'> | null;
  readonly requirePublished?: boolean;
}): ParityGateReport {
  const failures: string[] = [];
  if (input.rows.mapRow === null) failures.push('the world has no live map row');
  if (input.materializeError !== null) failures.push(`materialize: ${input.materializeError}`);
  const live = input.live;
  const registryMatchesContentHead = live === null || input.rows.contentHead === null ? null : live.summary.contentHash === input.rows.contentHead.contentHash;
  if (registryMatchesContentHead === false) failures.push('the materialized registry content hash differs from content_head');
  if (input.candidate === null) failures.push('no_candidate: pass --candidate DIR (the materialized output the release would publish)');
  const candidate = live === null || input.candidate === null ? null : compareManifests(input.candidate.manifest, live.manifest);
  if (candidate !== null && !candidate.equal) {
    failures.push(`candidate manifest differs from the live-row materialization (${comparisonParts(candidate)})`);
  }
  const shadow = input.rows.published.shadow;
  let vsLive: ManifestComparison | null = null;
  if (live !== null && shadow !== null) {
    try {
      vsLive = compareManifests(validateRuntimeManifest(JSON.parse(shadow.manifestJson)), live.manifest);
    } catch (error) {
      failures.push(`published manifest unreadable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (input.requirePublished === true && live !== null) {
    if (shadow === null) failures.push('require_published: the world has no published manifest');
    else if (vsLive !== null && !vsLive.equal) failures.push(`require_published: the published manifest differs from the live-row materialization (${comparisonParts(vsLive)})`);
  }
  return {
    schema: 1,
    passed: failures.length === 0 && live !== null,
    failures,
    target: input.target,
    readAt: input.readAt,
    liveRows: {
      mapRevision: input.rows.mapRow?.revision ?? null,
      mapHash: input.rows.mapRow?.contentHash ?? null,
      contentHead: input.rows.contentHead,
      contentRows: input.rows.contentRows?.length ?? 'bootstrap',
    },
    materialized: live === null ? null : { ...live.summary, materializeMs: live.materializeMs, chunks: live.manifest.chunks.length },
    registryMatchesContentHead,
    candidate,
    published: { shadowRevision: shadow?.revision ?? null, heads: input.rows.published.heads.length, vsLive, required: input.requirePublished === true },
  };
}

/** Reads the rows with one short-lived connection. Subscriptions only: no reducer or procedure call. */
async function readRowsOnce(options: ParityGateOptions): Promise<LiveRows> {
  const token = await readTokenFile(options.tokenFile, options.tokenLabel);
  const world = await connectWorld({ host: options.host, database: options.database }, token);
  try {
    await subscribeChunkInputs(world);
    return readLiveRows(world);
  } finally {
    world.connection.disconnect();
  }
}

export async function main(argv: readonly string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const options = parseParityGateArgs(argv, env);
  await mkdir(options.out, { recursive: true, mode: 0o700 });
  const candidate = options.candidate === null ? null : await loadMaterialized(options.candidate);
  const readAt = new Date().toISOString();
  const rows = await readRowsOnce(options);
  let live: MaterializedChunks | null = null, materializeError: string | null = null;
  try {
    live = await materializeLiveRows(rows, resolve(options.out, 'live'), {
      ...(options.atlasIndex === undefined ? {} : { atlasIndex: options.atlasIndex }),
      ...(options.assetRevision === undefined ? {} : { assetRevision: options.assetRevision }),
      ...(options.candidate === null ? {} : { picturesOf: resolve(options.candidate) }),
    });
  } catch (error) {
    materializeError = error instanceof Error ? error.message.split('\n')[0]!.slice(0, 400) : String(error);
  }
  const report = parityGateReport({ target: { host: options.host, database: options.database }, readAt, rows, live, materializeError, candidate,
    requirePublished: options.requirePublished });
  await writeFile(resolve(options.out, 'parity-gate.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  console.log(JSON.stringify({ passed: report.passed, failures: report.failures, report: resolve(options.out, 'parity-gate.json'),
    chunks: report.materialized?.chunks ?? null, candidateEqual: report.candidate?.equal ?? null, publishedShadowRevision: report.published.shadowRevision,
    publishedEqual: report.published.vsLive?.equal ?? null, publishedRequired: report.published.required }));
  return report.passed ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => process.exit(code), (error: unknown) => {
    console.error(`[chunk-parity-gate] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  });
}
