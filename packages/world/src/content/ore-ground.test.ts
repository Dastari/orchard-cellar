import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle } from '@orchard/sim';
import { oreGroundOpen } from './ore-ground.js';

const map = (over: Partial<CollisionMap> = {}): CollisionMap => ({ width: 4, height: 4, blocked: new Uint8Array(16), ...over });
/** A box in quarter tiles from the north west corner of a tile. */
const box = (tileX: number, tileY: number, x: number, y: number, width: number, height: number): CollisionObstacle => {
  const quarter = TILE_SIZE_FIXED / 4, left = tileX * TILE_SIZE_FIXED + x * quarter, top = tileY * TILE_SIZE_FIXED + y * quarter;
  return { left, top, right: left + width * quarter - 1, bottom: top + height * quarter - 1 };
};

describe('ground that carries ore', () => {
  it('is open ground of the island and nothing outside it', () => {
    expect(oreGroundOpen(map(), 1, 2)).toBe(true);
    expect(oreGroundOpen(map(), 4, 2)).toBe(false);
    expect(oreGroundOpen(map({ originX: 10, originY: 20 }), 11, 22)).toBe(true);
    expect(oreGroundOpen(map({ originX: 10, originY: 20 }), 1, 2)).toBe(false);
  });
  it('is not the closed inside of a wood, water or a cliff', () => {
    const blocked = new Uint8Array(16);
    blocked[2 * 4 + 1] = 1;
    expect(oreGroundOpen(map({ blocked }), 1, 2)).toBe(false);
    expect(oreGroundOpen(map({ blocked }), 2, 2)).toBe(true);
  });
  it('asks for the level the tile lies on', () => {
    const elevations = new Int16Array(16), terrainPlaneBlocked = new Uint8Array(32);
    elevations[5] = 1;
    terrainPlaneBlocked[16 + 5] = 1; // closed on level 1, where tile 1,1 lies
    terrainPlaneBlocked[16 + 6] = 1; // closed on level 1, but tile 2,1 lies on level 0
    const ground = map({ elevations, terrainPlaneBlocked, terrainMinimumElevation: 0 });
    expect(oreGroundOpen(ground, 1, 1)).toBe(false);
    expect(oreGroundOpen(ground, 2, 1)).toBe(true);
  });
  it('leaves room beside a trunk, and none where the trunk stands', () => {
    expect(oreGroundOpen(map({ obstacles: [box(1, 1, 1, 2, 2, 2)] }), 1, 1)).toBe(false);
    expect(oreGroundOpen(map({ obstacles: [box(1, 1, 0, 0, 4, 2)] }), 1, 1)).toBe(true);
    expect(oreGroundOpen(map({ obstacles: [box(2, 1, 0, 0, 4, 4)] }), 1, 1)).toBe(true);
  });
});
