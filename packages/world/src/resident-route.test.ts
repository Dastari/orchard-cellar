import { expect, it } from 'vitest';
import {
  FIXED_UNITS_PER_PIXEL as pixel,
  playerHitboxBounds,
  TILE_SIZE_FIXED as tile,
  type CollisionMap,
  type CollisionObstacle,
} from '@orchard/sim';
import { advance, route, same, site, type Point } from './resident-route.js';

const centre = (x: number, y = 2) => site(0, x, y);
function street(width = 12, height = 5) {
  return { width, height, blocked: new Uint8Array(width * height), obstacles: [] as CollisionObstacle[] };
}

// Replay turns against the full, unfiltered map, including the first bend
// from an off-grid position. Bound the loop even if a waypoint is bad.
function walk(map: CollisionMap, from: Point, goal: Point) {
  const path = route(map, from, goal);
  expect(path).toEqual(route(map, from, goal));
  let p = from;
  for (const target of path) {
    for (let i = 0; !same(p, target) && i < 10000; i++) {
      const next = advance(map, p, target);
      if (!next) throw new Error('planned step collides');
      p = next;
    }
    expect(same(p, target)).toBe(true);
  }
  expect(same(p, goal)).toBe(true);
  return path;
}

it('defers unused side branches on a long street and retains distant goals', () => {
  let checks = 0;
  const map = {
    ...street(720),
    clearance: () => {
      checks++;
      return true;
    },
  };
  const path = route(map, centre(1), centre(701));
  expect(path).toEqual([{ x: centre(701).x, y: centre(701).y }]);
  expect(checks).toBe(700 * tile / pixel);
});

it('bounds exploration when the goal is enclosed', () => {
  const map = street(80, 80);
  const goal = centre(40, 40);
  map.blocked[40 * map.width + 40] = 1;
  let checks = 0;
  const clearance = () => {
    checks++;
    return true;
  };
  expect(route({ ...map, clearance }, centre(1), goal)).toEqual([]);
  expect(checks).toBeGreaterThan(0);
  expect(checks).toBeLessThanOrEqual(768 * 4 * tile / pixel);
});

it('replans from mid-step around a new footprint-only obstruction and forgets removed geometry', () => {
  const map = street();
  const goal = centre(10);
  const interrupted = advance(map, centre(3), goal, 3)!;
  const direct = walk(map, interrupted, goal);
  const { right, top } = playerHitboxBounds(interrupted);
  map.obstacles.push({ left: right + 1, right: right + 1, top, bottom: top });
  expect(advance(map, interrupted, direct[0]!)).toBeNull();
  expect(walk(map, interrupted, goal)).not.toEqual(direct);
  map.obstacles.pop();
  expect(walk(map, interrupted, goal)).toEqual(direct);
});

it('allows another approach to a tile when a thin obstacle cuts only one edge', () => {
  const map = street();
  const goal = centre(4);
  const x = goal.x - tile / 2;
  map.obstacles.push({ left: x, right: x, top: goal.y - tile, bottom: goal.y });
  expect(walk(map, centre(3), goal).length).toBeGreaterThan(1);
});

it('preserves escape from overlap and respects contour and terrain changes', () => {
  const map = street(8, 1);
  const start = centre(1, 0);
  const goal = centre(6, 0);
  const bounds = playerHitboxBounds(start);
  map.obstacles.push({ ...bounds, right: bounds.left + pixel });
  walk(map, start, goal);
  map.blocked[4] = 1;
  expect(route(map, start, goal)).toEqual([]);
  map.blocked[4] = 0;
  const elevations = new Int16Array(8).fill(1, 4);
  expect(route({ ...map, elevations, terrainTransitions: [] }, start, goal)).toEqual([]);
});
