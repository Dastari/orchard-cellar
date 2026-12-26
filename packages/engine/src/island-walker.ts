import {
  collisionMapForCompiledMapDocument, compileMapDocument, createTileWalker, terrainDocumentForMapV3, type MapDocumentV3,
} from '@orchard/sim';
import { liveMapObjectCollisionObstacles } from './live-map-runtime.js';

const collisions = new WeakMap<MapDocumentV3, ReturnType<typeof collisionMapForCompiledMapDocument>>();
/** The closed tiles of a map. Working them out reads the whole map, so one map is read once. */
export function mapCollision(map: MapDocumentV3): ReturnType<typeof collisionMapForCompiledMapDocument> {
  let known = collisions.get(map);
  if (known === undefined) { known = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map))); collisions.set(map, known); }
  return known;
}

/** Shared by island acceptance and offline job routes: the pixel-by-pixel walker of `@orchard/sim` against terrain and resolved prefab hitboxes. */
export function createIslandWalker(target: MapDocumentV3) {
  const obstacles = liveMapObjectCollisionObstacles(target), { allowed, walk, cross, climb } = createTileWalker(mapCollision(target), obstacles);
  return { allowed, walk, cross, climb, collisionObstacles: obstacles.length };
}
