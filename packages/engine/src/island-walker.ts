import {
  collisionMapForCompiledMapDocument, compileMapDocument, FIXED_UNITS_PER_PIXEL, movementPositionAllowed, PLAYER_HITBOX_FOOT_OFFSET,
  terrainDocumentForMapV3, TILE_SIZE_FIXED, type MapDocumentV3,
} from '@orchard/sim';
import { liveMapObjectCollisionObstacles } from './live-map-runtime.js';

const point = (x: number, y: number) => ({
  x: x * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
  y: y * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 + PLAYER_HITBOX_FOOT_OFFSET + 1,
});
const collisions = new WeakMap<MapDocumentV3, ReturnType<typeof collisionMapForCompiledMapDocument>>();
/** The closed tiles of a map. Working them out reads the whole map, so one map is read once. */
export function mapCollision(map: MapDocumentV3): ReturnType<typeof collisionMapForCompiledMapDocument> {
  let known = collisions.get(map);
  if (known === undefined) { known = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map))); collisions.set(map, known); }
  return known;
}

// Shared by island acceptance and offline job routes. Sample every pixel
// against terrain and nearby resolved prefab hitboxes.
export function createIslandWalker(target: MapDocumentV3) {
  const map = mapCollision(target);
  const obstacles = liveMapObjectCollisionObstacles(target),
    buckets = new Map<string, (typeof obstacles)[number][]>();
  for (const o of obstacles)
    for (
      let y = Math.floor(o.top / TILE_SIZE_FIXED);
      y <= Math.floor(o.bottom / TILE_SIZE_FIXED);
      y++
    )
      for (
        let x = Math.floor(o.left / TILE_SIZE_FIXED);
        x <= Math.floor(o.right / TILE_SIZE_FIXED);
        x++
      ) {
        const k = `${x},${y}`;
        const bucket = buckets.get(k) ?? [];
        bucket.push(o);
        buckets.set(k, bucket);
      }
  const contexts = new Map<string, typeof map>();
  const allowed = (
    from: ReturnType<typeof point>,
    to: ReturnType<typeof point>,
  ) => {
    const x = Math.floor(to.x / TILE_SIZE_FIXED),
      y = Math.floor((to.y - PLAYER_HITBOX_FOOT_OFFSET) / TILE_SIZE_FIXED),
      k = `${x},${y}`;
    let nearby = contexts.get(k);
    if (!nearby) {
      const found = new Set<(typeof obstacles)[number]>();
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          for (const o of buckets.get(`${x + dx},${y + dy}`) ?? [])
            found.add(o);
      nearby = { ...map, obstacles: [...found] };
      contexts.set(k, nearby);
    }
    return movementPositionAllowed(from, to, nearby);
  };
  const walk = (x: number, y: number, dx: number, dy: number) => {
    let current = point(x, y);
    const end = point(x + dx, y + dy);
    if (!allowed(current, current)) return false;
    while (current.x !== end.x || current.y !== end.y) {
      const next = {
        x:
          current.x +
          Math.sign(end.x - current.x) *
            Math.min(FIXED_UNITS_PER_PIXEL, Math.abs(end.x - current.x)),
        y:
          current.y +
          Math.sign(end.y - current.y) *
            Math.min(FIXED_UNITS_PER_PIXEL, Math.abs(end.y - current.y)),
      };
      if (!allowed(current, next)) return false;
      current = next;
    }
    return true;
  };
  return { allowed, walk, collisionObstacles: obstacles.length };
}
