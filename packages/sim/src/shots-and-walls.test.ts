import { describe, expect, it } from 'vitest';
import { firstProjectileTerrainHit, shotObstructed } from './ranged.js';
import { TILE_SIZE_FIXED as TILE, type CollisionMap } from './state.js';

const SIZE = 24;
/** A block of `high` steps, tiles 8 to 15 both ways. */
const block = (high: number, more: Partial<CollisionMap> = {}): CollisionMap => ({ width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE), terrainTransitions: [], ...more,
  elevations: Int16Array.from({ length: SIZE * SIZE }, (_, at) => { const x = at % SIZE, y = Math.floor(at / SIZE); return x > 7 && x < 16 && y > 7 && y < 16 ? high : 0; }) });
const at = (tileX: number, tileY: number) => ({ x: tileX * TILE + TILE / 2, y: tileY * TILE + TILE / 2 });
/** From the ground before each side to the middle of the block. */
const SIDES = [['south', 12, 19], ['north', 12, 4], ['west', 4, 12], ['east', 19, 12]] as const;

describe('shots and tall walls', () => {
  it.each(SIDES)('do not go up a wall of two to eight steps from the %s, and lie before it', (_, x, y) => {
    for (const high of [2, 3, 5, 8]) {
      const hit = firstProjectileTerrainHit(at(x, y), at(12, 12), block(high))!;
      expect(hit.kind).toBe('terrain');
      // The last tile of the low ground, right at the wall.
      expect(hit.id).toBe({ '12,19': '12:16', '12,4': '12:7', '4,12': '7:12', '19,12': '16:12' }[`${x},${y}`]);
      expect(hit.x === at(x, y).x || hit.y === at(x, y).y).toBe(true);
      expect(shotObstructed(at(x, y), at(12, 12), block(high))).toBe(true);
    }
  });
  it.each(SIDES)('go up one step and down from any height, %s', (_, x, y) => {
    for (const high of [0, 1]) expect(firstProjectileTerrainHit(at(x, y), at(12, 12), block(high))).toBeNull();
    for (const high of [1, 2, 5, 8]) expect(firstProjectileTerrainHit(at(12, 12), at(x, y), block(high))).toBeNull();
  });
  it('go nowhere from right at the foot, and are found again by the next stretch of the flight', () => {
    const foot = { x: 12 * TILE + 5, y: 16 * TILE };
    expect(firstProjectileTerrainHit(foot, { x: foot.x, y: foot.y - 1 }, block(3))).toEqual({ kind: 'terrain', id: '12:16', fraction: 0, ...foot });
  });
  it('do not ask for heights in rooms that lie on one plane, or on old maps without them', () => {
    expect(firstProjectileTerrainHit(at(12, 19), at(12, 12), block(3, { fixedTerrainPlane: 0 }))).toBeNull();
    const { elevations: heights, ...flat } = block(3); expect(heights).toBeDefined();
    expect(firstProjectileTerrainHit(at(12, 19), at(12, 12), flat)).toBeNull();
  });
});
