/** Topside live vision in tiles. The stream has a separate movement guard. */
export const TOPSIDE_SIGHT_RADIUS_TILES = 24;

/** The terrain tracker already adds its own projection margin and scrolling lookahead.
 * Zoom and camera clamping must not pull the pinned chunks away from the player. */
export function sightTileBounds(x: number, y: number) {
  return {
    minX: Math.floor(x - TOPSIDE_SIGHT_RADIUS_TILES),
    minY: Math.floor(y - TOPSIDE_SIGHT_RADIUS_TILES),
    maxX: Math.ceil(x + TOPSIDE_SIGHT_RADIUS_TILES),
    maxY: Math.ceil(y + TOPSIDE_SIGHT_RADIUS_TILES),
  };
}
