import { terrainProjectedDepthAtFoot, type TerrainArray } from '@orchard/engine/terrain-sampling';

/** Pointer and camera are projected pixels. Arrow endpoints are logical pixels.
 * Start on the shooter's plane so the same height wins on overlapping ledges.
 * A second sample handles a change of elevation at the destination. */
export function bowAimFromCursor(
  terrain: TerrainArray,
  origin: { x: number; y: number },
  cursor: { x: number; y: number },
  cameraX: number, cameraY: number, zoom: number,
) {
  const x = cameraX + cursor.x / zoom;
  const projectedY = cameraY + cursor.y / zoom;
  const depth = terrainProjectedDepthAtFoot(terrain, origin.x, origin.y);
  let y = projectedY + depth;
  const otherDepth = terrainProjectedDepthAtFoot(terrain, x, y);
  if (otherDepth !== depth && terrainProjectedDepthAtFoot(terrain, x, projectedY + otherDepth) === otherDepth) {
    y = projectedY + otherDepth;
  }
  return { x: x - origin.x, y: y - origin.y };
}
