/** The whole change of the main island, made from the map and the rows of the day. Pure: reads and writes nothing. */
import { collisionMapForCompiledMapDocument, compileMapDocument, normalizeMapDocumentV3, terrainDocumentForMapV3, TILE_SIZE_FIXED, type MapDocumentV3, type MapPrefabDocumentV2, type MapResourcePlacement, type TerrainFault } from '../../packages/sim/src/index.js';
import { liveMapObjectCollisionObstacles } from '../../packages/engine/src/live-map-runtime.js';
import type { Row, RowTables } from '../map-change-rows.js';
import { type Ground, GroundPlan, inMainIsland, key } from './ground.js';
import { FALL, mendMainIsland } from './mend.js';

export const FALL_ART = 'prop_cf_cliff_waterfall';
const FALL_PREFAB = 'main-island-cliff-waterfall', FALL_OBJECT = 'main-island-spring-fall';
export interface ArtEntry { readonly assetId: number; readonly name: string }
export interface MovedTree { readonly id: string; readonly kind: string; readonly from: readonly [number, number]; readonly to: readonly [number, number] }
export interface MainIslandChange { readonly document: MapDocumentV3; readonly plan: GroundPlan; readonly moved: readonly MovedTree[]; readonly faultsBefore: readonly TerrainFault[]; readonly faultsAfter: readonly TerrainFault[] }

/** The world lets a map move these, and nothing else. */
export const isWildTree = (row: Row): boolean => /^tree_/u.test(String(row.kind));
const AREA: readonly (readonly [number, number])[] = Array.from({ length: 25 * 25 }, (_, i) => [i % 25 - 12, Math.floor(i / 25) - 12] as const)
  .sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2 || a[1] - b[1] || a[0] - b[0]);

export function solidTiles(map: MapDocumentV3): (x: number, y: number) => boolean {
  const { blocked, width } = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map))), things = new Set<string>();
  for (const box of liveMapObjectCollisionObstacles(map)) for (let y = Math.floor(box.top / TILE_SIZE_FIXED); y <= Math.floor(box.bottom / TILE_SIZE_FIXED); y += 1)
    for (let x = Math.floor(box.left / TILE_SIZE_FIXED); x <= Math.floor(box.right / TILE_SIZE_FIXED); x += 1) things.add(key(x, y));
  return (x, y) => Boolean(blocked[y * width + x]) || things.has(key(x, y));
}

function withFall(map: MapDocumentV3, art: ArtEntry, assetRegistryRevision: string): MapDocumentV3 {
  const prefab: MapPrefabDocumentV2 = {
    schemaVersion: 2, kind: 'map_prefab', id: FALL_PREFAB, title: FALL_ART, width: 3, height: 5, tileSize: 16, pivot: { tileX: 1, tileY: 1 }, revision: 1, assetRegistryRevision, tags: ['authored.scenery'],
    collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' }, behaviors: [{ kind: 'static' }], cells: [],
    placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'animation', name: 'flow', frameIndex: 0 }, tileX: 1, tileY: 1, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
  };
  return { ...map, prefabs: [...map.prefabs, prefab],
    objects: [...map.objects, { id: FALL_OBJECT, prefabId: FALL_PREFAB, prefabRevision: 1, tileX: FALL[0], tileY: FALL[1], elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true }] };
}

/** Wild trees that would stand in water, in a cliff or on a ledge nobody can climb go to the nearest free ground of their own kind. */
function moveTrees(before: MapDocumentV3, after: MapDocumentV3, plan: GroundPlan, tables: RowTables): MovedTree[] {
  const was = solidTiles(before), solid = solidTiles(after), taken = new Set<string>(), moved: MovedTree[] = [];
  for (const rows of Object.values(tables)) for (const row of rows) if (Number(row.spaceId ?? 0) === 0) taken.add(row.tileX === undefined ? key(Math.floor(Number(row.x) / TILE_SIZE_FIXED), Math.floor(Number(row.y) / TILE_SIZE_FIXED)) : key(Number(row.tileX), Number(row.tileY)));
  const stairs = after.transitions.map(({ lowerTileX, lowerTileY }) => [lowerTileX, lowerTileY] as const);
  const slope = (x: number, y: number) => AREA.slice(0, 25).some(([dx, dy]) => plan.level(x + dx, y + dy) !== plan.level(x, y));
  const roomAt = (x: number, y: number, ground: Ground, apart: number) => inMainIsland(x, y) && plan.ground(x, y) === ground && !solid(x, y) && !slope(x, y) && !AREA.slice(0, apart).some(([dx, dy]) => taken.has(key(x + dx, y + dy)))
    && !AREA.slice(0, 9).some(([dx, dy]) => plan.ground(x + dx, y + dy) === 'fresh_water' || plan.ground(x + dx, y + dy) === 'sea')
    && !stairs.some(([sx, sy]) => Math.abs(sx - x) <= 3 && Math.abs(sy - y) <= 3);
  for (const row of [...tables.world_resource ?? []].sort((a, b) => Number(a.id) - Number(b.id))) {
    const x = Number(row.tileX), y = Number(row.tileY);
    if (!isWildTree(row) || Number(row.spaceId ?? 0) !== 0 || !inMainIsland(x, y) || was(x, y) || !solid(x, y) && !(slope(x, y) && plan.level(x, y) > plan.levelBefore(x, y))) continue;
    // Clear of its neighbours where it can be, and in a dense wood at least on a tile of its own.
    const near = AREA.map(([dx, dy]) => [x + dx, y + dy] as const), ground = plan.groundBefore(x, y), spot = near.find(([tx, ty]) => roomAt(tx, ty, ground, 9)) ?? near.find(([tx, ty]) => roomAt(tx, ty, ground, 1));
    if (spot === undefined) throw new Error(`no room near ${x},${y} for ${String(row.kind)}`);
    taken.delete(key(x, y)); taken.add(key(...spot)); moved.push({ id: String(row.id), kind: String(row.kind), from: [x, y], to: spot });
  }
  return moved;
}

/** `tables` are the rows of the world: whatever is not a wild tree keeps its tile dry, or wet, as it is. So do `places`, such as the travel stones. */
export function changeMainIsland(map: MapDocumentV3, tables: RowTables, places: readonly (readonly [number, number])[], art: ArtEntry, assetRegistryRevision: string): MainIslandChange {
  if (map.objects.some(({ id }) => id === FALL_OBJECT)) throw new Error('the main island is already mended');
  const keep = new Set<string>([...places.map(([x, y]) => key(x, y)), ...map.objects.map(({ tileX, tileY }) => key(tileX, tileY)),
    ...Object.values(tables).flatMap(rows => rows.filter(row => row.tileX !== undefined && Number(row.spaceId ?? 0) === 0 && !isWildTree(row)).map(row => key(Number(row.tileX), Number(row.tileY))))]);
  const plan = new GroundPlan(map), faultsBefore = plan.faults(); mendMainIsland(plan, keep);
  const ground = withFall(plan.document(), art, assetRegistryRevision), moved = moveTrees(map, ground, plan, tables), earlier = new Map((map.resourcePlacements ?? []).map(placement => [placement.id, placement]));
  const placements = new Map<string, MapResourcePlacement>(earlier);
  for (const { id, from, to } of moved) { const first = earlier.get(id); placements.set(id, { id, originTileX: first?.originTileX ?? from[0], originTileY: first?.originTileY ?? from[1], tileX: to[0], tileY: to[1] }); }
  return { document: normalizeMapDocumentV3({ ...ground, ...(placements.size > 0 ? { resourcePlacements: [...placements.values()] } : {}) }), plan, moved, faultsBefore, faultsAfter: plan.faults(FALL) };
}
