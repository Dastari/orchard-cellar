/**
 * The world's own look at a map before it takes it: nothing a player owns, and no player, may end under water, in a wall or without a way there.
 * It compares the island everybody walks on now with the one the new publication serves, both as assembled from their chunks, by the shared rule
 * of `@orchard/sim` map-change. Studio and the release scripts ask the same rule beforehand; this one reads every table, also those nobody else may
 * read, and there is no way round it.
 */
import {
  createMapChangeGround, isPlantedFruitTreeId, homesteadMarkerPlacementTiles, mapArrivals, mapChangeRefusal, mapStreetlampPlans, rowsOnChangedGround,
  runtimeNpcMount, runtimeObjectFootprintTiles, runtimeWildlifeDefinition, TOPSIDE_SPACE_ID,
  type CollisionMap, type ContentRegistry, type MapChangeGround, type MapChangeRow, type MapChangeRowReport, type MapChangeTable,
} from '@orchard/sim';
import { farmPlotOfMarker, farmPlotTiles } from '@orchard/sim/farm-site';
import { passageEnd, seaPassages } from '@orchard/sim/sea-passage';
import { isFarmLand } from '@orchard/sim/spaces';
import type { LiveIslandCollisionRuntime } from './content/chunk-authority-runtime.js';
import { composeLiveIslandCollision } from './content/live-island-composition.js';
import type { WorldReducerContext } from './index.js';
import { WorkAhead } from './work-ahead.js';

type Db = Pick<WorldReducerContext['db'], 'world_placeable' | 'world_chest' | 'chest_migration_mapping' | 'world_item' | 'world_crop' | 'world_soil' | 'crop_patch' | 'farm_parcel' | 'world_tree'
  | 'world_hive' | 'world_campfire_state' | 'world_surface' | 'world_combat_target' | 'world_resource' | 'world_npc' | 'world_wildlife_profile' | 'player_position' | 'player_spawn'
  | 'memory_mark' | 'rogue_run_member' | 'homestead' | 'space_portal'>;
/** Every table of the rule. A new one there does not compile here until somebody reads it. */
export type MapChangeThings = Readonly<Record<MapChangeTable, readonly MapChangeRow[]>>;

/** Birds of the water are at home on it, and whatever flies needs no ground (the hive of the bees is asked for itself). */
const WATER_BIRDS: ReadonlySet<string> = new Set(['duck', 'goose', 'swan']);
const needsNoGround = (kind: string, registry: ContentRegistry): boolean => WATER_BIRDS.has(kind) || runtimeWildlifeDefinition(registry, kind)?.locomotion === 'flutter';

/** Everything on the island that somebody would miss, without a word about who owns it: places and names of things only. */
export function thingsOnTheIsland(db: Db, registry: ContentRegistry, land: number = TOPSIDE_SPACE_ID): MapChangeThings {
  const tile = <T extends { readonly id: bigint | string; readonly tileX: number; readonly tileY: number }>({ id, tileX, tileY }: T, what: string): MapChangeRow => ({ id: String(id), what, tileX, tileY });
  const here = <T extends { readonly spaceId: number; readonly carriedBy?: unknown }>(rows: Iterable<T>): T[] => [...rows].filter(({ spaceId, carriedBy }) => spaceId === land && carriedBy === undefined);
  const object = (row: { readonly definitionId: string; readonly kind: string }) => (registry.objects.get((row.definitionId || `object:${row.kind}`) as never)?.displayName ?? row.kind.replaceAll('_', ' '));
  const item = (kind: string) => registry.items.get(`item:${kind}` as never)?.displayName ?? kind.replaceAll('_', ' ');
  const covers = (tiles: readonly { readonly tileX: number; readonly tileY: number }[]) => tiles.map(({ tileX, tileY }) => [tileX, tileY]);
  return {
    // `definitionId` stays: a street lamp of the map is told from a thing of a player by it.
    world_placeable: here(db.world_placeable.by_chunk.filter(land)).map(row => ({ ...tile(row, object(row)), definitionId: row.definitionId, tiles: covers(runtimeObjectFootprintTiles(registry, row)) })),
    // A chest that has moved to the placed objects is counted there.
    world_chest: here(db.world_chest.by_chunk.filter(land)).filter(row => db.chest_migration_mapping.chestId.find(row.id) === null).map(row => tile(row, '')),
    world_item: here(db.world_item.iter()).map(row => ({ id: String(row.id), what: `${row.quantity} ${item(row.itemKind)}`, x: row.x, y: row.y })),
    world_crop: here(db.world_crop.iter()).map(row => tile(row, row.cropKind.replaceAll('_', ' '))),
    world_soil: here(db.world_soil.iter()).map(row => tile(row, '')),
    crop_patch: here(db.crop_patch.iter()).map(row => tile(row, '')),
    farm_parcel: land !== TOPSIDE_SPACE_ID ? [] : [...db.farm_parcel.iter()].map(row => ({ id: String(row.id), what: '', originX: row.originX, originY: row.originY })),
    world_tree: here(db.world_tree.iter()).map(row => ({ id: String(row.id), what: '', x: row.x, y: row.y })),
    world_hive: here(db.world_hive.iter()).map(row => tile(row, '')),
    world_campfire_state: here(db.world_campfire_state.iter()).map(row => tile(row, '')),
    world_surface: here(db.world_surface.iter()).map(row => tile(row, '')),
    world_combat_target: here(db.world_combat_target.iter()).map(row => ({ id: String(row.id), what: '', x: row.x, y: row.y })),
    // Trees and rocks of the wild belong to nobody: a map may stand one in water, that only looks wrong. A tree that a player planted is theirs.
    world_resource: here(db.world_resource.by_chunk.filter(land)).filter(row => isPlantedFruitTreeId(row.id)).map(row => tile(row, 'planted tree')),
    world_npc: here(db.world_npc.by_chunk.filter(land)).filter(row => !needsNoGround(row.kind, registry)).map(row => ({ id: String(row.id), what: row.displayName || row.kind.replaceAll('_', ' '), x: row.x, y: row.y,
      wild: row.rider === undefined && runtimeNpcMount(registry, row) === null && (runtimeWildlifeDefinition(registry, row.kind) !== null || db.world_wildlife_profile.npcId.find(row.id) !== null) })),
    player_position: here(db.player_position.iter()).map(row => ({ id: '', x: row.x, y: row.y })),
    player_spawn: here(db.player_spawn.iter()).map(row => ({ id: '', tileX: row.tileX, tileY: row.tileY })),
    memory_mark: here(db.memory_mark.iter()).map(row => ({ id: '', tileX: row.tileX, tileY: row.tileY })),
    rogue_run_member: [...db.rogue_run_member.iter()].map(row => ({ id: '', returnSpaceId: row.returnSpaceId, returnX: row.returnX, returnY: row.returnY })),
    homestead: land !== TOPSIDE_SPACE_ID ? [] : [...db.homestead.iter()].map(row => ({ id: String(row.spaceId), overworldTileX: row.overworldTileX, overworldTileY: row.overworldTileY, tiles: covers(isFarmLand(row) ? farmPlotTiles(farmPlotOfMarker(row)) : homesteadMarkerPlacementTiles(row.overworldTileX, row.overworldTileY)) })),
    space_portal: [...db.space_portal.iter()].map(row => ({ id: String(row.id), what: '', fromSpace: row.fromSpace, fromTileX: row.fromTileX, fromTileY: row.fromTileY, toSpace: row.toSpace, toTileX: row.toTileX, toTileY: row.toTileY })),
  };
}

type Island = Pick<LiveIslandCollisionRuntime, 'ground' | 'water' | 'baseObstacles' | 'suppressedDecorationObstacleKeys' | 'staticView'>;
const groundOf = (island: Island): MapChangeGround => {
  const base: CollisionMap = { width: island.ground.width, height: island.ground.height, blocked: island.ground.blocked };
  return createMapChangeGround(composeLiveIslandCollision(base, island, 'ground'), (x, y) => island.staticView.biomeAt(x, y) ?? 'water', undefined,
    (x, y) => island.water.blocked[y * island.water.width + x] === 0);
};
const sameBytes = (one: ArrayLike<number> | undefined, two: ArrayLike<number> | undefined): boolean => {
  if (one === two) return true; if (one?.length !== two?.length) return false;
  for (let index = 0; index < one!.length; index += 1) if (one![index] !== two![index]) return false;
  return true;
};
/** Is it the same ground to stand and walk on? Then there is nothing to ask: most changes only repaint or move wild trees. */
export function sameGround(before: Island, after: Island): boolean {
  if (before === after) return true;
  const { ground: a } = before, { ground: b } = after;
  if (a.width !== b.width || a.height !== b.height || !sameBytes(a.blocked, b.blocked) || !sameBytes(a.elevations, b.elevations) || !sameBytes(a.terrainPlaneBlocked, b.terrainPlaneBlocked) || !sameBytes(before.water.blocked, after.water.blocked)) return false;
  for (let y = 0; y < a.height; y += 1) for (let x = 0; x < a.width; x += 1) if (before.staticView.biomeAt(x, y) !== after.staticView.biomeAt(x, y)) return false;
  const rest = (island: Island) => JSON.stringify([island.ground.decks?.decks ?? [], island.ground.terrainTransitions, island.ground.obstacles, island.baseObstacles.ground, [...island.suppressedDecorationObstacleKeys.ground], mapStreetlampPlans(island.staticView).map(({ id }) => String(id))]);
  return rest(before) === rest(after);
}

/** Both islands as the rule sees them, or null when their ground is the same. Each is walked once from where people arrive. */
function changedGround(before: Island, after: Island, registry: ContentRegistry, work: WorkAhead, spaceId: number = TOPSIDE_SPACE_ID) {
  return work.once('ground', [before, after, registry, spaceId], () => {
    if (sameGround(before, after)) return null;
    const arrivals = mapArrivals(registry, spaceId);
    const space = [...registry.spaces.values()].find(row => row.spaceId === spaceId);
    for (const [x, y] of space?.knockoutPlaces ?? []) arrivals.push([x, y]);
    for (const passage of seaPassages(registry)) for (const end of [0, 1] as const) {
      const port = passageEnd(passage, end);
      if (port.spaceId === spaceId) arrivals.push([port.tileX, port.tileY]);
    }
    const walkedOnce = (island: Island): MapChangeGround => {
      const ground = groundOf(island); let reached: Uint8Array | undefined;
      return { ...ground, reach: starts => starts === arrivals ? reached ??= ground.reach(starts) : ground.reach(starts) };
    };
    return { arrivals, old: walkedOnce(before), next: walkedOnce(after) };
  });
}

/** The part that asks nothing about the things on the island: laying out the ground and walking it. */
export function walkChangedGround(before: Island, after: Island, registry: ContentRegistry, work: WorkAhead, spaceId: number = TOPSIDE_SPACE_ID): void {
  const ground = changedGround(before, after, registry, work, spaceId);
  ground?.old.reach(ground.arrivals); ground?.next.reach(ground.arrivals);
}

/** Everything the new island takes from somebody; empty when it may be taken. */
export function harmOfNewIsland(before: Island, after: Island, things: () => MapChangeThings, registry: ContentRegistry, work = new WorkAhead(), spaceId: number = TOPSIDE_SPACE_ID): readonly MapChangeRowReport[] {
  const ground = changedGround(before, after, registry, work, spaceId);
  if (ground === null) return [];
  const { arrivals, old, next } = ground;
  const { rows } = rowsOnChangedGround({ spaceId, before: old, after: next, tables: things(), starts: arrivals, landings: arrivals, lamps: mapStreetlampPlans(after.staticView),
    box: { minX: 0, minY: 0, maxX: next.width - 1, maxY: next.height - 1 } });
  return rows.filter(({ fate }) => fate !== 'stays');
}

/** Throws the clear answer (`readMapChangeRefusal`) when the new island harms somebody. */
export function requireNobodyHarmed(before: Island, after: Island, db: Db, registry: ContentRegistry, refuse: (message: string) => Error, work = new WorkAhead(), spaceId: number = TOPSIDE_SPACE_ID): void {
  const harmed = harmOfNewIsland(before, after, () => thingsOnTheIsland(db, registry, spaceId), registry, work, spaceId);
  if (harmed.length > 0) throw refuse(mapChangeRefusal(harmed));
}
