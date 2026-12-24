import { describe, expect, it } from 'vitest';
import { shotObstructed } from './ranged.js';
import { sightLines } from './sight-lines.js';
import { TILE_SIZE_FIXED as T, type CollisionMap, type CollisionObstacle } from './state.js';

const box = (x: number, y: number, width = 1, height = 1): CollisionObstacle =>
  ({ left: x * T, top: y * T, right: (x + width) * T, bottom: (y + height) * T });
const field = (obstacles: readonly CollisionObstacle[]): CollisionMap => ({ width: 64, height: 64, blocked: new Uint8Array(64 * 64), obstacles });
const at = (x: number, y: number) => ({ x: Math.round(x * T), y: Math.round(y * T) });

describe('sight lines', () => {
  it('say the same as the test for arrows', () => {
    let seed = 7;
    const next = (most: number) => { seed = Math.imul(seed, 48_271) % 2_147_483_647; return Math.abs(seed) % most; };
    const map = field(Array.from({ length: 180 }, () => box(next(60), next(60), 1 + next(4), 1 + next(4))));
    const lines = sightLines(map);
    let blocked = 0;
    for (let index = 0; index < 400; index += 1) {
      const from = at(1 + next(600) / 10, 1 + next(600) / 10), to = at(1 + next(600) / 10, 1 + next(600) / 10);
      expect(lines.blocked(from, to)).toBe(shotObstructed(from, to, map));
      if (lines.blocked(from, to)) blocked += 1;
    }
    expect(blocked).toBeGreaterThan(40);
    expect(blocked).toBeLessThan(400);
  });
  it('go over low things', () => {
    expect(sightLines(field([{ ...box(5, 5, 1, 3), low: true }])).blocked(at(2, 6), at(9, 6))).toBe(false);
  });
  it('let the light of a lamp out of its own post, not through a wall', () => {
    const post = box(10, 9.6, .5, .4);
    expect(sightLines(field([post])).shaded(at(6, 10), at(10.25, 9.9))).toBe(false);
    expect(sightLines(field([post, box(8, 5, 1, 10)])).shaded(at(6, 10), at(10.25, 9.9))).toBe(true);
  });
});
