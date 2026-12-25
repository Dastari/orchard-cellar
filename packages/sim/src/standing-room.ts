import { stepped, type Standing } from './deck.js';
import { movementPositionAllowed, playerHitboxBounds, positionCollides, positionCollidesTerrain } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type Vec2Fixed } from './state.js';

/** Fewer free steps than this around an actor is a gap between objects, not a place: one tile of them. */
const ROOM_STEPS = 256;
const REACH = 3 * TILE_SIZE_FIXED;
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

function hasRoom(from: Standing, map: CollisionMap): boolean {
  const seen = new Set([`${from.x}:${from.y}`]), queue: Standing[] = [from];
  for (let index = 0; index < queue.length; index += 1) for (const [dx, dy] of STEPS) {
    const at = queue[index]!, to = { x: at.x + dx * FIXED_UNITS_PER_PIXEL, y: at.y + dy * FIXED_UNITS_PER_PIXEL }, key = `${to.x}:${to.y}`;
    if (seen.has(key) || !movementPositionAllowed(at, to, map)) continue;
    if (seen.add(key).size >= ROOM_STEPS) return true;
    queue.push(stepped(at, to, map));
  }
  return false;
}
/** Where to put an actor whom changed objects have closed in, or null when they can walk.
 *
 * An actor inside one grown object walks out of it by the movement rule. Between
 * two objects they may not be able to; then the nearest open ground takes them.
 * Terrain is left alone: an actor on water or in a wall is somebody else's case. */
export function standingRoomRescue(position: Standing, whole: CollisionMap): Vec2Fixed | null {
  if (positionCollidesTerrain(position, whole)) return null;
  const { left, right, top, bottom } = playerHitboxBounds(position), margin = 2 * REACH;
  const map = { ...whole, obstacles: (whole.obstacles ?? []).filter(o => o.right >= left - margin && o.left <= right + margin && o.bottom >= top - margin && o.top <= bottom + margin) };
  if (map.obstacles.length === 0 || hasRoom(position, map)) return null;
  const candidates: { readonly x: number; readonly y: number; readonly distance: number }[] = [];
  for (let dy = -REACH; dy <= REACH; dy += 2 * FIXED_UNITS_PER_PIXEL) for (let dx = -REACH; dx <= REACH; dx += 2 * FIXED_UNITS_PER_PIXEL) {
    if (dx * dx + dy * dy <= REACH * REACH) candidates.push({ x: position.x + dx, y: position.y + dy, distance: dx * dx + dy * dy });
  }
  candidates.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x);
  for (const { x, y } of candidates) if (!positionCollides({ x, y }, map) && hasRoom({ x, y }, map)) return { x, y };
  return null;
}
