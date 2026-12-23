/**
 * What a new map does to boats. A parked boat never leaves its place, and the check on foot cannot judge it: water is solid there. So a boat has to
 * float where it floats today, on water as open as before, and somebody has to be able to step ashore and come back. Moves nothing.
 */
import { collisionMapForCompiledMapDocument, compileMapDocument, findBoatDismountPosition, resolvedMapBiomeAt, terrainDocumentForMapV3, TILE_SIZE_FIXED, type BoatFacing, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import type { Row, RowTables } from './map-change-rows.js';

const KINDS: ReadonlySet<string> = new Set(['boat', 'orchard_sloop']), WATER: ReadonlySet<string> = new Set(['water', 'freshwater', 'oasis_water']);
export const isBoat = (row: Row): boolean => KINDS.has(String(row.kind));
export const tileOf = (row: Row): readonly [number, number] => [Math.floor(Number(row.x) / TILE_SIZE_FIXED), Math.floor(Number(row.y) / TILE_SIZE_FIXED)];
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
