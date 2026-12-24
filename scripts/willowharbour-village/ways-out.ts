/**
 * Ways out of the low shores of Willowharbour that lie shut in below a hill. People can let themselves down a wall, so nobody may end up where no way
 * leads on: the long shore in the north gets one trodden trail up its hill, and four slivers of beach become part of the hill beside them.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/ways-out.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it.
 * `publish.ts --change willow-shores` runs this against a world, with a dry run and an undo. The world needs the release that knows trails.
 * Refuses when the ground is not as it was drawn, when the ground rules refuse the map or its undo, when the ground gets a new fault, when a tile
 * people walk to today or one of the shores cannot be reached, and when anything of a player or a boat would be harmed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRows, buildContentRegistry, createMapDocumentDelta, HEARTH_ISLANDS, mapDocumentSemanticHash, normalizeMapDocumentV3, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type MapDocumentV3, type MapDocumentV3CellOverride, type TerrainTransition } from '../../packages/sim/src/index.js';
import { boatFaultLine, boatReport } from '../boat-ways.js';
import { boatLine, boatsUnderMapChange, solidTiles } from '../map-change-room.js';
import { rowsUnderMapChange, type RowTables } from '../map-change-rows.js';
import { createIslandWalker } from '../native-island-validation.js';

type Tile = readonly [x: number, y: number];
const row = (y: number, from: number, to: number): Tile[] => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y]);
const column = (x: number, from: number, to: number): Tile[] => Array.from({ length: to - from + 1 }, (_, i) => [x, from + i]);

/** The trail climbs the end of the hill sideways: level ground before and behind the step, two tiles deep. */
export const TRAIL_STEP: readonly TerrainTransition[] = [345, 346].map(y => ({ contourLevel: 1, kind: 'slope', direction: 'right', look: 'trail', lowerTileX: 155, lowerTileY: y, upperTileX: 156, upperTileY: y }));
/** Where feet have worn the grass: from the shore, up the step and on into the hill. */
export const TRODDEN: readonly Tile[] = [...column(151, 343, 344), ...row(345, 151, 161), ...column(161, 346, 349)];
/** Ground that changes its height, and the height it has today. The slivers of beach go up to the hill they lie under and turn green like it: on this coast the hills stand in the sea. */
export const GROUND: readonly { readonly tiles: readonly Tile[]; readonly from: number; readonly to: number }[] = [
  { tiles: [...row(346, 154, 155), ...row(347, 151, 155)], from: 1, to: 0 },
  { tiles: [...row(337, 194, 196), ...row(338, 193, 197), ...row(339, 196, 197)], from: 0, to: 1 },
  { tiles: column(218, 379, 380), from: 0, to: 2 }, { tiles: [...column(218, 381, 382), ...column(217, 383, 384)], from: 0, to: 1 }, { tiles: [[212, 372]], from: 0, to: 2 },
];
/** The two halves of the long shore: whoever gets to both gets everywhere on it. */
export const SHORES: readonly Tile[] = [[145, 341], [175, 341]];
const HILL = { surface: 'grass', cliffFamily: 'stone_1', biome: 'meadow' } as const, key = ([x, y]: Tile): string => `${x},${y}`;

export function openShores(map: MapDocumentV3): MapDocumentV3 {
  const cells: Record<string, MapDocumentV3CellOverride> = { ...map.cells }, green = new Set<string>();
  for (const { tiles, from, to } of GROUND) for (const tile of tiles) {
    const was = cells[key(tile)];
    if (was === undefined || (was.elevation ?? 0) !== from || !['meadow', 'beach'].includes(was.biome ?? '')) throw new Error(`the ground at ${key(tile)} is not as it was drawn`);
    if (was.biome === 'beach') green.add(key(tile));
    cells[key(tile)] = to === 0 ? { surface: 'grass', biome: 'meadow' } : { elevation: to, ...HILL };
  }
  for (const tile of TRODDEN) { const was = cells[key(tile)]; if (was?.biome !== 'meadow') throw new Error(`no meadow at ${key(tile)}`); cells[key(tile)] = { ...was, parts: [...was.parts ?? [], { slot: 'path:trodden', family: 'any' }] }; }
  // Beach pebbles do not lie on a green hill.
  const objects = map.objects.filter(({ layer, tileX, tileY }) => layer !== 'ground' || !green.has(`${tileX},${tileY}`));
  return normalizeMapDocumentV3({ ...map, cells, objects, transitions: [...map.transitions, ...TRAIL_STEP] });
}

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), at = words.indexOf('--rows'); if (at < 0 || words[at + 1] === undefined) throw new Error('--rows is missing');
  const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] | null };
  const { tables } = JSON.parse(readFileSync(resolve(words[at + 1]!), 'utf8')) as { tables: RowTables };
  const { registry, report } = buildContentRegistry([...state.contentRows ?? bootstrapContentRows()]); if (!report.valid) throw new Error('the live content is not valid');
  const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(state.mapRow.documentJson, landmarks), target = parseMapDocumentV3(JSON.stringify(openShores(base)), landmarks);
  for (const [from, to, what] of [[base, target, 'map'], [target, base, 'undo']] as const) { const refusal = terrainPlacementRefusal(from, to); if (refusal !== null) throw new Error(`the ground rules refuse the ${what}: ${JSON.stringify(refusal).slice(0, 600)}`); }

  const { minX, minY, maxX, maxY, arrival } = HEARTH_ISLANDS.willowharbour, box = { minX: 130, minY: 330, maxX: 223, maxY: 392 };
  const survey = (map: MapDocumentV3) => new Set(surveyMapDocument(map, box).flatMap(({ kind, detail, tiles }) => tiles.map(tile => `${kind} (${detail}) at ${tile.join(',')}`))), before = survey(base), after = survey(target);
  // A hill that stands in the sea has no border tile. The painted ground draws one, and most of this coast is like that.
  const inSea = 'ground_border_missing (grass_and_sea)', worse = [...after].filter(fault => !before.has(fault) && !fault.startsWith(inSea));
  if (worse.length > 0) throw new Error(`the ground would have ${worse.length} new faults: ${worse.slice(0, 12).join('; ')}`);

  /** Every tile a player walks to from the landing and back again. */
  const reach = (map: MapDocumentV3) => {
    const { walk } = createIslandWalker(map), seen = new Set([`${arrival.tileX},${arrival.tileY}`]), queue: [number, number][] = [[arrival.tileX, arrival.tileY]];
    for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const next = `${x + a},${y + b}`; if (seen.has(next) || x + a < minX || x + a > maxX || y + b < minY || y + b > maxY || !walk(x, y, a, b) || !walk(x + a, y + b, -a, -b)) continue; seen.add(next); queue.push([x + a, y + b]); }
    return seen;
  };
  const walkedBefore = reach(base), walked = reach(target), solid = solidTiles(target), far = SHORES.filter(tile => !walked.has(key(tile))); if (far.length > 0) throw new Error(`nobody can walk to the shore at ${far.map(key).join(' and ')}`);
  const cut = [...walkedBefore].filter(tile => { const [x, y] = tile.split(',').map(Number) as [number, number]; return !walked.has(tile) && !solid(x, y); }); if (cut.length > 0) throw new Error(`${cut.length} open tiles can no longer be reached, such as ${cut.slice(0, 40).join('; ')}`);

  const lost = rowsUnderMapChange(base, target, tables, { minX, minY, maxX, maxY }, [arrival.tileX, arrival.tileY]).rows.filter(({ fate, table }) => fate !== 'stays' && !(words.includes('--walkers-later') && (table === 'player_position' || table === 'world_npc')));
  if (lost.length > 0) throw new Error(`${lost.length} rows of the world need a decision first. The first: ${lost.slice(0, 8).map(one => `${one.label} ${one.what} at ${one.tileX},${one.tileY} (${one.because})`).join('; ')}`);
  const boats = boatsUnderMapChange(base, target)(tables); if (boats.length > 0) throw new Error(`${boats.length} boats need a decision first: ${boats.map(boatLine).join('; ')}`);
  const shut = (map: MapDocumentV3) => new Set(boatReport(map).faults.map(boatFaultLine)), shutBefore = shut(base), shutNow = [...shut(target)].filter(line => !shutBefore.has(line)); if (shutNow.length > 0) throw new Error(`boats lose their way to the sea: ${shutNow.slice(0, 8).join('; ')}`);

  const delta = createMapDocumentDelta(base, target); if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');
  for (const [file, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['way-back-map.json', base]] as const) writeFileSync(join(directory, file), JSON.stringify(value));
  console.log([`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) + ways out of the low shores -> ${mapDocumentSemanticHash(target)}`,
    `${GROUND.reduce((sum, { tiles }) => sum + tiles.length, 0)} tiles change their height, ${base.objects.length - target.objects.length} pebble tiles go, one trail of one step is added`,
    `faults of the ground around it before: ${before.size}, after: ${after.size}; tiles people can walk on before: ${walkedBefore.size}, after: ${walked.size}`].join('\n'));
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
