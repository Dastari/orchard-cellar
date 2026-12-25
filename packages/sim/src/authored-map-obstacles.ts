import type { ContentRegistry } from './content/registry.js';
import { solidPartBoxes } from './map-cell-parts.js';
import { standsOnDeck } from './map-decks.js';
import { TILE_SIZE_FIXED, type CollisionObstacle, type MovementMedium } from './state.js';
import { mapLandmarkCollisionObstacle, type MapDocumentV3 } from './map-document-v3.js';
import { mapLandmarkFeetObstacles, mapObjectBlocksWater, mapObjectCollisionObstacles } from './object-bounds.js';

export interface AuthoredMapObstacle { readonly sourceId: string; readonly obstacle: CollisionObstacle }

const QUARTER = TILE_SIZE_FIXED / 4;
/** The quarter tiles that painted trunks and walls block on open tiles, from north to south. */
function paintedObstacles(document: MapDocumentV3): readonly AuthoredMapObstacle[] {
  const found: (AuthoredMapObstacle & { readonly tileX: number; readonly tileY: number })[] = [];
  for (const [cell, { parts }] of Object.entries(document.cells)) {
    const solid = parts?.find(({ slot }) => slot === 'solid')?.family;
    if (solid === undefined) continue;
    const [tileX, tileY] = cell.split(',').map(Number) as [number, number];
    for (const [x, y, width, height] of solidPartBoxes(solid)) {
      const left = tileX * TILE_SIZE_FIXED + x * QUARTER, top = tileY * TILE_SIZE_FIXED + y * QUARTER;
      found.push({ sourceId: `cell:${cell}`, tileX, tileY, obstacle: { left, top, right: left + width * QUARTER - 1, bottom: top + height * QUARTER - 1 } });
    }
  }
  return found.sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX).map(({ sourceId, obstacle }) => ({ sourceId, obstacle }));
}

/** Everything a map document's objects, landmarks and painted ground block, in the one order the
 * published chunks, the server's compiled island and the client preview share. */
export function authoredMapObstacles(
  document: MapDocumentV3, medium: MovementMedium, registry?: ContentRegistry,
): readonly AuthoredMapObstacle[] {
  const result: AuthoredMapObstacle[] = [];
  for (const object of document.objects) {
    if (standsOnDeck(document.decks, object)) continue;
    if (medium === 'ground' || (medium === 'water' && mapObjectBlocksWater(document, object))) {
      for (const obstacle of mapObjectCollisionObstacles(document, object)) result.push({ sourceId: `object:${object.id}`, obstacle });
    }
  }
  for (const landmark of document.landmarks) {
    // The content's decoration list decides whether a kind blocks at all; the foot table decides where.
    const whole = mapLandmarkCollisionObstacle(landmark, medium, registry);
    if (whole === null) continue;
    for (const obstacle of (medium === 'ground' ? mapLandmarkFeetObstacles(document.landmarks, landmark) : null) ?? [whole]) {
      result.push({ sourceId: `landmark:${landmark.id}`, obstacle });
    }
  }
  // Last, so that a map without painted ground keeps every place in the list.
  if (medium === 'ground') result.push(...paintedObstacles(document));
  return result;
}
