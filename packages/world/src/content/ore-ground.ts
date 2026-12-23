import {
  boundsOverlap, collisionTileIsBlocked, collisionTileIsBlockedAtPlane, survivalOreObstacle, type CollisionMap,
} from '@orchard/sim';

/** Whether a rock or vein can stand on a tile of the published island: the ground is open there (no water, no cliff,
 * not the closed inside of a painted wood), and nothing the map itself puts there (a trunk, a wall, a building) stands
 * where the rock would. What players and the live world put there is asked separately. */
export function oreGroundOpen(ground: CollisionMap, tileX: number, tileY: number): boolean {
  if (collisionTileIsBlocked(ground, tileX, tileY)) return false;
  const elevation = ground.elevations?.[(tileY - (ground.originY ?? 0)) * ground.width + tileX - (ground.originX ?? 0)] ?? 0;
  if (collisionTileIsBlockedAtPlane(ground, tileX, tileY, elevation)) return false;
  const body = survivalOreObstacle(tileX, tileY);
  return ground.obstacles?.some(obstacle => boundsOverlap(body, obstacle)) !== true;
}
