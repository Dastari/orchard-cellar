/** Is there a wall between two people? The dearest question a watcher asks, and the last.
 *
 * It is the very test arrows use, so whatever stops an arrow stops a look. The things of a place are sorted into squares
 * of eight tiles, and only the squares between the two are asked: seven times as quick as asking all of them. */
import { firstProjectileBlock, shotObstructed, type ProjectilePoint } from './ranged.js';
import { collisionOnLevel, standsUp, type Standing } from './deck.js';
import { TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle, type Vec2Fixed } from './state.js';

const SQUARE = 8 * TILE_SIZE_FIXED;
const squareKey = (x: number, y: number): number => (y + 4_096) * 16_384 + x + 4_096;
/** Light reaches past the post or wall it hangs on. */
const LAMP_FITTING = TILE_SIZE_FIXED;

export interface SightLines {
  readonly blocked: (from: Standing, to: Standing) => boolean;
  /** Whether a wall keeps the light of this lamp from a spot. The lamp's own post does not. */
  readonly shaded: (spot: Standing, lamp: Vec2Fixed) => boolean;
}

/** Sorts nothing until somebody asks. Make one for each place and tick. */
export function sightLines(collision: CollisionMap): SightLines {
  let squares: Map<number, CollisionObstacle[]> | null = null;
  const sorted = (): Map<number, CollisionObstacle[]> => {
    if (squares !== null) return squares;
    squares = new Map();
    for (const obstacle of collision.obstacles ?? []) {
      if (obstacle.low === true) continue;
      const right = Math.floor(obstacle.right / SQUARE), bottom = Math.floor(obstacle.bottom / SQUARE);
      for (let y = Math.floor(obstacle.top / SQUARE); y <= bottom; y += 1) {
        for (let x = Math.floor(obstacle.left / SQUARE); x <= right; x += 1) {
          const key = squareKey(x, y), square = squares.get(key);
          if (square === undefined) squares.set(key, [obstacle]); else square.push(obstacle);
        }
      }
    }
    return squares;
  };
  const between = (from: ProjectilePoint, to: ProjectilePoint): CollisionMap => {
    const all = sorted(), found: CollisionObstacle[] = [];
    // A tile more on every side: a look starts at the feet, a little above the anchor.
    const left = Math.floor((Math.min(from.x, to.x) - TILE_SIZE_FIXED) / SQUARE), right = Math.floor((Math.max(from.x, to.x) + TILE_SIZE_FIXED) / SQUARE);
    const top = Math.floor((Math.min(from.y, to.y) - TILE_SIZE_FIXED) / SQUARE), bottom = Math.floor((Math.max(from.y, to.y) + TILE_SIZE_FIXED) / SQUARE);
    for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) {
      const square = all.get(squareKey(x, y));
      if (square !== undefined) found.push(...square);
    }
    return { ...collision, obstacles: found };
  };
  return {
    blocked: (from, to) => shotObstructed(from, to, between(from, to)),
    shaded: (spot, lamp) => {
      const hit = firstProjectileBlock(spot, lamp, collisionOnLevel(between(spot, lamp), standsUp(spot, spot.deck, collision)));
      return hit !== null && Math.hypot(hit.x - lamp.x, hit.y - lamp.y) > LAMP_FITTING;
    },
  };
}
