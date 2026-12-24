/** The whole change of the main island, made from the map and the rows of the day. Pure: reads and writes nothing. */
import { normalizeMapDocumentV3, TILE_SIZE_FIXED, type MapDocumentV3, type MapPrefabDocumentV2, type MapResourcePlacement, type TerrainFault } from '../../packages/sim/src/index.js';
import { boatsIn, isWildAnimal, rowPlaces, solidTiles, takenTiles, tileOf } from '../map-change-room.js';
import type { Row, RowTables } from '../map-change-rows.js';
export { solidTiles } from '../map-change-room.js';
import { type Ground, GroundPlan, inMainIsland, key } from './ground.js';
import { FALL, mendHills, mendMainIsland } from './mend.js';
import { mendOases } from './oases.js';
import { placeRocks } from './rocks.js';

export const FALL_ART = 'prop_cf_cliff_waterfall';
const FALL_PREFAB = 'main-island-cliff-waterfall', FALL_OBJECT = 'main-island-spring-fall';
export interface ArtEntry { readonly assetId: number; readonly name: string; readonly animations?: Readonly<Record<string, unknown>> }
export interface MovedTree { readonly id: string; readonly kind: string; readonly from: readonly [number, number]; readonly to: readonly [number, number] }
/** What stays as it is besides the rows: single tiles, and whole areas such as a camp with its surroundings. */
export interface Fixed { readonly tiles: readonly (readonly [number, number])[]; readonly areas: readonly { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }[] }
export interface MainIslandChange { readonly document: MapDocumentV3; readonly plan: GroundPlan; readonly moved: readonly MovedTree[]; readonly rocks: number; readonly faultsBefore: readonly TerrainFault[]; readonly faultsAfter: readonly TerrainFault[] }

/** Birds that live on the water. They sit still there, so their lake keeps its water under them. */
export const WATER_BIRDS: ReadonlySet<string> = new Set(['duck', 'goose', 'swan']);
/** These need their own tile, not the coast around it as it is. */
const LOOSE: ReadonlySet<string> = new Set(['world_resource', 'world_npc', 'player_position', 'player_spawn', 'memory_mark', 'rogue_run_member', 'world_item']);
/** People step out of a boat up to three tiles far. */
const BERTH = 4;
/** The world lets a map move these, and nothing else. */
export const isWildTree = (row: Row): boolean => /^tree_/u.test(String(row.kind));
const AREA: readonly (readonly [number, number])[] = Array.from({ length: 25 * 25 }, (_, i) => [i % 25 - 12, Math.floor(i / 25) - 12] as const)
  .sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2 || a[1] - b[1] || a[0] - b[0]);

function withFall(map: MapDocumentV3, art: ArtEntry, assetRegistryRevision: string): MapDocumentV3 {
  const prefab: MapPrefabDocumentV2 = {
    schemaVersion: 2, kind: 'map_prefab', id: FALL_PREFAB, title: FALL_ART, width: 3, height: 5, tileSize: 16, pivot: { tileX: 1, tileY: 1 }, revision: 1, assetRegistryRevision, tags: ['authored.scenery'],
    collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' }, behaviors: [{ kind: 'static' }], cells: [],
    placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'animation', name: 'flow', frameIndex: 0 }, tileX: 1, tileY: 1, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
  };
  return { ...map, prefabs: [...map.prefabs, prefab],
    objects: [...map.objects, { id: FALL_OBJECT, prefabId: FALL_PREFAB, prefabRevision: 1, tileX: FALL[0], tileY: FALL[1], elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true }] };
}

/** Wild trees that would stand in water, under a rock, in a cliff, on a ledge nobody can climb or, but for palms, on sand go to the nearest free ground of their own kind. */
function moveTrees(before: MapDocumentV3, after: MapDocumentV3, plan: GroundPlan, tables: RowTables, open: (x: number, y: number) => boolean = () => true): MovedTree[] {
  const was = solidTiles(before), solid = solidTiles(after), placed = new Map((before.resourcePlacements ?? []).map(entry => [entry.id, entry])), hidden = new Set(before.generatedSuppressions);
  const taken = new Set<string>(takenTiles(tables, new Set([...placed.keys(), ...[...hidden].filter(id => id.startsWith('resource-')).map(id => id.slice(9))]))), moved: MovedTree[] = [];
  for (const { table, row, tileX, tileY } of rowPlaces(tables)) if (table !== 'world_resource' || (!placed.has(String(row.id)) && !hidden.has(`resource-${String(row.id)}`))) taken.add(key(tileX, tileY));
  for (const { tileX, tileY } of placed.values()) taken.add(key(tileX, tileY));
  const stairs = after.transitions.map(({ lowerTileX, lowerTileY }) => [lowerTileX, lowerTileY] as const);
  const slope = (x: number, y: number) => AREA.slice(0, 25).some(([dx, dy]) => plan.level(x + dx, y + dy) !== plan.level(x, y));
  const roomAt = (x: number, y: number, ground: Ground, apart: number) => inMainIsland(x, y) && open(x, y) && plan.ground(x, y) === ground && !solid(x, y) && !slope(x, y) && !AREA.slice(0, apart).some(([dx, dy]) => taken.has(key(x + dx, y + dy)))
    && !AREA.slice(0, 9).some(([dx, dy]) => plan.ground(x + dx, y + dy) === 'fresh_water' || plan.ground(x + dx, y + dy) === 'sea')
    && !stairs.some(([sx, sy]) => Math.abs(sx - x) <= 3 && Math.abs(sy - y) <= 3);
  // The waterline of a pool runs through the shore tiles that touch it, so a tree there has its foot in the water.
  const byPool = (x: number, y: number) => AREA.slice(0, 9).some(([dx, dy]) => plan.biome(x + dx, y + dy) === 'oasis_water');
  for (const row of [...tables.world_resource ?? []].sort((a, b) => Number(a.id) - Number(b.id))) {
    if (hidden.has(`resource-${String(row.id)}`)) continue;
    const at = placed.get(String(row.id)), x = at?.tileX ?? Number(row.tileX), y = at?.tileY ?? Number(row.tileY);
    const sand = row.kind !== 'tree_palm' && (plan.ground(x, y) === 'beach' && plan.groundBefore(x, y) !== 'beach' || plan.biome(x, y) === 'desert_shore' && plan.groundBefore(x, y) !== 'desert' && row.kind !== 'tree_acacia');
    if (!isWildTree(row) || Number(row.spaceId ?? 0) !== 0 || !inMainIsland(x, y) || was(x, y) || !solid(x, y) && !sand && !byPool(x, y) && !(slope(x, y) && plan.level(x, y) > plan.levelBefore(x, y))) continue;
    // On the shore of a pool a step back is enough, and palms and acacias may stay on the sand.
    if (byPool(x, y)) {
      const kinds: readonly Ground[] = sand || row.kind !== 'tree_palm' && row.kind !== 'tree_acacia' ? ['dry_grass', 'grass'] : ['desert', 'dry_grass', 'grass'];
      const back = [5, 1].reduce<readonly [number, number] | undefined>((found, apart) => found ?? AREA.map(([dx, dy]) => [x + dx, y + dy] as const).find(([tx, ty]) => !byPool(tx, ty) && kinds.some(kind => roomAt(tx, ty, kind, apart))), undefined);
      if (back === undefined) throw new Error(`no room on the shore near ${x},${y} for ${String(row.kind)}`);
      taken.delete(key(x, y)); taken.add(key(...back)); moved.push({ id: String(row.id), kind: String(row.kind), from: [x, y], to: back }); continue;
    }
    // Clear of its neighbours where it can be, and in a dense wood at least on a tile of its own.
    const near = AREA.map(([dx, dy]) => [x + dx, y + dy] as const), ground = plan.groundBefore(x, y), others = (['dry_grass', 'grass'] as const).filter(other => other !== ground);
    const spot = [9, 1].flatMap(apart => [ground, ...others].map(kind => [apart, kind] as const)).reduce<readonly [number, number] | undefined>((found, [apart, kind]) => found ?? near.find(([tx, ty]) => roomAt(tx, ty, kind, apart)), undefined);
    if (spot === undefined && sand && !solid(x, y)) continue;
    if (spot === undefined) throw new Error(`no room near ${x},${y} for ${String(row.kind)}`);
    taken.delete(key(x, y)); taken.add(key(...spot)); moved.push({ id: String(row.id), kind: String(row.kind), from: [x, y], to: spot });
  }
  return moved;
}

/** The map with this ground, with every moved tree at its new place and still known by its first one. */
function withTrees(map: MapDocumentV3, ground: MapDocumentV3, moved: readonly MovedTree[]): MapDocumentV3 {
  const earlier = new Map((map.resourcePlacements ?? []).map(placement => [placement.id, placement])), placements = new Map<string, MapResourcePlacement>(earlier);
  for (const { id, from, to } of moved) { const first = earlier.get(id); placements.set(id, { id, originTileX: first?.originTileX ?? from[0], originTileY: first?.originTileY ?? from[1], tileX: to[0], tileY: to[1] }); }
  return normalizeMapDocumentV3({ ...ground, ...(placements.size > 0 ? { resourcePlacements: [...placements.values()] } : {}) });
}
/** The way back: the map as it was, but for the stairs. The world still carries stairs beside the end of a cliff, yet takes no new ones, so the mended stairs stay. */
export function wayBack(map: MapDocumentV3, tables: RowTables): MapDocumentV3 {
  const plan = new GroundPlan(map); mendHills(plan); const ground = plan.document();
  return withTrees(map, ground, moveTrees(map, ground, plan, tables));
}

/** `tables` are the rows of the world: whatever is not a wild tree keeps its tile dry, or wet, as it is. So does everything in `fixed`. */
export function changeMainIsland(map: MapDocumentV3, tables: RowTables, fixed: Fixed, art: ArtEntry, assetRegistryRevision: string): MainIslandChange {
  if (map.objects.some(({ id }) => id === FALL_OBJECT)) throw new Error('the main island is already mended');
  const homes = (tables.world_npc ?? []).filter(row => WATER_BIRDS.has(String(row.kind)) && Number(row.spaceId ?? 0) === 0).map(row => key(Math.floor(Number(row.homeX) / TILE_SIZE_FIXED), Math.floor(Number(row.homeY) / TILE_SIZE_FIXED)));
  // Players who are away do not step aside, nor does a horse while nobody is near: whatever is not a wild animal or a wild tree keeps its tile.
  const stays = rowPlaces(tables).filter(({ table, row }) => table === 'world_npc' ? !isWildAnimal(row) : table !== 'world_resource' || !isWildTree(row));
  const keep = new Set<string>([...homes, ...stays.map(({ tileX, tileY }) => key(tileX, tileY)), ...fixed.tiles.map(([x, y]) => key(x, y)), ...map.objects.map(({ tileX, tileY }) => key(tileX, tileY))]);
  // Coasts and rocks stay two tiles away from every thing, and five from what people built, from the stones, the ferry and the camps.
  const quiet = new Set<string>(), around = (x: number, y: number, far: number) => { for (let dy = -far; dy <= far; dy += 1) for (let dx = -far; dx <= far; dx += 1) quiet.add(key(x + dx, y + dy)); };
  const pools = new Set([...homes, ...(tables.world_resource ?? []).filter(row => row.kind === 'fish_pool').map(row => key(Number(row.tileX), Number(row.tileY)))]);
  for (const tile of keep) { const [x, y] = tile.split(',').map(Number) as [number, number]; around(x, y, pools.has(tile) ? 1 : 2); }
  for (const [x, y] of fixed.tiles) around(x, y, 5);
  for (const { table, tileX, tileY } of stays) if (!LOOSE.has(table)) around(tileX, tileY, 5);
  for (const { minX, minY, maxX, maxY } of fixed.areas) for (let y = minY - 3; y <= maxY + 3; y += 1) for (let x = minX - 3; x <= maxX + 3; x += 1) quiet.add(key(x, y));
  const plan = new GroundPlan(map), faultsBefore = plan.faults(), built = new Set<string>(); for (const [x, y] of fixed.tiles) built.add(key(x, y));
  // A boat keeps its berth: water and shore stay as they are as far as somebody steps ashore. Also one that lies on the beach: the world lets no map flood it.
  for (const [x, y] of boatsIn(tables).map(tileOf)) for (let dy = -BERTH; dy <= BERTH; dy += 1) for (let dx = -BERTH; dx <= BERTH; dx += 1) {
    const at = key(x + dx, y + dy); quiet.add(at); built.add(at); if (Math.max(Math.abs(dx), Math.abs(dy)) <= BERTH / 2) keep.add(at); // Farther out a tooth of sand may still give way.
  }
  mendMainIsland(plan, keep, (x, y) => quiet.has(key(x, y)));
  const wild = new Set([...keep, ...(tables.world_resource ?? []).filter(row => Number(row.spaceId ?? 0) === 0).map(row => key(Number(row.tileX), Number(row.tileY)))]);
  const rocks = placeRocks(plan, map, tables, wild, (x, y) => built.has(key(x, y)) || fixed.areas.some(area => x >= area.minX - 3 && x <= area.maxX + 3 && y >= area.minY - 3 && y <= area.maxY + 3));
  const falls = withFall(plan.document(), art, assetRegistryRevision), ground = { ...falls, objects: [...falls.objects, ...rocks] }, moved = moveTrees(map, ground, plan, tables);
  return { document: withTrees(map, ground, moved), plan, moved, rocks: rocks.length, faultsBefore, faultsAfter: plan.faults(FALL) };
}

/** Any other change of the ground, with the wild trees that have to make room for it. `closed`: raised ground that nobody gets to. Its rim is blocked, so that nobody climbs there either, up or down.
 * `open`: where a tree may go; anywhere, unless the ground there is wanted for something else. */
export function changeGround(map: MapDocumentV3, tables: RowTables, change: (plan: GroundPlan) => void, closed: readonly (readonly [number, number])[] = [], open?: (x: number, y: number) => boolean): { readonly document: MapDocumentV3; readonly plan: GroundPlan; readonly moved: readonly MovedTree[] } {
  const plan = new GroundPlan(map); change(plan);
  const raised = plan.document(), block = (tiles: typeof closed): MapDocumentV3 => ({ ...raised, cells: { ...raised.cells, ...Object.fromEntries(tiles.map(([x, y]) => [key(x, y), { ...raised.cells[key(x, y)], collision: 'force_block' as const }])) } });
  const rim = closed.filter(([x, y]) => AREA.slice(0, 5).some(([dx, dy]) => plan.level(x + dx, y + dy) < plan.level(x, y)));
  const moved = moveTrees(map, block(closed), plan, tables, open);
  return { document: withTrees(map, block(rim), moved), plan, moved };
}

/** The shores of the two oases, a change of its own: it works on the mended island as well as on the old one. Whatever is not a wild tree stays where it
 * is, on dry ground or in the pool. The way back is the map as it was. */
export function changeOases(map: MapDocumentV3, tables: RowTables, fixed: Fixed): MainIslandChange {
  const plan = new GroundPlan(map), fall = map.objects.some(({ id }) => id === FALL_OBJECT) ? FALL : undefined, faultsBefore = plan.faults(fall), built = new Set(fixed.tiles.map(([x, y]) => key(x, y)));
  mendOases(plan, (x, y) => built.has(key(x, y)) || fixed.areas.some(area => x >= area.minX - 3 && x <= area.maxX + 3 && y >= area.minY - 3 && y <= area.maxY + 3));
  if (plan.changed().length === 0) throw new Error('the oases already have their shores');
  const ground = plan.document(), moved = moveTrees(map, ground, plan, tables);
  return { document: withTrees(map, ground, moved), plan, moved, rocks: 0, faultsBefore, faultsAfter: plan.faults(fall) };
}
