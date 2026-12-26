import { SURVIVAL_CHUNK_TILES, SURVIVAL_WORLD_SIZE, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { occupiedFreight, parked as parkedWillowCart, roads as willowCartRoads } from '@orchard/sim/living/freight';
import { tables } from '@orchard/world-bindings';

import { TOPSIDE_SIGHT_RADIUS_TILES } from '../exploration-policy.js';
export { TOPSIDE_SIGHT_RADIUS_TILES };
/** Dynamic moving-actor deadband before issuing a new atomic handover (tiles). */
export const TOPSIDE_DYNAMIC_DEADBAND_TILES = 4;
/** Extra margin beyond sight + deadband for smooth movement & handover RTT (tiles). */
export const TOPSIDE_DYNAMIC_HANDOFF_MARGIN_TILES = 4;
/** Total half-extent (tiles) for topside dynamic actor/entity subscriptions, independent of zoom. */
export const TOPSIDE_DYNAMIC_SUBSCRIPTION_RADIUS_TILES =
  TOPSIDE_SIGHT_RADIUS_TILES + TOPSIDE_DYNAMIC_DEADBAND_TILES + TOPSIDE_DYNAMIC_HANDOFF_MARGIN_TILES;

/** Static buildings/terrain deadband before rotating the active static window (tiles). */
export const TOPSIDE_STATIC_DEADBAND_TILES = 8;
/** Extra margin beyond sight + deadband for static structures & handover RTT (tiles). */
export const TOPSIDE_STATIC_HANDOFF_MARGIN_TILES = 4;
/** Total half-extent (tiles) for the active topside static window, independent of zoom. */
export const TOPSIDE_STATIC_SUBSCRIPTION_RADIUS_TILES =
  TOPSIDE_SIGHT_RADIUS_TILES + TOPSIDE_STATIC_DEADBAND_TILES + TOPSIDE_STATIC_HANDOFF_MARGIN_TILES;

/** Extra pad on topside homestead anchor queries so multi-tile tents/yards never clip at edges. */
export const TOPSIDE_HOMESTEAD_FOOTPRINT_PAD_TILES = 8;
/** Maximum duration (ms) a departed static region stays subscribed after leaving visual range. */
export const TOPSIDE_STATIC_RETENTION_MAX_MS = 60_000;
/** Hard cap on simultaneously retained departed static subscriptions to bound churn and memory. */
export const TOPSIDE_MAX_RETAINED_STATIC_LEASES = 3;
/** Chebyshev jump distance (tiles) treated as a topside teleport that evicts old static leases. */
export const TOPSIDE_TELEPORT_EVICT_DISTANCE_TILES = 64;

/** Core topside dynamic tables: playerPosition, playerJumpState, worldNpc, worldWildlifeProfile,
 * shipHelm, horseCart, horseTeam, outdoorEnemyProfile, enemyAttack, enemyFight, enemyPatch, worldProjectile, magicCast, spellState, travelCast, travelPassage, travelPortal, climbingRope, thrownLure, spyglassLook, worldItem, worldCombatTarget. */
export const TOPSIDE_DYNAMIC_CORE_BASE_QUERIES = 22;
/** Auxiliary topside dynamic tables: activeFishingCasts. */
export const TOPSIDE_DYNAMIC_AUXILIARY_QUERIES = 1;
/** Core topside static tables: worldResource, worldSoil, worldCrop, worldPlaceable, worldHive, worldSurface. */
export const TOPSIDE_STATIC_CORE_QUERIES = 6;
/** Auxiliary topside static tables: spacePortal, worldCampfireState, homestead, homesteadLayout. */
export const TOPSIDE_STATIC_AUXILIARY_QUERIES = 4;
export const TOPSIDE_STATIC_TOTAL_QUERIES = TOPSIDE_STATIC_CORE_QUERIES + TOPSIDE_STATIC_AUXILIARY_QUERIES;

export interface TileBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface ChunkBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface FixedBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface TopsideWindowBounds {
  readonly centerX: number;
  readonly centerY: number;
  readonly tileBounds: TileBounds;
  readonly chunkBounds: ChunkBounds;
  readonly fixedBounds: FixedBounds;
}

function computeWillowCartCorridorBounds(padTiles = 4): TileBounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const include = (tile: readonly [number, number]): void => {
    if (tile[0] < minX) minX = tile[0];
    if (tile[1] < minY) minY = tile[1];
    if (tile[0] > maxX) maxX = tile[0];
    if (tile[1] > maxY) maxY = tile[1];
  };
  for (const tile of occupiedFreight(parkedWillowCart)) include(tile);
  for (const road of willowCartRoads) {
    for (const pose of road.poses) {
      include(pose.cart);
      include(pose.horse);
      for (const tile of pose.hitch) include(tile);
      for (const tile of pose.swept) include(tile);
    }
  }
  return {
    minX: Math.max(0, Math.floor(minX) - padTiles),
    minY: Math.max(0, Math.floor(minY) - padTiles),
    maxX: Math.min(SURVIVAL_WORLD_SIZE - 1, Math.ceil(maxX) + padTiles),
    maxY: Math.min(SURVIVAL_WORLD_SIZE - 1, Math.ceil(maxY) + padTiles),
  };
}

/** Authoritative bounding box of the Willowharbour freight cart corridor (padded for collision). */
export const WILLOW_CART_CORRIDOR_BOUNDS: TileBounds = computeWillowCartCorridorBounds();

export function topsideTileBoundsForRadius(
  centerX: number,
  centerY: number,
  radiusTiles: number,
  worldSizeTiles = SURVIVAL_WORLD_SIZE,
): TileBounds {
  const maxTile = Math.max(0, worldSizeTiles - 1);
  const clampedCenterX = Math.max(0, Math.min(maxTile, Math.floor(centerX)));
  const clampedCenterY = Math.max(0, Math.min(maxTile, Math.floor(centerY)));
  const span = Math.max(0, Math.ceil(radiusTiles));
  return {
    minX: Math.max(0, clampedCenterX - span),
    minY: Math.max(0, clampedCenterY - span),
    maxX: Math.min(maxTile, clampedCenterX + span),
    maxY: Math.min(maxTile, clampedCenterY + span),
  };
}

export function chunkBoundsForTileBounds(
  tileBounds: TileBounds,
  worldSizeTiles = SURVIVAL_WORLD_SIZE,
): ChunkBounds {
  const maxChunk = Math.max(0, Math.ceil(worldSizeTiles / SURVIVAL_CHUNK_TILES) - 1);
  return {
    minX: Math.max(0, Math.min(maxChunk, Math.floor(tileBounds.minX / SURVIVAL_CHUNK_TILES))),
    minY: Math.max(0, Math.min(maxChunk, Math.floor(tileBounds.minY / SURVIVAL_CHUNK_TILES))),
    maxX: Math.max(0, Math.min(maxChunk, Math.floor(tileBounds.maxX / SURVIVAL_CHUNK_TILES))),
    maxY: Math.max(0, Math.min(maxChunk, Math.floor(tileBounds.maxY / SURVIVAL_CHUNK_TILES))),
  };
}

export function fixedBoundsForTileBounds(tileBounds: TileBounds): FixedBounds {
  return {
    minX: tileBounds.minX * TILE_SIZE_FIXED,
    minY: tileBounds.minY * TILE_SIZE_FIXED,
    maxX: (tileBounds.maxX + 1) * TILE_SIZE_FIXED - 1,
    maxY: (tileBounds.maxY + 1) * TILE_SIZE_FIXED - 1,
  };
}

export function topsideSightBounds(
  centerX: number,
  centerY: number,
  worldSizeTiles = SURVIVAL_WORLD_SIZE,
): TileBounds {
  return topsideTileBoundsForRadius(centerX, centerY, TOPSIDE_SIGHT_RADIUS_TILES, worldSizeTiles);
}

export function topsideDynamicWindowBounds(
  centerX: number,
  centerY: number,
  worldSizeTiles = SURVIVAL_WORLD_SIZE,
): TopsideWindowBounds {
  const maxTile = Math.max(0, worldSizeTiles - 1);
  const clampedX = Math.max(0, Math.min(maxTile, Math.floor(centerX)));
  const clampedY = Math.max(0, Math.min(maxTile, Math.floor(centerY)));
  const tileBounds = topsideTileBoundsForRadius(
    clampedX, clampedY, TOPSIDE_DYNAMIC_SUBSCRIPTION_RADIUS_TILES, worldSizeTiles,
  );
  return {
    centerX: clampedX,
    centerY: clampedY,
    tileBounds,
    chunkBounds: chunkBoundsForTileBounds(tileBounds, worldSizeTiles),
    fixedBounds: fixedBoundsForTileBounds(tileBounds),
  };
}

export function topsideStaticWindowBounds(
  centerX: number,
  centerY: number,
  worldSizeTiles = SURVIVAL_WORLD_SIZE,
): TopsideWindowBounds {
  const maxTile = Math.max(0, worldSizeTiles - 1);
  const clampedX = Math.max(0, Math.min(maxTile, Math.floor(centerX)));
  const clampedY = Math.max(0, Math.min(maxTile, Math.floor(centerY)));
  const tileBounds = topsideTileBoundsForRadius(
    clampedX, clampedY, TOPSIDE_STATIC_SUBSCRIPTION_RADIUS_TILES, worldSizeTiles,
  );
  return {
    centerX: clampedX,
    centerY: clampedY,
    tileBounds,
    chunkBounds: chunkBoundsForTileBounds(tileBounds, worldSizeTiles),
    fixedBounds: fixedBoundsForTileBounds(tileBounds),
  };
}

export function outsideCenterDeadband(
  subscribedCenter: readonly [number, number] | null,
  tileX: number,
  tileY: number,
  deadbandTiles: number,
): boolean {
  return subscribedCenter === null
    || Math.abs(tileX - subscribedCenter[0]) > deadbandTiles
    || Math.abs(tileY - subscribedCenter[1]) > deadbandTiles;
}

export function isTopsideTeleport(
  previousCenter: readonly [number, number] | null,
  nextCenter: readonly [number, number],
  thresholdTiles = TOPSIDE_TELEPORT_EVICT_DISTANCE_TILES,
): boolean {
  if (previousCenter === null) return false;
  return Math.max(
    Math.abs(nextCenter[0] - previousCenter[0]),
    Math.abs(nextCenter[1] - previousCenter[1]),
  ) > thresholdTiles;
}

export function boundsOverlap(a: TileBounds, b: TileBounds): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function boundsContain(outer: TileBounds, inner: TileBounds): boolean {
  return outer.minX <= inner.minX && outer.maxX >= inner.maxX
    && outer.minY <= inner.minY && outer.maxY >= inner.maxY;
}

export function unionTileBounds(a: TileBounds, b: TileBounds): TileBounds {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

export function intersectTileBounds(a: TileBounds, b: TileBounds): TileBounds | null {
  const minX = Math.max(a.minX, b.minX);
  const minY = Math.max(a.minY, b.minY);
  const maxX = Math.min(a.maxX, b.maxX);
  const maxY = Math.min(a.maxY, b.maxY);
  return minX <= maxX && minY <= maxY ? { minX, minY, maxX, maxY } : null;
}

/** Subtract `cut` from `piece`, returning 0..4 disjoint axis-aligned remainder rectangles. */
function subtractTileRect(piece: TileBounds, cut: TileBounds): TileBounds[] {
  const overlap = intersectTileBounds(piece, cut);
  if (overlap === null) return [piece];
  const remainders: TileBounds[] = [];
  if (piece.minY < overlap.minY) {
    remainders.push({ minX: piece.minX, minY: piece.minY, maxX: piece.maxX, maxY: overlap.minY - 1 });
  }
  if (piece.maxY > overlap.maxY) {
    remainders.push({ minX: piece.minX, minY: overlap.maxY + 1, maxX: piece.maxX, maxY: piece.maxY });
  }
  if (piece.minX < overlap.minX) {
    remainders.push({ minX: piece.minX, minY: overlap.minY, maxX: overlap.minX - 1, maxY: overlap.maxY });
  }
  if (piece.maxX > overlap.maxX) {
    remainders.push({ minX: overlap.maxX + 1, minY: overlap.minY, maxX: piece.maxX, maxY: overlap.maxY });
  }
  return remainders;
}

/** Exact test for whether integer tile rectangle `target` is 100% covered by the union of `covers`. */
export function isRectCoveredBy(target: TileBounds, covers: readonly TileBounds[]): boolean {
  let uncovered: TileBounds[] = [target];
  for (const cover of covers) {
    if (uncovered.length === 0) return true;
    const next: TileBounds[] = [];
    for (const piece of uncovered) {
      if (!boundsOverlap(piece, cover)) {
        next.push(piece);
        continue;
      }
      if (boundsContain(cover, piece)) continue;
      next.push(...subtractTileRect(piece, cover));
    }
    uncovered = next;
  }
  return uncovered.length === 0;
}

export function tileBoundsArea(bounds: TileBounds): number {
  if (bounds.maxX < bounds.minX || bounds.maxY < bounds.minY) return 0;
  return (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1);
}

export function chunkBoundsCount(bounds: ChunkBounds): number {
  if (bounds.maxX < bounds.minX || bounds.maxY < bounds.minY) return 0;
  return (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1);
}

export function topsideWindowCoversWillowCart(tileBounds: TileBounds): boolean {
  return boundsOverlap(tileBounds, WILLOW_CART_CORRIDOR_BOUNDS);
}

export function topsideDynamicQueryCount(
  tileBounds: TileBounds,
  discoveryQueryCount = 0,
): number {
  return TOPSIDE_DYNAMIC_CORE_BASE_QUERIES
    + TOPSIDE_DYNAMIC_AUXILIARY_QUERIES
    + (topsideWindowCoversWillowCart(tileBounds) ? 1 : 0)
    + discoveryQueryCount;
}

export function buildTopsideDynamicQueries(
  window: TopsideWindowBounds,
  discoveryQueries: readonly ReturnType<typeof tables.worldResource.where>[] = [],
  spaceId = TOPSIDE_SPACE_ID,
  /** A second window, far from the player: without the trails that only a driver steers by, and without the spell states, which the usual window has for the whole land. */
  far = false,
) {
  const { chunkBounds: chunks, fixedBounds: fixed, tileBounds: tiles } = window;
  const positions = tables.playerPosition
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.x.gte(fixed.minX)).where((row) => row.x.lte(fixed.maxX))
    .where((row) => row.y.gte(fixed.minY)).where((row) => row.y.lte(fixed.maxY));
  const playerJumps = tables.playerJumpState
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const npcs = tables.worldNpc
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.x.gte(fixed.minX)).where((row) => row.x.lte(fixed.maxX))
    .where((row) => row.y.gte(fixed.minY)).where((row) => row.y.lte(fixed.maxY));
  const wildlifeProfiles = tables.worldWildlifeProfile
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const outdoorEnemyProfiles = tables.outdoorEnemyProfile
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const enemyAttacks = tables.enemyAttack
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const enemyFights = tables.enemyFight
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const enemyPatches = tables.enemyPatch
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const projectiles = tables.worldProjectile
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.x.gte(fixed.minX)).where((row) => row.x.lte(fixed.maxX))
    .where((row) => row.y.gte(fixed.minY)).where((row) => row.y.lte(fixed.maxY));
  const magicCasts = tables.magicCast
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.x.gte(fixed.minX)).where((row) => row.x.lte(fixed.maxX))
    .where((row) => row.y.gte(fixed.minY)).where((row) => row.y.lte(fixed.maxY));
  const shipHelms = tables.shipHelm
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const horseCarts = tables.horseCart
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const horseTeams = tables.horseTeam
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const spellStates = tables.spellState.where((row) => row.spaceId.eq(spaceId));
  const travelCasts = tables.travelCast
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.x.gte(fixed.minX)).where((row) => row.x.lte(fixed.maxX))
    .where((row) => row.y.gte(fixed.minY)).where((row) => row.y.lte(fixed.maxY));
  const travelPassages = tables.travelPassage
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.x.gte(fixed.minX)).where((row) => row.x.lte(fixed.maxX))
    .where((row) => row.y.gte(fixed.minY)).where((row) => row.y.lte(fixed.maxY));
  const travelPortals = tables.travelPortal
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.x.gte(fixed.minX)).where((row) => row.x.lte(fixed.maxX))
    .where((row) => row.y.gte(fixed.minY)).where((row) => row.y.lte(fixed.maxY));
  // Ropes hang in the open only.
  const climbingRopes = tables.climbingRope
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const thrownLures = tables.thrownLure
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const spyglassLooks = tables.spyglassLook
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY));
  const worldItems = tables.worldItem
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.x.gte(fixed.minX)).where((row) => row.x.lte(fixed.maxX))
    .where((row) => row.y.gte(fixed.minY)).where((row) => row.y.lte(fixed.maxY));
  const combatTargets = tables.worldCombatTarget
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.x.gte(fixed.minX)).where((row) => row.x.lte(fixed.maxX))
    .where((row) => row.y.gte(fixed.minY)).where((row) => row.y.lte(fixed.maxY));
  const includesWillowCart = spaceId === TOPSIDE_SPACE_ID && topsideWindowCoversWillowCart(tiles);
  const willowCart = includesWillowCart ? [tables.willowCart] : [];
  const fishingCasts = tables.activeFishingCasts
    .where((row) => row.targetTileX.gte(tiles.minX)).where((row) => row.targetTileX.lte(tiles.maxX))
    .where((row) => row.targetTileY.gte(tiles.minY)).where((row) => row.targetTileY.lte(tiles.maxY));

  const core = [
    positions,
    playerJumps,
    npcs,
    shipHelms,
    horseCarts,
    ...(far ? [] : [horseTeams]),
    wildlifeProfiles,
    outdoorEnemyProfiles,
    enemyAttacks,
    enemyFights,
    enemyPatches,
    projectiles,
    magicCasts,
    ...(far ? [] : [spellStates]),
    travelCasts,
    travelPassages,
    travelPortals,
    climbingRopes,
    ...(far ? [] : [thrownLures]),
    spyglassLooks,
    worldItems,
    combatTargets,
    ...willowCart,
    ...discoveryQueries,
  ];
  const auxiliary = [fishingCasts];
  return {
    core,
    auxiliary,
    includesWillowCart,
    queryCount: core.length + auxiliary.length,
  };
}

export function buildTopsideStaticQueries(
  window: TopsideWindowBounds,
  worldSizeTiles = SURVIVAL_WORLD_SIZE,
  spaceId = TOPSIDE_SPACE_ID,
) {
  const { chunkBounds: chunks, tileBounds: tiles } = window;
  const maxTile = Math.max(0, worldSizeTiles - 1);
  const homesteadMinX = Math.max(0, tiles.minX - TOPSIDE_HOMESTEAD_FOOTPRINT_PAD_TILES);
  const homesteadMinY = Math.max(0, tiles.minY - TOPSIDE_HOMESTEAD_FOOTPRINT_PAD_TILES);
  const homesteadMaxX = Math.min(maxTile, tiles.maxX + TOPSIDE_HOMESTEAD_FOOTPRINT_PAD_TILES);
  const homesteadMaxY = Math.min(maxTile, tiles.maxY + TOPSIDE_HOMESTEAD_FOOTPRINT_PAD_TILES);

  const resources = tables.worldResource
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.tileX.gte(tiles.minX)).where((row) => row.tileX.lte(tiles.maxX))
    .where((row) => row.tileY.gte(tiles.minY)).where((row) => row.tileY.lte(tiles.maxY));
  const soil = tables.worldSoil
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.tileX.gte(tiles.minX)).where((row) => row.tileX.lte(tiles.maxX))
    .where((row) => row.tileY.gte(tiles.minY)).where((row) => row.tileY.lte(tiles.maxY));
  const crops = tables.worldCrop
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.tileX.gte(tiles.minX)).where((row) => row.tileX.lte(tiles.maxX))
    .where((row) => row.tileY.gte(tiles.minY)).where((row) => row.tileY.lte(tiles.maxY));
  const placeables = tables.worldPlaceable
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.tileX.gte(tiles.minX)).where((row) => row.tileX.lte(tiles.maxX))
    .where((row) => row.tileY.gte(tiles.minY)).where((row) => row.tileY.lte(tiles.maxY));
  const hives = tables.worldHive
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.tileX.gte(tiles.minX)).where((row) => row.tileX.lte(tiles.maxX))
    .where((row) => row.tileY.gte(tiles.minY)).where((row) => row.tileY.lte(tiles.maxY));
  const surfaces = tables.worldSurface
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.chunkX.gte(chunks.minX)).where((row) => row.chunkX.lte(chunks.maxX))
    .where((row) => row.chunkY.gte(chunks.minY)).where((row) => row.chunkY.lte(chunks.maxY))
    .where((row) => row.tileX.gte(tiles.minX)).where((row) => row.tileX.lte(tiles.maxX))
    .where((row) => row.tileY.gte(tiles.minY)).where((row) => row.tileY.lte(tiles.maxY));

  const portals = tables.spacePortal
    .where((row) => row.fromSpace.eq(spaceId))
    .where((row) => row.fromTileX.gte(tiles.minX)).where((row) => row.fromTileX.lte(tiles.maxX))
    .where((row) => row.fromTileY.gte(tiles.minY)).where((row) => row.fromTileY.lte(tiles.maxY));
  const campfires = tables.worldCampfireState
    .where((row) => row.spaceId.eq(spaceId))
    .where((row) => row.tileX.gte(tiles.minX)).where((row) => row.tileX.lte(tiles.maxX))
    .where((row) => row.tileY.gte(tiles.minY)).where((row) => row.tileY.lte(tiles.maxY));
  const homesteads = tables.homestead
    .where((row) => row.overworldTileX.gte(homesteadMinX)).where((row) => row.overworldTileX.lte(homesteadMaxX))
    .where((row) => row.overworldTileY.gte(homesteadMinY)).where((row) => row.overworldTileY.lte(homesteadMaxY));

  // What stands on those farms, for their small pictures. A farm without a row yet shows its tent.
  const homesteadLayouts = tables.homesteadLayout
    .where((row) => row.overworldTileX.gte(homesteadMinX)).where((row) => row.overworldTileX.lte(homesteadMaxX))
    .where((row) => row.overworldTileY.gte(homesteadMinY)).where((row) => row.overworldTileY.lte(homesteadMaxY));

  const core = [resources, soil, crops, placeables, hives, surfaces];
  // Farms lie on the island; a land beside it numbers its tiles alike.
  const auxiliary = spaceId === TOPSIDE_SPACE_ID ? [portals, campfires, homesteads, homesteadLayouts] : [portals, campfires];
  return {
    core,
    auxiliary,
    queryCount: core.length + auxiliary.length,
  };
}

export interface ActiveTopsideStaticWindow<THandle> {
  readonly window: TopsideWindowBounds;
  readonly definitionKey: string;
  readonly queryCount: number;
  readonly handle: THandle;
  seenVisualBounds: TileBounds;
  trailingLeftVisualAtMs: number | null;
}

export interface RetainedTopsideStaticLease<THandle> {
  readonly id: number;
  readonly window: TopsideWindowBounds;
  readonly seenVisualBounds: TileBounds;
  readonly leftVisualAtMs: number;
  readonly expiresAtMs: number;
  readonly queryCount: number;
  readonly handle: THandle;
}

export interface TopsideStaticRetentionSnapshot {
  readonly activeCenter: readonly [number, number] | null;
  readonly activeTileBounds: TileBounds | null;
  readonly retainedCount: number;
  readonly retainedQueryCount: number;
  readonly activeQueryCount: number;
  readonly nextExpiryAtMs: number | null;
  readonly retainedLeases: readonly {
    readonly id: number;
    readonly center: readonly [number, number];
    readonly tileBounds: TileBounds;
    readonly expiresAtMs: number;
  }[];
}

/**
 * Pure, deterministic lifecycle tracker for topside static building/terrain update
 * subscriptions. Keeps one active window around the player plus at most `maxRetainedLeases`
 * non-redundant departed leases, each strictly expiring at <= `retentionMs` (60 s) after its
 * trailing tiles leave the 24-tile sight radius.
 */
export class TopsideStaticRetentionTracker<THandle> {
  private activeWindow: ActiveTopsideStaticWindow<THandle> | null = null;
  private retained: RetainedTopsideStaticLease<THandle>[] = [];
  private nextLeaseId = 1;

  constructor(
    readonly retentionMs = TOPSIDE_STATIC_RETENTION_MAX_MS,
    readonly maxRetainedLeases = TOPSIDE_MAX_RETAINED_STATIC_LEASES,
  ) {}

  get active(): ActiveTopsideStaticWindow<THandle> | null {
    return this.activeWindow;
  }

  get retainedLeases(): readonly RetainedTopsideStaticLease<THandle>[] {
    return this.retained;
  }

  totalQueryCount(): number {
    let total = this.activeWindow?.queryCount ?? 0;
    for (const lease of this.retained) total += lease.queryCount;
    return total;
  }

  retainedQueryCount(): number {
    let total = 0;
    for (const lease of this.retained) total += lease.queryCount;
    return total;
  }

  nextExpiryAtMs(): number | null {
    if (this.retained.length === 0) return null;
    let earliest = Number.POSITIVE_INFINITY;
    for (const lease of this.retained) {
      if (lease.expiresAtMs < earliest) earliest = lease.expiresAtMs;
    }
    return Number.isFinite(earliest) ? earliest : null;
  }

  snapshot(): TopsideStaticRetentionSnapshot {
    return {
      activeCenter: this.activeWindow === null
        ? null
        : [this.activeWindow.window.centerX, this.activeWindow.window.centerY],
      activeTileBounds: this.activeWindow?.window.tileBounds ?? null,
      retainedCount: this.retained.length,
      retainedQueryCount: this.retainedQueryCount(),
      activeQueryCount: this.activeWindow?.queryCount ?? 0,
      nextExpiryAtMs: this.nextExpiryAtMs(),
      retainedLeases: this.retained.map((lease) => ({
        id: lease.id,
        center: [lease.window.centerX, lease.window.centerY] as const,
        tileBounds: lease.window.tileBounds,
        expiresAtMs: lease.expiresAtMs,
      })),
    };
  }

  /** Record the authoritative local player tile to track when tiles leave visual range. */
  notePlayerTile(
    tileX: number,
    tileY: number,
    nowMs: number,
    worldSizeTiles = SURVIVAL_WORLD_SIZE,
  ): void {
    const active = this.activeWindow;
    if (active === null) return;
    const sight = topsideSightBounds(tileX, tileY, worldSizeTiles);
    const clampedSight = intersectTileBounds(sight, active.window.tileBounds) ?? active.window.tileBounds;
    // If carried trailing visual bounds are already past the retention limit, drop them so
    // newly visited tiles start a clean countdown instead of inheriting an expired timestamp.
    if (active.trailingLeftVisualAtMs !== null && nowMs - active.trailingLeftVisualAtMs >= this.retentionMs) {
      active.seenVisualBounds = clampedSight;
      active.trailingLeftVisualAtMs = null;
    } else {
      active.seenVisualBounds = unionTileBounds(active.seenVisualBounds, clampedSight);
    }
    if (!boundsContain(sight, active.seenVisualBounds)) {
      active.trailingLeftVisualAtMs ??= nowMs;
    }
  }

  /**
   * Promote a newly-applied static subscription to active. Returns every handle that must be
   * unsubscribed immediately (expired, subsumed, teleport-evicted, or over the retention cap).
   */
  promoteActive(
    next: {
      readonly window: TopsideWindowBounds;
      readonly definitionKey: string;
      readonly queryCount: number;
      readonly handle: THandle;
    },
    playerTile: readonly [number, number],
    nowMs: number,
    teleport: boolean,
    worldSizeTiles = SURVIVAL_WORLD_SIZE,
  ): THandle[] {
    const evicted: THandle[] = this.pruneExpired(nowMs);
    const previous = this.activeWindow;
    const currentSight = topsideSightBounds(playerTile[0], playerTile[1], worldSizeTiles);
    const initialSeen = intersectTileBounds(currentSight, next.window.tileBounds) ?? next.window.tileBounds;
    const nextActive: ActiveTopsideStaticWindow<THandle> = {
      window: next.window,
      definitionKey: next.definitionKey,
      queryCount: next.queryCount,
      handle: next.handle,
      seenVisualBounds: initialSeen,
      trailingLeftVisualAtMs: null,
    };
    this.activeWindow = nextActive;

    if (teleport) {
      if (previous !== null) evicted.push(previous.handle);
      for (const lease of this.retained) evicted.push(lease.handle);
      this.retained = [];
      return evicted;
    }

    if (previous !== null) {
      // Refresh previous trailing status against the player's latest tile before deciding.
      const prevSight = intersectTileBounds(currentSight, previous.window.tileBounds);
      if (prevSight !== null) {
        previous.seenVisualBounds = unionTileBounds(previous.seenVisualBounds, prevSight);
      }
      if (!boundsContain(currentSight, previous.seenVisualBounds)) {
        previous.trailingLeftVisualAtMs ??= nowMs;
      }

      if (boundsContain(nextActive.window.tileBounds, previous.seenVisualBounds)) {
        // Completely covered by the new active static window: unsubscribe old handle now,
        // and carry forward its seen visual bounds & earliest leave-time if still unexpired.
        evicted.push(previous.handle);
        if (
          previous.trailingLeftVisualAtMs === null
          || nowMs - previous.trailingLeftVisualAtMs < this.retentionMs
        ) {
          nextActive.seenVisualBounds = unionTileBounds(nextActive.seenVisualBounds, previous.seenVisualBounds);
          if (!boundsContain(currentSight, nextActive.seenVisualBounds)) {
            nextActive.trailingLeftVisualAtMs = previous.trailingLeftVisualAtMs ?? nowMs;
          }
        }
      } else {
        const existingCovers = [
          nextActive.window.tileBounds,
          ...this.retained.map((lease) => lease.window.tileBounds),
        ];
        const leftVisualAtMs = previous.trailingLeftVisualAtMs ?? nowMs;
        const expiresAtMs = leftVisualAtMs + this.retentionMs;
        if (expiresAtMs <= nowMs || isRectCoveredBy(previous.seenVisualBounds, existingCovers)) {
          evicted.push(previous.handle);
        } else {
          this.retained.push({
            id: this.nextLeaseId++,
            window: previous.window,
            seenVisualBounds: previous.seenVisualBounds,
            leftVisualAtMs,
            expiresAtMs,
            queryCount: previous.queryCount,
            handle: previous.handle,
          });
        }
      }
    }

    // Subsumption-prune existing retained leases from newest to oldest: if a retained lease's
    // seen visual footprint is now completely covered by the active window + newer retained
    // leases (e.g., player walked back over an earlier region), unsubscribe it immediately.
    if (this.retained.length > 0) {
      const keptReverse: RetainedTopsideStaticLease<THandle>[] = [];
      for (let i = this.retained.length - 1; i >= 0; i -= 1) {
        const candidate = this.retained[i]!;
        const covers = [
          nextActive.window.tileBounds,
          ...keptReverse.map((lease) => lease.window.tileBounds),
        ];
        if (isRectCoveredBy(candidate.seenVisualBounds, covers)) {
          evicted.push(candidate.handle);
        } else {
          keptReverse.push(candidate);
        }
      }
      this.retained = keptReverse.reverse();
    }

    // Enforce hard retention cap by evicting the earliest-expiring leases first.
    while (this.retained.length > this.maxRetainedLeases) {
      let oldestIndex = 0;
      for (let i = 1; i < this.retained.length; i += 1) {
        if (this.retained[i]!.expiresAtMs < this.retained[oldestIndex]!.expiresAtMs) {
          oldestIndex = i;
        }
      }
      const [removed] = this.retained.splice(oldestIndex, 1);
      if (removed !== undefined) evicted.push(removed.handle);
    }

    return evicted;
  }

  /** Expire all retained leases whose deadline <= `nowMs` and return their handles to unsubscribe. */
  pruneExpired(nowMs: number): THandle[] {
    if (this.retained.length === 0) return [];
    const evicted: THandle[] = [];
    const remaining: RetainedTopsideStaticLease<THandle>[] = [];
    for (const lease of this.retained) {
      if (lease.expiresAtMs <= nowMs) evicted.push(lease.handle);
      else remaining.push(lease);
    }
    this.retained = remaining;
    return evicted;
  }

  /** Clear active + all retained leases, returning every handle to unsubscribe. */
  clear(): THandle[] {
    const handles: THandle[] = [];
    if (this.activeWindow !== null) {
      handles.push(this.activeWindow.handle);
      this.activeWindow = null;
    }
    for (const lease of this.retained) handles.push(lease.handle);
    this.retained = [];
    return handles;
  }
}
