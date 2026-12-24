/**
 * What a new map leaves alone: the places of players and their things, and the berths of boats. Moves nothing.
 * A parked boat never leaves its place, and the check on foot (map-change-rows.ts) cannot judge it: water is solid there. So a boat has to float
 * where it floats today, on water as open as before, and somebody has to be able to step ashore and come back.
 *
 *   npx tsx scripts/map-change-room.ts --before live-state.json --after candidate-map.json --rows rows.json --out room.json [--shut tiles-report.json]
 *
 * writes `{ boats, deep }`: the boats that would be harmed, and which of the tiles that close have no free tile beside them.
 * `publish.ts` runs it beside itself: a map takes so long to read on a busy machine that the world would hang up on a process that waits for it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { collisionMapForCompiledMapDocument, compileMapDocument, findBoatDismountPosition, parseMapDocumentV3, playerHitboxBounds, resolvedMapBiomeAt, terrainDocumentForMapV3, TILE_SIZE_FIXED, type BoatFacing, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { MAP_CHANGE_TABLES, type MapChangeTable } from '../packages/engine/src/map-change-rows.js';
import type { Row, RowTables } from './map-change-rows.js';

const KINDS: ReadonlySet<string> = new Set(['boat', 'orchard_sloop']), WATER: ReadonlySet<string> = new Set(['water', 'freshwater', 'oasis_water']);
export const isBoat = (row: Row): boolean => KINDS.has(String(row.kind));
export const tileOf = (row: Row): readonly [number, number] => [Math.floor(Number(row.x) / TILE_SIZE_FIXED), Math.floor(Number(row.y) / TILE_SIZE_FIXED)];
/** Animals that find their own way out of a wall. Not horses and camels: they belong to whoever rides them, so the world lets no map wall them in, and
 * while nobody is near they stand still for days. */
const WILD: ReadonlySet<string> = new Set(['chicken', 'rooster', 'pig', 'sheep', 'cow', 'butterfly', 'snail', 'frog', 'duck', 'goose', 'swan', 'mouse', 'capybara', 'scarab', 'vulture', 'bee']);
export const isWildAnimal = (row: Row): boolean => WILD.has(String(row.kind));
const MOUNTS: ReadonlySet<string> = new Set(['horse', 'camel']);
/** A horse or camel that nobody rides. The database writes "nobody" as `[1, []]`. */
export const isFreeMount = ({ kind, rider }: Row): boolean => MOUNTS.has(String(kind)) && (Array.isArray(rider) ? rider[0] !== 0 : rider === undefined || rider === null);
/** Birds that live on the water, swimmers, and what flutters: the world asks no dry ground for them (BUG-224, packages/world/src/map-change-check.ts). */
export const NEEDS_NO_GROUND: ReadonlySet<string> = new Set(['duck', 'goose', 'swan', 'capybara', 'frog', 'butterfly', 'bee']);
/** Wild land animals that must stand on and keep their home on open dry ground. */
export const isLandAnimal = (row: Row): boolean => isWildAnimal(row) && !NEEDS_NO_GROUND.has(String(row.kind));
/** Resting mounts and wild land animals that map release leads aside when a step covers their place or home. */
export const isLedAnimal = (row: Row): boolean => isFreeMount(row) || isLandAnimal(row);
export const homeTileOf = (row: Row): readonly [number, number] | null => row.homeX === undefined || row.homeY === undefined
  ? null : [Math.floor(Number(row.homeX) / TILE_SIZE_FIXED), Math.floor(Number(row.homeY) / TILE_SIZE_FIXED)];
export interface StandingRow { readonly table: MapChangeTable; readonly row: Row; readonly tileX: number; readonly tileY: number }
/** Every row with its tile in the open world, by the columns the check of the world reads. */
export function rowPlaces(tables: RowTables): readonly StandingRow[] {
  return (Object.entries(MAP_CHANGE_TABLES) as [MapChangeTable, readonly { x: string; y: string; fixed?: true; space?: string | null }[]][]).flatMap(([table, places]) => (tables[table] ?? []).flatMap(row => places
    .filter(({ space }) => space === null || Number(row[space ?? 'spaceId'] ?? 0) === 0).map(({ x, y, fixed }) => ({ table, row, tileX: fixed ? Math.floor(Number(row[x]) / TILE_SIZE_FIXED) : Number(row[x]), tileY: fixed ? Math.floor(Number(row[y]) / TILE_SIZE_FIXED) : Number(row[y]) }))));
}
/** An archery target stands with its foot on the line between two tiles; the tile it fills is the one above that line. */
const targetTile = (row: Row): string => `${Math.floor(Number(row.x) / TILE_SIZE_FIXED)},${Math.floor((Number(row.y) - 1) / TILE_SIZE_FIXED)}`;
/** Tiles no tree may go to: whatever stands there, but for people and animals; and every tile a player touches, for the world refuses that tree. */
export function takenTiles(tables: RowTables, without: ReadonlySet<string> = new Set()): ReadonlySet<string> {
  const tile = (value: number) => Math.floor(value / TILE_SIZE_FIXED), touched = (row: Row) => { const { left, right, top, bottom } = playerHitboxBounds({ x: Number(row.x), y: Number(row.y) });
    return [left, right].flatMap(x => [top, bottom].map(y => `${tile(x)},${tile(y)}`)); };
  return new Set(rowPlaces(tables).filter(({ table, row }) => table !== 'world_npc' && !(table === 'world_resource' && without.has(String(row.id)))).flatMap(({ table, row, tileX, tileY }) => [`${tileX},${tileY}`, ...table === 'player_position' ? touched(row) : table === 'world_combat_target' ? [targetTile(row)] : []]));
}
/** The boats of the open world. */
export const boatsIn = (tables: RowTables): readonly Row[] => (tables.world_npc ?? []).filter(row => isBoat(row) && Number(row.spaceId ?? 0) === 0);

/** An area counts as large from here on. */
const LARGE = 400;
function judge(map: MapDocumentV3) {
  const land = { ...collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map))), obstacles: liveMapObjectCollisionObstacles(map) }, things = new Set<string>();
  for (const { left, right, top, bottom } of land.obstacles) for (let y = Math.floor(top / TILE_SIZE_FIXED); y <= Math.floor(bottom / TILE_SIZE_FIXED); y += 1) for (let x = Math.floor(left / TILE_SIZE_FIXED); x <= Math.floor(right / TILE_SIZE_FIXED); x += 1) things.add(`${x},${y}`);
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < map.width && y < map.height && !things.has(`${x},${y}`);
  const water = (x: number, y: number) => inside(x, y) && WATER.has(resolvedMapBiomeAt(map, x, y)), dry = (x: number, y: number) => inside(x, y) && !land.blocked[y * land.width + x];
  const area = (x: number, y: number, holds: (x: number, y: number) => boolean) => {
    if (!holds(x, y)) return 0; const list: (readonly [number, number])[] = [[x, y]], seen = new Set([`${x},${y}`]);
    for (const [px, py] of list) { if (list.length >= LARGE) break; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const at = `${px + dx},${py + dy}`; if (!seen.has(at) && holds(px + dx, py + dy)) { seen.add(at); list.push([px + dx, py + dy]); } } }
    return Math.min(LARGE, list.length);
  };
  return (boat: Row) => {
    const [x, y] = tileOf(boat), shore = findBoatDismountPosition({ x: Number(boat.x), y: Number(boat.y), kind: String(boat.kind) }, String(boat.facing) as BoatFacing, land);
    return { sea: area(x, y, water), shore: shore === null ? 0 : area(Math.floor(shore.x / TILE_SIZE_FIXED), Math.floor(shore.y / TILE_SIZE_FIXED), dry) };
  };
}

/** What nobody can stand on: water, cliffs, walls and things. */
export function solidTiles(map: MapDocumentV3): (x: number, y: number) => boolean {
  const { blocked, width } = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map))), things = new Set<string>();
  for (const box of liveMapObjectCollisionObstacles(map)) for (let y = Math.floor(box.top / TILE_SIZE_FIXED); y <= Math.floor(box.bottom / TILE_SIZE_FIXED); y += 1)
    for (let x = Math.floor(box.left / TILE_SIZE_FIXED); x <= Math.floor(box.right / TILE_SIZE_FIXED); x += 1) things.add(`${x},${y}`);
  return (x, y) => Boolean(blocked[y * width + x]) || things.has(`${x},${y}`);
}

export interface HarmedBoat { readonly id: string; readonly tileX: number; readonly tileY: number; readonly because: string }
/** Asked once for two maps, answered for any rows: the boats the second map would take something from. */
export function boatsUnderMapChange(before: MapDocumentV3, after: MapDocumentV3): (tables: RowTables) => HarmedBoat[] {
  const old = judge(before), next = judge(after);
  return tables => boatsIn(tables).flatMap(boat => {
    const was = old(boat), is = next(boat), [tileX, tileY] = tileOf(boat);
    const because = was.sea > 0 && is.sea === 0 ? 'it would lie on dry ground' : is.sea < was.sea / 2 ? 'its water would be closed off' : is.shore < was.shore / 2 ? 'nobody could step ashore or come back to it' : '';
    return because === '' ? [] : [{ id: String(boat.id), tileX, tileY, because }];
  });
}
export const boatLine = ({ id, tileX, tileY, because }: HarmedBoat): string => `boat ${id} at ${tileX},${tileY} (${because})`;

export interface RoomReport { readonly boats: readonly HarmedBoat[]; readonly deep: readonly string[] }
function main(argv: readonly string[]): void {
  const option = (name: string) => { const at = argv.indexOf(`--${name}`); return at < 0 ? undefined : argv[at + 1]; }, need = (name: string) => { const value = option(name); if (value === undefined) throw new Error(`--${name} is missing`); return value; };
  const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as { mapRow?: { documentJson: string }; tables?: RowTables; rows?: { tileX: number; tileY: number; fate: string }[] };
  const map = (path: string) => { const file = read(path); return parseMapDocumentV3(file.mapRow?.documentJson ?? JSON.stringify(file)); }, after = map(need('after')), shut = option('shut'), deep: string[] = [];
  if (shut !== undefined) { const walled = solidTiles(after); for (const { tileX: x, tileY: y, fate } of read(shut).rows ?? []) if (fate !== 'stays' && walled(x - 1, y) && walled(x + 1, y) && walled(x, y - 1) && walled(x, y + 1)) deep.push(`${x},${y}`); }
  writeFileSync(need('out'), JSON.stringify({ boats: boatsUnderMapChange(map(need('before')), after)(read(need('rows')).tables ?? {}), deep } satisfies RoomReport));
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
