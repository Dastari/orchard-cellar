import { describe, expect, it } from 'vitest';
import { climbTile, findClimbUpLanding, type ClimbDirection } from './climb.js';
import { findRopePlace, reachesRope, ropeAhead, ropeFoot, ropesAtOnce, ROPE_STEPS_FROM_ABOVE } from './climbing-rope.js';
import { PLAYER_HITBOX_FOOT_OFFSET as FOOT, terrainPlaneAtPosition } from './movement.js';
import { TILE_SIZE_FIXED as TILE, type CollisionMap, type Vec2Fixed } from './state.js';
import { terrainPlaneCollisionBytesForElevationGrid } from './terrain-plane-collision.js';

const SIZE = 40;
function land(level: (x: number, y: number) => number, water: (x: number, y: number) => boolean = () => false): CollisionMap {
  const at = <T>(read: (x: number, y: number) => T): T[] => Array.from({ length: SIZE * SIZE }, (_, index) => read(index % SIZE, Math.floor(index / SIZE)));
  const elevations = Int16Array.from(at(level));
  return { width: SIZE, height: SIZE, blocked: Uint8Array.from(at((x, y) => water(x, y) ? 1 : 0)), elevations, terrainTransitions: [], terrainMinimumElevation: 0, obstacles: [],
    terrainPlaneBlocked: terrainPlaneCollisionBytesForElevationGrid(SIZE, SIZE, elevations, [], 'stone_1') };
}
const middle = (tileX: number, tileY: number): Vec2Fixed => ({ x: tileX * TILE + TILE / 2, y: tileY * TILE + TILE / 2 + FOOT });
/** A hill in the middle: columns and rows 10 to 29. */
const hill = (steps: number, ground = 0) => land((x, y) => x >= 10 && x < 30 && y >= 10 && y < 30 ? ground + steps : ground);
/** The way up, the tile on top and the tile at the foot, on all four sides. */
const SIDES: readonly (readonly [ClimbDirection, readonly [number, number], readonly [number, number], string])[] =
  [['up', [20, 29], [20, 30], 'down'], ['down', [20, 10], [20, 9], 'up'], ['right', [10, 20], [9, 20], 'left'], ['left', [29, 20], [30, 20], 'right']];

describe('hanging a rope', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8].flatMap(steps => SIDES.map(side => [steps, ...side] as const)))('goes over an edge of %i steps, for climbing %s', (steps, direction, top, foot, out) => {
    const map = hill(steps, 1), place = findRopePlace(middle(...top), out, map, 2)!;
    expect(place).toEqual({ tileX: top[0], tileY: top[1], direction, steps });
    expect(ropeFoot(place)).toEqual({ tileX: foot[0], tileY: foot[1] });
    // Thrown from below it is the same rope, as high as the arm goes and never higher than a rope is long.
    expect(findRopePlace(middle(...foot), direction, map, steps)).toEqual(place);
    expect(findRopePlace(middle(...foot), direction, map, steps - 1)).toBeNull();
  });
  it('reaches no further than eight steps', () => {
    expect(ROPE_STEPS_FROM_ABOVE).toBe(8);
    expect(findRopePlace(middle(20, 29), 'down', hill(9), 2)).toBeNull();
    expect(findRopePlace(middle(20, 30), 'up', hill(9), 20)).toBeNull();
  });
  it('needs an edge right ahead with dry ground below', () => {
    const map = hill(3), wet = land((x, y) => x >= 10 && x < 30 && y >= 10 && y < 30 ? 3 : 0, (_, y) => y >= 30);
    for (const facing of ['up', 'down', 'left', 'right', 'idle', 'upLeft', 'nonsense']) expect(findRopePlace(middle(20, 20), facing, map, 2)).toBeNull();
    expect(findRopePlace(middle(20, 28), 'down', map, 2)).toBeNull();
    expect(findRopePlace(middle(20, 29), 'down', wet, 2)).toBeNull();
    expect(findRopePlace(middle(20, 29), 'down', { ...map, fixedTerrainPlane: 0 }, 2)).toBeNull();
  });
  it('works for whoever stands at a slant, the wall above or below first', () => {
    const map = hill(4);
    expect(findRopePlace(middle(20, 29), 'downLeft', map, 2)).toMatchObject({ direction: 'up' });
    expect(findRopePlace(middle(29, 20), 'downRight', map, 2)).toMatchObject({ direction: 'left' });
    expect(findRopePlace(middle(29, 29), 'downRight', map, 2)).toMatchObject({ direction: 'up' });
  });
});

describe('a rope that hangs', () => {
  it('is found by whoever pushes against the wall at its foot, and lets them up', () => {
    const map = hill(8), place = findRopePlace(middle(20, 29), 'down', map, 2)!, from = middle(20, 30);
    expect(ropeAhead(from, 'up')).toEqual({ tileX: place.tileX, tileY: place.tileY, direction: place.direction });
    expect(ropeAhead(middle(21, 30), 'up')).not.toMatchObject({ tileX: place.tileX });
    const up = findClimbUpLanding(from, 'up', map, () => place.steps)!;
    expect([climbTile(up), terrainPlaneAtPosition(up, map)]).toEqual([[20, 29], 8]);
  });
  it('is in reach from both ends and one tile around them', () => {
    const place = findRopePlace(middle(29, 20), 'right', hill(5), 2)!;
    for (const [x, y] of [[29, 20], [30, 20], [28, 19], [31, 21]] as const) expect(reachesRope(middle(x, y), place)).toBe(true);
    for (const [x, y] of [[27, 20], [32, 20], [30, 22]] as const) expect(reachesRope(middle(x, y), place)).toBe(false);
  });
  it('is one for everybody and two for whoever has learned to climb', () => {
    expect([0, 1, 3].map(ropesAtOnce)).toEqual([1, 2, 2]);
  });
});
