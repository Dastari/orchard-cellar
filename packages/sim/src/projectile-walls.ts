import type { CollisionMap } from './state.js';

interface Point { readonly x: number; readonly y: number }

/** Where a flight first meets a painted wall or trunk (`CollisionObstacle.wall`), as a part of the way
 * from 0 to 1, or null. A flight that begins inside one is let out: the archer may stand against it. */
export function wallHitFraction(from: Point, to: Point, obstacles: CollisionMap['obstacles']): number | null {
  let nearest: number | null = null;
  for (const box of obstacles ?? []) {
    if (box.wall !== true) continue;
    let enter = Number.NEGATIVE_INFINITY, leave = Number.POSITIVE_INFINITY;
    for (const [start, end, low, high] of [[from.x, to.x, box.left, box.right], [from.y, to.y, box.top, box.bottom]] as const) {
      if (start === end) { if (start < low || start > high) leave = Number.NEGATIVE_INFINITY; continue; }
      const a = (low - start) / (end - start), b = (high - start) / (end - start);
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    }
    if (enter > leave || enter <= 0 || enter > 1) continue;
    if (nearest === null || enter < nearest) nearest = enter;
  }
  return nearest;
}
