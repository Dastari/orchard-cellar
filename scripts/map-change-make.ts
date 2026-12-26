/**
 * What every small change of the ground needs that `willowharbour-village/publish.ts` publishes: it reads the map and the rows of the day, makes the
 * change, and writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) into the directory of the day.
 * Offline: reads and writes files, talks to no server. The words are `<directory with live-state.json> --rows rows.json [--walkers-later]`.
 * Refuses when the ground rules refuse the map or its undo, when the ground gets a new fault, when a tile people walk to today or a named one cannot
 * be reached, and when anything of a player or a boat would be harmed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRows, buildContentRegistry, createMapDocumentDelta, mapArrivals, mapDocumentSemanticHash, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { boatFaultLine, boatReport } from './boat-ways.js';
import { boatLine, boatsUnderMapChange, solidTiles } from './map-change-room.js';
import { rowsUnderMapChange, type RowTables } from './map-change-rows.js';
import { createIslandWalker } from './native-island-validation.js';

type Tile = readonly [x: number, y: number];
interface Box { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }
export interface MapChange {
  /** Where people walk, and where they arrive. */ readonly island: Box & { readonly arrival: { readonly tileX: number; readonly tileY: number } };
  /** Where the ground is looked over for faults. */ readonly survey: Box;
  readonly change: (map: MapDocumentV3, tables: RowTables) => MapDocumentV3;
  /** Everybody must get here from the arrival, and back. */ readonly reaches: readonly Tile[];
  /** Tiles that become the edge of a cliff, where nobody stands. */ readonly closes?: () => readonly Tile[];
  /** New faults that begin like this are meant. */ readonly mayBe?: string;
  readonly says: (base: MapDocumentV3, target: MapDocumentV3) => string;
}
const key = ([x, y]: Tile): string => `${x},${y}`;
/** The tiles of the island's doors, and those where people come out of them. The content brings a door before the map does, and keeps it after an undo. */
export function islandDoorTiles(spaces: ContentRegistry['spaces']): ReadonlySet<string> {
  const island = [...spaces.values()].find(({ spaceId }) => spaceId === TOPSIDE_SPACE_ID)?.id;
  return new Set([...spaces.values()].flatMap(({ portals = [] }) => portals.flatMap(({ fromSpace, fromTileX, fromTileY, toSpace, toTileX, toTileY }) => [
    ...(fromSpace === island ? [`${fromTileX},${fromTileY}`] : []), ...(toSpace === island ? [`${toTileX},${toTileY}`] : [])])));
}
const FOUR = [[0, 1], [1, 0], [-1, 0], [0, -1]] as const;
/** Fewer tiles than this that hang together are a gap in a wood, and not the open land. */
const OPEN_LAND = 300;
/** The tiles that stay as `target` has them, because `whole` has a wood, a wall or water on a door that `target` opened: the door and one way from it to the open
 * land, and the open tiles on both sides of it, for in a gap one tile wide everybody catches on the trees. Where people walk in from `arrivals` to a door of
 * `target`, the way ends on ground of `whole` that they walk to as well: a big clearing behind a wood is no way out, and the world refuses such an undo. */
function waysFromDoors(target: MapDocumentV3, whole: MapDocumentV3, doors: ReadonlySet<string>, arrivals: readonly Tile[]): { readonly way: ReadonlySet<string>; readonly sides: ReadonlySet<string> } {
  const now = createIslandWalker(target), then = createIslandWalker(whole), at = (tile: string) => tile.split(',').map(Number) as [number, number], kept = new Set<string>(), sides = new Set<string>();
  /** From `start` over every tile one can walk to and back from, until `done`; the way there. */
  const go = ({ walk }: typeof now, start: string, done: (tile: string, count: number) => boolean): string[] | null => {
    const from = new Map<string, string | null>([[start, null]]);
    for (const tile of from.keys()) {
      if (done(tile, from.size)) { const way: string[] = []; for (let one: string | null = tile; one !== null; one = from.get(one)!) way.push(one); return way; }
      const [x, y] = at(tile); for (const [a, b] of FOUR) { const next = `${x + a},${y + b}`; if (!from.has(next) && walk(x, y, a, b) && walk(x + a, y + b, -a, -b)) from.set(next, tile); }
    }
    return null;
  };
  const open = (tile: string) => go(then, tile, (_, count) => count >= OPEN_LAND) !== null;
  // Kept tiles bring the height of `target`: the way may only end where that is the height of `whole` as well, or it ends at an edge.
  const level = (tile: string) => (target.cells[tile]?.elevation ?? 0) === (whole.cells[tile]?.elevation ?? 0), even = (tile: string) => { const [x, y] = at(tile); return level(tile) && FOUR.every(([a, b]) => level(`${x + a},${y + b}`)); };
  const home = new Set<string>(); for (const start of arrivals) if (!home.has(key(start))) go(then, key(start), tile => { home.add(tile); return false; });
  for (const door of doors) if (!home.has(door)) {
    const out = home.size > 0 ? go(now, door, tile => home.has(tile) && even(tile)) : null;
    // Without a way in `target` either, the door was shut in before the change too.
    for (const tile of out ?? (open(door) ? null : go(now, door, open)) ?? []) { const [x, y] = at(tile); kept.add(tile); for (const [a, b] of FOUR) if (now.walk(x, y, a, b) && now.walk(x + a, y + b, -a, -b)) sides.add(`${x + a},${y + b}`); }
  }
  return { way: kept, sides };
}
const stairPlace = ({ contourLevel, direction, lowerTileX, lowerTileY }: MapDocumentV3['transitions'][number]): string => [contourLevel, direction, lowerTileX, lowerTileY].join();
/** The map to go back to: the one from before. The world still has some old built stairs that it would not take today; one of them that `target` took away
 * comes back as plain steps in the same place, with the same way up, and a lone step beside it comes back one lower. What `target` took off a tile of `doors` stays away: nobody may be shut in a room.
 * A door that `target` opened in a wood or on a height keeps its ground and a way to the open land, with the stairs on it. Wild trees stand hidden under the painted ones; those of `tables` that
 * `target` took off this way, or from right beside it, stay away as well. */
export function wayBackFrom(target: MapDocumentV3, whole: MapDocumentV3, doors: ReadonlySet<string> = new Set(), tables: RowTables = {}, arrivals: readonly Tile[] = []): MapDocumentV3 {
  const { way, sides } = doors.size === 0 || target === whole ? { way: [], sides: [] } : waysFromDoors(target, whole, doors, arrivals), ways = new Set([...way, ...sides]), free = new Set([...doors, ...way]);
  const kept = new Set(target.objects.map(({ id }) => id)), inTheWay = ({ id, tileX, tileY }: MapDocumentV3['objects'][number]) => !kept.has(id) && free.has(`${tileX},${tileY}`);
  const cells = { ...whole.cells }; for (const tile of ways) { const cell = target.cells[tile]; if (cell === undefined) delete cells[tile]; else cells[tile] = cell; }
  const beside = new Set([...ways].flatMap(tile => { const [x, y] = tile.split(',').map(Number) as [number, number]; return [-1, 0, 1].flatMap(a => [-1, 0, 1].map(b => `${x + a},${y + b}`)); }));
  // A stair on this way is kept with its tiles, or the door would end on a ledge. An old one between two of its tiles is no longer there.
  const known = new Set(whole.transitions.map(stairPlace)), onTheWay = ({ lowerTileX, lowerTileY, upperTileX, upperTileY }: MapDocumentV3['transitions'][number]) => ways.has(key([lowerTileX, lowerTileY])) && ways.has(key([upperTileX, upperTileY]));
  const stairs = target.transitions.filter(one => !known.has(stairPlace(one)) && onTheWay(one)), there = new Set(target.transitions.map(stairPlace)), transitions = [...whole.transitions.filter(one => there.has(stairPlace(one)) || !onTheWay(one)), ...stairs];
  const taken = new Set(target.generatedSuppressions), before = new Set(whole.generatedSuppressions), away = ways.size === 0 ? [] : (tables.world_resource ?? []).filter(({ tileX, tileY }) => beside.has(`${String(tileX)},${String(tileY)}`)).map(({ id }) => `resource-${String(id)}`).filter(name => taken.has(name) && !before.has(name));
  const base = ways.size > 0 || whole.objects.some(inTheWay) ? { ...whole, cells, transitions, objects: whole.objects.filter(object => !inTheWay(object)), generatedSuppressions: away.length > 0 ? [...whole.generatedSuppressions, ...away].sort() : whole.generatedSuppressions } : whole;
  const still = new Set(target.transitions.filter(({ kind }) => kind === 'stairs').map(stairPlace));
  let back = base.transitions.every(one => one.kind !== 'stairs' || still.has(stairPlace(one))) ? base : { ...base, transitions: base.transitions.map(one => one.kind === 'stairs' && !still.has(stairPlace(one)) ? { ...one, kind: 'slope' as const } : one) };
  // An old stair may stand beside a lone step at the end of its cliff, which the ground rules would not take today: that step comes back one lower.
  for (let mended = 0; mended < 8; mended += 1) {
    const refusal = terrainPlacementRefusal(target, back), tile = refusal === null ? '' : key([refusal.tileX, refusal.tileY]), cell = back.cells[tile];
    if (refusal === null || cell === undefined || cell.elevation !== refusal.contourLevel) break;
    back = { ...back, cells: { ...back.cells, [tile]: { ...cell, elevation: refusal.contourLevel - 1 } } };
  }
  return back;
}

export function makeMapChange(words: readonly string[], { island: { minX, minY, maxX, maxY, arrival }, survey: box, change, reaches, closes, mayBe, says }: MapChange): void {
  const directory = resolve(words[0] ?? ''), at = words.indexOf('--rows'); if (at < 0 || words[at + 1] === undefined) throw new Error('--rows is missing');
  const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] | null };
  const { tables } = JSON.parse(readFileSync(resolve(words[at + 1]!), 'utf8')) as { tables: RowTables };
  const { registry, report } = buildContentRegistry([...state.contentRows ?? bootstrapContentRows()]); if (!report.valid) throw new Error('the live content is not valid');
  const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(state.mapRow.documentJson, landmarks), target = parseMapDocumentV3(JSON.stringify(change(base, tables)), landmarks), back = wayBackFrom(target, base, islandDoorTiles(registry.spaces), tables, mapArrivals(registry, TOPSIDE_SPACE_ID));
  for (const [from, to, what] of [[base, target, 'map'], [target, back, 'undo']] as const) { const refusal = terrainPlacementRefusal(from, to); if (refusal !== null) throw new Error(`the ground rules refuse the ${what}: ${JSON.stringify(refusal).slice(0, 600)}`); }

  const survey = (map: MapDocumentV3) => new Set(surveyMapDocument(map, box).flatMap(({ kind, detail, tiles }) => tiles.map(tile => `${kind} (${detail}) at ${tile.join(',')}`))), before = survey(base), after = survey(target);
  const worse = [...after].filter(fault => !before.has(fault) && (mayBe === undefined || !fault.startsWith(mayBe)));
  if (worse.length > 0) throw new Error(`the ground would have ${worse.length} new faults: ${worse.slice(0, 12).join('; ')}`);

  /** Every tile a player walks to from the landing and back again. */
  const reach = (map: MapDocumentV3) => {
    const { walk } = createIslandWalker(map), seen = new Set([`${arrival.tileX},${arrival.tileY}`]), queue: [number, number][] = [[arrival.tileX, arrival.tileY]];
    for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const next = `${x + a},${y + b}`; if (seen.has(next) || x + a < minX || x + a > maxX || y + b < minY || y + b > maxY || !walk(x, y, a, b) || !walk(x + a, y + b, -a, -b)) continue; seen.add(next); queue.push([x + a, y + b]); }
    return seen;
  };
  const walkedBefore = reach(base), walked = reach(target), solid = solidTiles(target), closed = new Set((closes?.() ?? []).map(key)), far = reaches.filter(tile => !walked.has(key(tile))); if (far.length > 0) throw new Error(`nobody can walk to ${far.map(key).join(' and ')}`);
  const cut = [...walkedBefore].filter(tile => { const [x, y] = tile.split(',').map(Number) as [number, number]; return !walked.has(tile) && !solid(x, y) && !closed.has(tile); }); if (cut.length > 0) throw new Error(`${cut.length} open tiles can no longer be reached, such as ${cut.slice(0, 40).join('; ')}`);

  const lost = rowsUnderMapChange(base, target, tables, { minX, minY, maxX, maxY }, [arrival.tileX, arrival.tileY]).rows.filter(({ fate, table }) => fate !== 'stays' && !(words.includes('--walkers-later') && (table === 'player_position' || table === 'world_npc')));
  if (lost.length > 0) throw new Error(`${lost.length} rows of the world need a decision first. The first: ${lost.slice(0, 8).map(one => `${one.label} ${one.what} at ${one.tileX},${one.tileY} (${one.because})`).join('; ')}`);
  const boats = boatsUnderMapChange(base, target)(tables); if (boats.length > 0) throw new Error(`${boats.length} boats need a decision first: ${boats.map(boatLine).join('; ')}`);
  const shut = (map: MapDocumentV3) => new Set(boatReport(map).faults.map(boatFaultLine)), shutBefore = shut(base), shutNow = [...shut(target)].filter(line => !shutBefore.has(line)); if (shutNow.length > 0) throw new Error(`boats lose their way to the sea: ${shutNow.slice(0, 8).join('; ')}`);

  const delta = createMapDocumentDelta(base, target); if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');
  for (const [file, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['way-back-map.json', back]] as const) writeFileSync(join(directory, file), JSON.stringify(value));
  console.log([`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) -> ${mapDocumentSemanticHash(target)}`, says(base, target),
    `faults of the ground around it before: ${before.size}, after: ${after.size}; tiles people can walk on before: ${walkedBefore.size}, after: ${walked.size}`].join('\n'));
}
