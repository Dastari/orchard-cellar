import { COAST_PILOT_TILES, TILE_SIZE_FIXED, collisionTileIsBlocked, type CollisionMap } from '@orchard/sim';

/** Coast Pilot: the colour of water a boat cannot cross. */
export const COAST_HAZARD_COLOR = '#d9744f';

/** Which tiles of water around the boat it cannot cross: shallows, rocks and reefs. Worked out once for every tile the
 * boat moves, together with the ground of the small map. */
export function coastHazards(
  water: CollisionMap, centerTileX: number, centerTileY: number, isWater: (tileX: number, tileY: number) => boolean,
): (tileX: number, tileY: number) => boolean {
  const inRange = (tileX: number, tileY: number) => Math.hypot(tileX - centerTileX, tileY - centerTileY) <= COAST_PILOT_TILES;
  const rocks = new Set<string>();
  for (const rock of water.obstacles ?? []) {
    const right = Math.floor(rock.right / TILE_SIZE_FIXED), bottom = Math.floor(rock.bottom / TILE_SIZE_FIXED);
    const left = Math.max(Math.floor(rock.left / TILE_SIZE_FIXED), centerTileX - COAST_PILOT_TILES);
    const top = Math.max(Math.floor(rock.top / TILE_SIZE_FIXED), centerTileY - COAST_PILOT_TILES);
    for (let y = top; y <= Math.min(bottom, centerTileY + COAST_PILOT_TILES); y += 1) {
      for (let x = left; x <= Math.min(right, centerTileX + COAST_PILOT_TILES); x += 1) rocks.add(`${x}:${y}`);
    }
  }
  return (tileX, tileY) => inRange(tileX, tileY) && isWater(tileX, tileY)
    && (collisionTileIsBlocked(water, tileX, tileY) || rocks.has(`${tileX}:${tileY}`));
}
