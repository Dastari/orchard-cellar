/**
 * Makes the map of the release: every step of `steps.ts` on the map of the day. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/release-map/make.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Each step runs its own maker with its own checks in <directory>/steps/<step>, one lane for each island side by side. A step that was made from the
 * same map, rows, content, art and code is not made again, so a stopped run goes on where it was. With --walkers-later the rows are those of
 * `quiet-rows.ts`: an animal that takes a step does not make the map again. Then the lanes are put together, and the whole is
 * looked over: the ground rules both ways, and that everything a step placed is there.
 * Writes candidate-map.json, candidate-delta.json, way-back-map.json and release-map.json (the steps, their numbers and seconds) beside live-state.json.
 */
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { activeSurvivalLandmarks, applyMapDocumentDelta, buildContentRegistry, createMapDocumentDelta, mapArrivals, mapDocumentSemanticHash, parseMapDocumentV3, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { islandDoorTiles, wayBackFrom } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { CHANGES } from '../willowharbour-village/publish.js';
import { hiddenTreesStay, mergeLanes, words as wordsOf, type Delta } from './merge.js';
import { quietRows } from './quiet-rows.js';
import { LANES, leftOutSteps, type ReleaseStep } from './steps.js';

const root = fileURLToPath(new URL('../../', import.meta.url)), words = process.argv.slice(2), directory = resolve(words[0] ?? ''), at = words.indexOf('--rows');
if (at < 0 || words[at + 1] === undefined) throw new Error('--rows is missing');
const given = resolve(words[at + 1]!), walkersLater = words.includes('--walkers-later'), leftOut = leftOutSteps(process.env['RELEASE_MAP_LEAVE_OUT']);
const json = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T, sha = (...parts: (string | Buffer)[]) => { const hash = createHash('sha256'); for (const part of parts) hash.update(part).update('\0'); return hash.digest('hex'); };
/** What the steps read. Who walks is looked at by the publisher, with the rows of that minute. */
const rows = walkersLater ? join(directory, 'quiet-rows.json') : given; if (walkersLater) writeFileSync(rows, JSON.stringify({ tables: quietRows(json<{ tables: RowTables }>(given).tables) }), { mode: 0o600 });
const state = json<{ mapRow: { mapId: string; revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] }>(join(directory, 'live-state.json'));
const { registry, report } = buildContentRegistry([...state.contentRows]); if (!report.valid) throw new Error('the live content is not valid');
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), parse = (text: string): MapDocumentV3 => parseMapDocumentV3(text, landmarks), base = parse(state.mapRow.documentJson);
/** The code of the makers too: a mended maker makes its map again. */
const code = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD:scripts', 'HEAD:packages/sim', 'HEAD:packages/engine'], { encoding: 'utf8' }) + execFileSync('git', ['-C', root, 'diff', 'HEAD', '--', 'scripts', 'packages/sim', 'packages/engine'], { encoding: 'utf8', maxBuffer: 1 << 26 });
const same = sha(readFileSync(rows), JSON.stringify(state.contentRows), readFileSync(join(root, 'packages/assets/generated/asset-registry.json')), code);

interface Made { readonly step: ReleaseStep; readonly seconds: number; readonly says: readonly string[]; readonly delta: Delta }
async function makeStep(step: ReleaseStep, documentJson: string): Promise<{ readonly made: Made; readonly documentJson: string }> {
  const folder = join(directory, 'steps', step), key = sha(same, documentJson, String(walkersLater)), kept = join(folder, 'made.json'), result = () => readFileSync(join(folder, 'candidate-map.json'), 'utf8');
  if (step !== 'hidden-forest-paths' && existsSync(kept)) { const old = json<{ key: string; made: Made }>(kept); if (old.key === key) { console.log(`${step}: kept from before`); return { made: old.made, documentJson: result() }; } }
  mkdirSync(folder, { recursive: true, mode: 0o700 }); rmSync(kept, { force: true });
  const before = parse(documentJson), started = Date.now();
  writeFileSync(join(folder, 'live-state.json'), JSON.stringify({ ...state, mapRow: { ...state.mapRow, documentJson, contentHash: mapDocumentSemanticHash(before) } }), { mode: 0o600 });
  const [script, ...rest] = CHANGES[step].make;
  let says: string;
  try { ({ stdout: says } = await promisify(execFile)(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), join(root, script!), folder, '--rows', rows, ...rest, ...(walkersLater ? ['--walkers-later'] : [])], { cwd: root, maxBuffer: 1 << 26 })); }
  catch (error) { const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string }, why = /^(?:\w*Error: )(.*)/mu.exec(stderr)?.[1] ?? `${stdout}\n${stderr}`.trim().slice(-1500); throw new Error(`${step}: ${why}`, { cause: error }); }
  const made: Made = { step, seconds: Math.round((Date.now() - started) / 1000), says: says.trim().split('\n'), delta: json<Delta>(join(folder, 'candidate-delta.json')) };
  writeFileSync(kept, JSON.stringify({ key, made })); rmSync(join(folder, 'live-state.json'));
  console.log(`${step}: ${made.seconds} s\n${made.says.map(line => `  ${line}`).join('\n')}`);
  return { made, documentJson: result() };
}

const lanes = await Promise.allSettled(LANES.map(async ({ island, steps }) => {
  const made: Made[] = []; let documentJson = state.mapRow.documentJson;
  for (const step of steps) if (!leftOut.has(step)) { const next = await makeStep(step, documentJson); documentJson = next.documentJson; made.push(next.made); }
  return { name: island, made, delta: createMapDocumentDelta(base, parse(documentJson)) };
}));
const failed = lanes.flatMap(lane => lane.status === 'rejected' ? [lane.reason instanceof Error ? lane.reason.message : String(lane.reason)] : []); if (failed.length > 0) throw new Error(failed.join('; '));
const done = lanes.flatMap(lane => lane.status === 'fulfilled' ? [lane.value] : []), target = hiddenTreesStay(base, mergeLanes(base, done, parse)), back = wayBackFrom(target, base, islandDoorTiles(registry.spaces), json<{ tables: RowTables }>(rows).tables, mapArrivals(registry, TOPSIDE_SPACE_ID));

for (const [from, to, what] of [[base, target, 'map'], [target, back, 'undo']] as const) { const refusal = terrainPlacementRefusal(from, to); if (refusal !== null) throw new Error(`the ground rules refuse the ${what}: ${JSON.stringify(refusal).slice(0, 600)}`); }
const delta = createMapDocumentDelta(base, target); if (mapDocumentSemanticHash(parse(applyMapDocumentDelta(base, delta))) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');

// Everything a step placed or changed stands in the finished map as the step left it, unless a later step of the same island changed it again.
// A hidden tree has no place of its own any more (`hiddenTreesStay`).
const hidden = new Set(target.generatedSuppressions.map(name => name.replace(/^resource-/u, 'resourcePlacements ')));
const finished = parse(JSON.stringify(target)), empty: MapDocumentV3 = { ...finished, cells: {}, objects: [], prefabs: [], resourcePlacements: [], generatedSuppressions: [], transitions: [], stairRuns: [], decks: [] }, there = wordsOf(createMapDocumentDelta(empty, finished));
const checked = done.flatMap(({ made }) => made.map(({ step, seconds, says, delta: mine }, nth) => {
  const later = new Set(made.slice(nth + 1).flatMap(one => [...wordsOf(one.delta).keys()])), all = [...wordsOf(mine)].filter(([word]) => /^(?:cells|objects|prefabs|resourcePlacements|generatedSuppressions|transitions|stairRuns|decks) /u.test(word)), again = all.filter(([word]) => later.has(word)).length;
  const missing = all.filter(([word, value]) => !later.has(word) && !hidden.has(word) && (value === 'null' ? there.has(word) : there.get(word) !== value)).map(([word]) => word);
  if (missing.length > 0) throw new Error(`${step}: ${missing.length} of ${all.length} things are not in the finished map as the step left them, such as ${missing.slice(0, 8).join('; ')}`);
  const objects = Object.entries((mine.collections?.objects ?? {}) as Record<string, unknown>);
  return { step, seconds, says, tiles: Object.keys(mine.collections?.cells ?? {}).length, placed: objects.filter(([, value]) => value !== null).length, taken: objects.filter(([, value]) => value === null).length, trees: Object.keys(mine.collections?.resourcePlacements ?? {}).length, changedAgain: again };
}));
for (const [file, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['way-back-map.json', back], ['release-map.json', { from: { revision: state.mapRow.revision, contentHash: state.mapRow.contentHash }, content: registry.contentHash, map: mapDocumentSemanticHash(target), steps: checked, leftOut: [...leftOut] }]] as const) writeFileSync(join(directory, file), JSON.stringify(value));
console.log([`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) + ${checked.map(({ step }) => step).join(' + ')} -> ${mapDocumentSemanticHash(target)}`,
  ...checked.map(({ step, seconds, tiles, placed, taken, trees, changedAgain }) => `${step}: ${seconds} s, ${tiles} tiles, ${placed} things placed or changed, ${taken} taken away, ${trees} wild trees; all there${changedAgain > 0 ? ` (${changedAgain} changed again by a later step)` : ''}`)].join('\n'));
