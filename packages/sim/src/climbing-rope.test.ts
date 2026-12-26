import { describe, expect, it } from 'vitest';
import { climbTile, findClimbUpLanding, type ClimbDirection } from './climb.js';
import { findRopePlace, reachesRope, ropeAhead, ropeFoot, ropesAtOnce, ROPE_STEPS_FROM_ABOVE } from './climbing-rope.js';
import { PLAYER_HITBOX_FOOT_OFFSET as FOOT, terrainPlaneAtPosition } from './movement.js';
import { TILE_SIZE_FIXED as TILE, type CollisionMap, type Direction, type Vec2Fixed } from './state.js';
import { terrainPlaneCollisionBytesForElevationGrid } from './terrain-plane-collision.js';
import { deckLayer, standsUp } from './deck.js';
import { deckRope, deckRopeRefusal } from './climbing-rope.js';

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

describe('a rope over the edge of a deck', () => {
  /** A deck of six by three tiles, reached from the west, with a parapet along the eastern half of its south side. */
  const decked = (height = 3, wet: (x: number, y: number) => boolean = () => false): CollisionMap => ({ ...land(() => 0, wet), decks: deckLayer([{ id: 'wall', tileX: 10, tileY: 10, height, rows: ['......', '......', '...###'], ends: [{ tileX: 10, tileY: 11, side: 'w', way: 'ladder' }] }])! });
  const up = (x: number, y: number) => ({ ...middle(x, y), deck: true });
  it('hangs at every free edge, and leads to the tile before it and back', () => {
    const map = decked();
    type Tile = readonly [number, number];
    const edges: readonly (readonly [Tile, Direction, Direction, Tile])[] = [[[11, 12], 'down', 'up', [11, 13]], [[12, 10], 'up', 'down', [12, 9]], [[15, 11], 'right', 'left', [16, 11]]];
    for (const [from, out, back, foot] of edges) {
      const place = { tileX: from[0], tileY: from[1], direction: back, steps: 3 };
      expect(findRopePlace(up(...from), out, map, 0)).toEqual(place);
      const down = deckRope(up(...from), out, map); if (down === null || typeof down === 'string') throw new Error('no rope');
      expect([climbTile(down.to), standsUp(down.to, down.to.deck, map)]).toEqual([[...foot], false]);
      const again = deckRope(middle(...foot), back, map); if (again === null || typeof again === 'string') throw new Error('no rope');
      expect([again.place, climbTile(again.to), again.to.deck]).toEqual([place, [...from], true]);
      // Thrown from below by whoever has the arm for it.
      expect(findRopePlace(middle(...foot), back, map, 3)).toEqual(place); expect(findRopePlace(middle(...foot), back, map, 2)).toBeNull();
    }
  });
  it('hangs from a parapet of one tile, and leads over it both ways', () => {
    const map = decked(), place = { tileX: 13, tileY: 12, direction: 'up', steps: 3 };
    expect([findRopePlace(up(13, 11), 'down', map, 0), findRopePlace(middle(13, 13), 'up', map, 3), findRopePlace(middle(13, 13), 'up', map, 2)]).toEqual([place, place, null]);
    const down = deckRope(up(13, 11), 'down', map), again = deckRope(middle(13, 13), 'up', map); if (down === null || typeof down === 'string' || again === null || typeof again === 'string') throw new Error('no rope');
    expect([climbTile(down.to), standsUp(down.to, down.to.deck, map), climbTile(again.to), again.to.deck]).toEqual([[13, 13], false, [13, 11], true]);
    expect(deckRopeRefusal(up(13, 11), 'down', decked(3, (_, y) => y >= 13))).toBe('ground');
    // A wall two tiles deep is no parapet.
    const deep = { ...land(() => 0), decks: deckLayer([{ id: 'wall', tileX: 10, tileY: 10, height: 3, rows: ['......', '######', '######'], ends: [] }])! };
    expect([deckRope(up(13, 10), 'down', deep), deckRope(middle(13, 13), 'up', deep)]).toEqual([null, null]);
  });
  it('does not hang at an end, in the middle or below the deck', () => {
    const map = decked();
    expect([deckRope(up(10, 11), 'left', map), deckRope(up(11, 11), 'down', map), deckRope(middle(11, 11), 'down', map), deckRope(middle(12, 12), 'right', map)]).toEqual([null, null, null, null]);
  });
  it('says why not: nobody goes into water or a wall, or further than a rope is long', () => {
    const wet = decked(3, (_, y) => y >= 13);
    expect([findRopePlace(up(11, 12), 'down', wet, 9), deckRopeRefusal(up(11, 12), 'down', wet), deckRopeRefusal(up(12, 10), 'up', wet)]).toEqual([null, 'ground', null]);
    expect([deckRopeRefusal(up(11, 12), 'down', decked(9)), deckRopeRefusal(up(11, 12), 'down', decked(8))]).toEqual(['high', null]);
    const walled = { ...decked(), obstacles: [{ left: 10 * TILE, right: 13 * TILE, top: 13 * TILE, bottom: 15 * TILE }] };
    expect(deckRopeRefusal(up(11, 12), 'down', walled)).toBe('ground');
  });
  it('lets nobody down without a rope, and changes nothing on a map without decks', () => {
    expect([findClimbUpLanding(middle(11, 13), 'up', decked(), () => 8), deckRope(middle(20, 29), 'down', hill(3))]).toEqual([null, null]);
  });
});
