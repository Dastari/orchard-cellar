import { writeFile, readFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClearAnswer, ClearRequest } from '../packages/world/src/content/old-land-chunks.js';
import { openWorld, rejoinRefresh, settleWithin } from './world-chunk-authority.js';
import { EXIT, PipelineError, PRODUCTION_DATABASE, PRODUCTION_HOST, readTokenFile, redact, sha256Hex } from './world-chunks-publish.js';

/**
 * Chunks of lands that no map needs any more (wiki: Architecture/Large Lands). The world itself decides which those are and what stays
 * (`packages/world/src/content/old-land-chunks.ts`); this only asks, shows the answer and passes on the yes.
 *
 *   WORLD_CHUNKS_TOKEN_FILE=/private/rejoin.json WORLD_CHUNKS_TOKEN_LABEL=<label> npx tsx scripts/land-chunks-clear.ts <command> --host URL --database NAME [--refresh]
 *
 * - `save --space N --out FILE`: writes the manifest of the land as it is shown now. BEFORE the land is published anew: this file is the way back.
 *   The world does not keep it.
 * - `plan [--way-back FILE]... [--without-way-back N]...`: says for each land what would go. Removes nothing.
 * - `remove`, with the same words as the plan: needs LAND_CHUNKS_CLEAR_CONFIRM as the plan printed it, which holds for exactly those chunks in that
 *   database, and a way back (or that there is none) for each land that would lose something. Asks once more afterwards and fails unless nothing old is left.
 *
 * The token comes only from the private file and is never printed. The database of the game is only reached on its own host.
 */
export const USAGE = [
  'usage: WORLD_CHUNKS_TOKEN_FILE=PATH [WORLD_CHUNKS_TOKEN_LABEL=LABEL] land-chunks-clear <command> --host URL --database NAME [--refresh]',
  '  save --space N --out FILE',
  '  plan | remove   [--way-back FILE]... [--without-way-back N]...   (remove needs LAND_CHUNKS_CLEAR_CONFIRM)',
].join('\n');
const usage = (code: string, detail?: string): never => { throw new PipelineError(code, EXIT.usage, detail); };

export interface CliOptions {
  readonly command: 'save' | 'plan' | 'remove';
  readonly host: string; readonly database: string; readonly refresh: boolean;
  readonly tokenFile: string; readonly tokenLabel: string | undefined; readonly confirm: string | undefined;
  readonly wayBack: readonly string[]; readonly withoutWayBack: readonly bigint[];
  readonly space: bigint | null; readonly out: string | null;
}
const land = (text: string): bigint => /^[1-9][0-9]{0,4}$/u.test(text) ? BigInt(text) : usage('invalid_land', text);
const absolute = (path: string): string => isAbsolute(path) ? path : usage('path_must_be_absolute', path);

export function parseCli([command, ...rest]: readonly string[], env: Readonly<Record<string, string | undefined>>): CliOptions {
  if (command !== 'save' && command !== 'plan' && command !== 'remove') return usage('usage', USAGE);
  const given = new Map<string, string[]>(), own = command === 'save' ? ['--space', '--out'] : ['--way-back', '--without-way-back']; let refresh = false;
  for (let at = 0; at < rest.length; at++) {
    const flag = rest[at]!; if (/token|confirm/iu.test(flag)) usage('secrets_and_confirmations_come_from_the_environment');
    if (flag === '--refresh') { refresh = true; continue; }
    const value = rest[++at]; if (value === undefined || value.startsWith('--') || !['--host', '--database', ...own].includes(flag)) usage('usage', USAGE);
    given.set(flag, [...given.get(flag) ?? [], value!]);
  }
  const one = (flag: string): string => { const values = given.get(flag); return values?.length === 1 ? values[0]! : usage('usage', USAGE); };
  const database = one('--database'), tokenFile = env['WORLD_CHUNKS_TOKEN_FILE']; let url: URL;
  try { url = new URL(one('--host')); } catch { return usage('invalid_url'); }
  if (!/^https?:$/u.test(url.protocol) || url.pathname !== '/' || url.search !== '' || url.username !== '' || url.password !== '') usage('invalid_url');
  if (!/^[a-z0-9][a-z0-9-]{2,62}$/u.test(database)) usage('invalid_database');
  if (database === PRODUCTION_DATABASE && url.origin !== PRODUCTION_HOST) usage('production_target_must_be_canonical', PRODUCTION_HOST);
  if (tokenFile === undefined || tokenFile === '') return usage('usage', USAGE);
  return { command, host: url.origin, database, refresh, tokenFile: absolute(tokenFile), tokenLabel: env['WORLD_CHUNKS_TOKEN_LABEL'] || undefined, confirm: env['LAND_CHUNKS_CLEAR_CONFIRM'] || undefined,
    wayBack: (given.get('--way-back') ?? []).map(absolute), withoutWayBack: (given.get('--without-way-back') ?? []).map(land),
    space: command === 'save' ? land(one('--space')) : null, out: command === 'save' ? absolute(one('--out')) : null };
}

/** What `remove` wants to hear: these chunks, in this database. */
export const clearConfirmation = (confirm: string, database: string): string => `clear:${confirm}:${database}`;

export interface LandWorld {
  readonly lost: Promise<never>;
  manifest(space: bigint): { readonly revision: number; readonly manifestJson: string } | null;
  clear(request: ClearRequest): Promise<string>;
  close(): void;
}
export interface RunDeps {
  readonly connect: (target: { readonly host: string; readonly database: string }, token: string) => Promise<LandWorld>;
  readonly readToken: (path: string, label?: string) => Promise<string>;
  readonly refresh: (tokenFile: string, target: { readonly host: string; readonly database: string }) => Promise<void>;
  readonly stdout: (line: string) => void; readonly stderr: (line: string) => void;
}
/** Looking reads every map of the history; removing goes in small steps. */
const TIMEOUT_MS = 600_000;

export async function run(options: CliOptions, deps: RunDeps): Promise<number> {
  const { command, host, database } = options, target = { host, database }; let token: string | undefined;
  const print = (value: unknown): void => deps.stdout(redact(JSON.stringify(value, null, 1), token));
  try {
    const wayBack = await Promise.all(options.wayBack.map(path => readFile(path, 'utf8')));
    if (command === 'remove' && options.confirm === undefined) throw new PipelineError('confirmation_required', EXIT.confirm, 'LAND_CHUNKS_CLEAR_CONFIRM as `plan` prints it');
    if (options.refresh) await deps.refresh(options.tokenFile, target);
    token = await deps.readToken(options.tokenFile, options.tokenLabel); const world = await deps.connect(target, token);
    try {
      if (command === 'save') {
        const shown = world.manifest(options.space!); if (shown === null) throw new PipelineError('land_not_published', EXIT.failed, String(options.space));
        await writeFile(options.out!, shown.manifestJson, { flag: 'wx', mode: 0o600 });
        print({ command, land: Number(options.space), revision: shown.revision, manifestHash: sha256Hex(shown.manifestJson), out: options.out }); return EXIT.ok;
      }
      const ask = async (confirm: string): Promise<ClearAnswer> => JSON.parse(await settleWithin('clear', world.clear({ wayBack, withoutWayBack: options.withoutWayBack, confirm }), world.lost, TIMEOUT_MS)) as ClearAnswer;
      const plan = await ask(''), needed = clearConfirmation(plan.confirm, database);
      if (command === 'plan') { print({ command, database, ...plan, confirm: plan.old === 0 ? null : needed }); return EXIT.ok; }
      if (plan.old === 0) { print({ command, database, ...plan, confirm: null }); return EXIT.ok; }
      // The yes of another plan, or of another database, is no yes.
      if (options.confirm !== needed) throw new PipelineError('confirmation_of_another_plan', EXIT.confirm, 'run `plan` again and look at what it says now');
      const { removed } = await ask(plan.confirm), after = await ask('');
      print({ command, database, removed, before: plan.lands, after: after.lands, left: after.old }); return after.old === 0 ? EXIT.ok : EXIT.failed;
    } finally { world.close(); }
  } catch (error) {
    deps.stderr(`[land-chunks-clear] ${command} failed: ${redact((error instanceof Error ? error.message : String(error)).split('\n')[0]!.slice(0, 300), token)}`);
    return error instanceof PipelineError ? error.exitCode : EXIT.unexpected;
  }
}

async function connectLandWorld(target: { readonly host: string; readonly database: string }, token: string): Promise<LandWorld> {
  const { connection, lost, close } = await openWorld(target, token, tables => [tables.worldChunkShadow]);
  return { lost, close, manifest: space => connection.db.worldChunkShadow.spaceId.find(space) ?? null,
    clear: ({ wayBack, withoutWayBack, confirm }) => connection.procedures.clearLandChunks({ wayBack: [...wayBack], withoutWayBack: [...withoutWayBack], confirm }) };
}
const REAL_DEPS: RunDeps = { connect: connectLandWorld, readToken: readTokenFile, refresh: rejoinRefresh, stdout: line => console.log(line), stderr: line => console.error(line) };

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = EXIT.unexpected; // if Node ever ends before an answer has come
  (async () => run(parseCli(process.argv.slice(2), process.env), REAL_DEPS))().then(code => process.exit(code), (error: unknown) => {
    console.error(`[land-chunks-clear] ${error instanceof Error ? error.message : String(error)}`); process.exit(error instanceof PipelineError ? error.exitCode : EXIT.unexpected); });
}
