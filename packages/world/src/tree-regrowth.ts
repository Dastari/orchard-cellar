import {
  SURVIVAL_CHUNK_TILES,
  TOPSIDE_SPACE_ID,
  TREE_REGROWTH_PROGRESS_MAX,
  runtimeObjectFootprintTiles,
  treeGrowthStageForProgress,
  treeHealthForGrowthStage,
  treeRegrowthProgressAtSweep,
  type ContentRegistry,
  type ObjectContentReference,
} from '@orchard/sim';

export interface TreeRegrowthResourceRow {
  readonly id: bigint;
  readonly spaceId: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly growthStage: number;
  readonly regrowthProgress: number;
  readonly health: number;
  readonly depleted: boolean;
}

export interface TreeRegrowthPlaceableRow extends ObjectContentReference {
  readonly tileX: number;
  readonly tileY: number;
  readonly carriedBy: unknown;
}

export interface TreeRegrowthChestRow {
  readonly tileX: number;
  readonly tileY: number;
  readonly carriedBy: unknown;
}

export interface TreeRegrowthHiveRow {
  readonly tileX: number;
  readonly tileY: number;
}

export interface TreeRegrowthDb {
  readonly world_resource: {
    readonly id: { update(row: TreeRegrowthResourceRow): void };
  };
  readonly world_soil: {
    readonly id: { find(id: string): unknown };
  };
  readonly world_crop: {
    readonly id: { find(id: string): unknown };
  };
  readonly world_chest: {
    readonly by_chunk: { filter(key: [number, number, number]): Iterable<TreeRegrowthChestRow> };
  };
  readonly world_hive: {
    readonly by_chunk: { filter(key: [number, number, number]): Iterable<TreeRegrowthHiveRow> };
  };
  readonly world_placeable: {
    readonly by_chunk: { filter(key: [number, number, number]): Iterable<TreeRegrowthPlaceableRow> };
  };
}

export interface TreeRegrowthDeps {
  readonly registry: Pick<ContentRegistry, 'objects'>;
  readonly tileOverlapsAnyPlayer: (spaceId: number, tileX: number, tileY: number) => boolean;
  readonly industrialTileOccupied?: (spaceId: number, tileX: number, tileY: number) => boolean;
  readonly farmStairTileOccupied?: (spaceId: number, tileX: number, tileY: number) => boolean;
}

function soilKey(spaceId: number, tileX: number, tileY: number): string {
  return spaceId === TOPSIDE_SPACE_ID ? `${tileX}:${tileY}` : `${spaceId}:${tileX}:${tileY}`;
}

function placeableCoversTile(
  registry: Pick<ContentRegistry, 'objects'>,
  placeable: TreeRegrowthPlaceableRow,
  tileX: number,
  tileY: number,
): boolean {
  if (placeable.carriedBy !== undefined) return false;
  const footprint = runtimeObjectFootprintTiles(registry, placeable, 'placement');
  if (footprint.length === 0) return placeable.tileX === tileX && placeable.tileY === tileY;
  return footprint.some((cell) => cell.tileX === tileX && cell.tileY === tileY);
}

/** Whether something built, a chest, a field, a hive, stairs, industry, or a
 * player currently stands on a tree stump's tile (BUG-168). */
export function treeStumpTileOccupied(
  db: TreeRegrowthDb,
  spaceId: number,
  tileX: number,
  tileY: number,
  deps: TreeRegrowthDeps,
): boolean {
  if (deps.tileOverlapsAnyPlayer(spaceId, tileX, tileY)) return true;
  const id = soilKey(spaceId, tileX, tileY);
  if (db.world_soil.id.find(id) !== null || db.world_crop.id.find(id) !== null) return true;
  const chunkX = Math.floor(tileX / SURVIVAL_CHUNK_TILES);
  const chunkY = Math.floor(tileY / SURVIVAL_CHUNK_TILES);
  for (const chest of db.world_chest.by_chunk.filter([spaceId, chunkX, chunkY])) {
    if (chest.carriedBy === undefined && chest.tileX === tileX && chest.tileY === tileY) return true;
  }
  for (const hive of db.world_hive.by_chunk.filter([spaceId, chunkX, chunkY])) {
    if (hive.tileX === tileX && hive.tileY === tileY) return true;
  }
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      for (const placeable of db.world_placeable.by_chunk.filter([spaceId, chunkX + dx, chunkY + dy])) {
        if (placeableCoversTile(deps.registry, placeable, tileX, tileY)) return true;
      }
    }
  }
  if (deps.industrialTileOccupied?.(spaceId, tileX, tileY)) return true;
  if (deps.farmStairTileOccupied?.(spaceId, tileX, tileY)) return true;
  return false;
}

/** Advances one regrowing tree on a sweep. A stump about to sprout waits
 * without writing its row while its tile is occupied, then sprouts once clear. */
export function stepTreeRegrowthResource<T extends TreeRegrowthResourceRow>(
  db: TreeRegrowthDb,
  resource: T,
  authorityTick: bigint,
  raining: boolean,
  deps: TreeRegrowthDeps,
): boolean {
  const storedProgress = resource.depleted && resource.health === 0
    && resource.regrowthProgress >= TREE_REGROWTH_PROGRESS_MAX
    ? 0
    : resource.regrowthProgress;
  if (storedProgress >= TREE_REGROWTH_PROGRESS_MAX) return false;
  const progress = treeRegrowthProgressAtSweep(storedProgress, authorityTick, raining, Number(resource.id & 0xffffffffn));
  const nextStage = treeGrowthStageForProgress(progress);
  const stageChanged = nextStage !== null && nextStage !== resource.growthStage;
  const returnsToLife = nextStage !== null && resource.depleted;
  if (returnsToLife && treeStumpTileOccupied(db, resource.spaceId, resource.tileX, resource.tileY, deps)) {
    return false;
  }
  db.world_resource.id.update({
    ...resource,
    growthStage: nextStage ?? resource.growthStage,
    regrowthProgress: progress,
    health: stageChanged || returnsToLife
      ? treeHealthForGrowthStage(nextStage ?? resource.growthStage)
      : resource.health,
    depleted: nextStage === null ? resource.depleted : false,
  });
  return true;
}
