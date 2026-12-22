import type { ContentRegistry } from './content/registry.js';
import type { CollisionObstacle, MovementMedium } from './state.js';
import { mapLandmarkCollisionObstacle, type MapDocumentV3 } from './map-document-v3.js';
import { mapLandmarkFeetObstacles, mapObjectCollisionObstacles } from './object-bounds.js';

export interface AuthoredMapObstacle { readonly sourceId: string; readonly obstacle: CollisionObstacle }

/** Everything a map document's objects and landmarks block, in the one order the
 * published chunks, the server's compiled island and the client preview share. */
export function authoredMapObstacles(
  document: MapDocumentV3, medium: MovementMedium, registry?: ContentRegistry,
): readonly AuthoredMapObstacle[] {
  const result: AuthoredMapObstacle[] = [];
  if (medium === 'ground') for (const object of document.objects) {
    for (const obstacle of mapObjectCollisionObstacles(document, object)) result.push({ sourceId: `object:${object.id}`, obstacle });
  }
  for (const landmark of document.landmarks) {
    // The content's decoration list decides whether a kind blocks at all; the foot table decides where.
    const whole = mapLandmarkCollisionObstacle(landmark, medium, registry);
    if (whole === null) continue;
    for (const obstacle of (medium === 'ground' ? mapLandmarkFeetObstacles(document.landmarks, landmark) : null) ?? [whole]) {
      result.push({ sourceId: `landmark:${landmark.id}`, obstacle });
    }
  }
  return result;
}
