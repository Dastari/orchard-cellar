import { collisionCellIndex } from '../movement.js';
import { RULE_MEDIA } from '../rule-catalogue.js';
import type { CollisionMap } from '../state.js';
import { tileTargetIsBlocked, type TileTarget } from '../tile-targeting.js';
import { offset, type Direction, type Ground } from './model.js';

/**
 * What a tile without rails is. The world and the game both ask here, each with its own collision maps, and what lies
 * on a tile comes from the map of the land itself. `water` is where boats go, or null where the land has none.
 */
export function groundAt(ground: CollisionMap, water: () => CollisionMap | null, tile: TileTarget): Ground {
  if (tileTargetIsBlocked(ground, tile)) {
    const sea = water();
    return sea && !tileTargetIsBlocked(sea, tile) ? 'water' : 'blocked';
  }
  const medium = RULE_MEDIA[ground.traversalChannels?.medium[collisionCellIndex(ground, tile.tileX, tile.tileY)] ?? 0];
  return medium === 'shallow_water' || medium === 'deep_water' ? 'shallows' : 'floor';
}

/**
 * How many levels the ground falls from a tile to the next one on that side. 0 where it does not fall, where a stair or
 * a slope begins or ends, and in a cellar, where height is only drawn.
 */
export function cliffFall(ground: CollisionMap, tile: TileTarget, side: Direction): number {
  const { elevations, fixedTerrainPlane, terrainTransitions = [], width, height, originX = 0, originY = 0 } = ground;
  if (elevations === undefined || fixedTerrainPlane !== undefined) return 0;
  const next = offset({ spaceId: 0, ...tile }, side), pair = [tile, next];
  const inside = ({ tileX, tileY }: TileTarget) => tileX >= originX && tileY >= originY && tileX < originX + width && tileY < originY + height;
  if (!pair.every(inside)) return 0;
  const taken = terrainTransitions.some((way) => pair.some(({ tileX, tileY }) => (
    (way.lowerTileX === tileX && way.lowerTileY === tileY) || (way.upperTileX === tileX && way.upperTileY === tileY))));
  const level = ({ tileX, tileY }: TileTarget) => elevations[collisionCellIndex(ground, tileX, tileY)] ?? 0;
  return taken ? 0 : Math.max(0, level(tile) - level(next));
}

/** How many levels the ground of a tile lies above the low land. 0 in a cellar, where height is only drawn. */
export function landLevel(ground: CollisionMap, { tileX, tileY }: TileTarget): number {
  return ground.fixedTerrainPlane !== undefined ? 0 : Math.max(0, ground.elevations?.[collisionCellIndex(ground, tileX, tileY)] ?? 0);
}

/** How high the land lies, in levels. */
export interface LandHeights { readonly top: number; level(tile: TileTarget): number }
/** Null where all of it is flat, and in a cellar, where height is only drawn. */
export function landHeights(ground: CollisionMap): LandHeights | null {
  const { elevations, fixedTerrainPlane } = ground;
  if (elevations === undefined || fixedTerrainPlane !== undefined) return null;
  let top = 0;
  for (const level of elevations) top = Math.max(top, level);
  return top < 1 ? null : { top, level: (tile) => landLevel(ground, tile) };
}
