import { collisionCellIndex } from '../movement.js';
import { RULE_MEDIA } from '../rule-catalogue.js';
import type { CollisionMap } from '../state.js';
import { tileTargetIsBlocked, type TileTarget } from '../tile-targeting.js';
import type { Ground } from './model.js';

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
