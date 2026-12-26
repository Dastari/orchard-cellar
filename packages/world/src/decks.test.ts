import { bootstrapContentRegistry, deckLayer, footTile, PLAYER_HITBOX_FOOT_OFFSET, projectileTraversalCollision, standsUp, TILE_SIZE_FIXED as T, type CollisionMap, type MapDeck } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { arrived, atHeight, deckParts, reachesHull, setDownUp } from './decks.js';
import { advance, route, site, walk, type Point } from './resident-route.js';
import { residentStride } from './residents.js';

const SIZE = 24;
/** Three steps above open ground, with a stair at both ends and a door on it. */
const WALL: MapDeck = { id: 'way', tileX: 8, tileY: 11, height: 3, rows: ['######', '......', '######'],
  ends: [{ tileX: 8, tileY: 12, side: 'w', way: 'stairs' }, { tileX: 13, tileY: 12, side: 'e', way: 'stairs' }, { tileX: 10, tileY: 12, side: 'n', way: 'door' }] };
function ground(decks: readonly MapDeck[] = [WALL]): CollisionMap {
  const layer = deckLayer(decks);
  return { width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE), elevations: new Int16Array(SIZE * SIZE), obstacles: [], ...(layer === undefined ? {} : { decks: layer }) };
}
const at = (x: number, y: number, deck = false) => ({ ...site(0, x, y), deck });
/** Where somebody walks who follows the way, tick by tick. */
function follow(map: CollisionMap, from: Point, goal: Point): { readonly end: Point; readonly tiles: readonly string[] } | null {
  const path = route(map, from, goal), tiles = new Set<string>(); let here = from;
  if (path.length === 0) return null;
  for (let tick = 0; path.length > 0 && tick < 2_000; tick += 1) {
    const next = walk(map, here, path[0]!);
    if (next === null) return null;
    here = next; tiles.add(`${footTile(here).join(',')}${here.deck === true ? '^' : ''}`);
    if (here.x === path[0]!.x && here.y === path[0]!.y) path.shift();
  }
  return { end: here, tiles: [...tiles] };
}

describe('the level of a row', () => {
  it('goes up over an end only, and is gone as soon as the foot leaves the deck', () => {
    const map = ground();
    expect(arrived(at(7, 12), at(8, 12), map).deck).toBe(true);
    expect(arrived(at(9, 13), at(9, 12), map).deck).toBe(false);
    expect(arrived(at(8, 12, true), at(7, 12), map)).toEqual({ ...site(0, 7, 12), spaceId: undefined, deck: false });
    // Down, round and back in below: nothing remembers the time up there.
    expect(arrived(arrived(at(8, 12, true), at(7, 12), map), at(9, 12), map).deck).toBe(false);
    expect(arrived(at(8, 12, true), at(9, 12), ground([])).deck).toBe(false);
  });

  it('is below for whoever is set down, but for the door that leads out onto it', () => {
    expect([setDownUp(at(10, 12), ground()), setDownUp(at(11, 12), ground()), setDownUp(at(10, 12), ground([])), setDownUp(at(10, 12), null)]).toEqual([true, false, false, false]);
  });

  it('parts one on it from one below it, and nobody else', () => {
    const map = ground();
    expect(deckParts(at(10, 12, true), at(11, 12), map)).toBe(true);
    expect(deckParts(at(10, 12, true), at(11, 12, true), map)).toBe(false);
    expect(deckParts(at(10, 12), at(11, 12), map)).toBe(false);
    expect(deckParts(at(10, 12, true), at(10, 14), map)).toBe(false);
    expect(deckParts(at(10, 12, true), at(11, 12), ground([]))).toBe(false);
  });

  it('is known in a fight by the height of the blow', () => {
    const map = ground();
    expect([standsUp(atHeight(at(10, 12), 3, map), atHeight(at(10, 12), 3, map).deck, map), atHeight(at(10, 12), 0, map).deck, atHeight(at(3, 3), 3, map).deck]).toEqual([true, false, false]);
  });
});

describe('a boat below a bridge', () => {
  /** A river from north to south over the columns 9 to 12, and a bridge over it at this height. */
  const river = (height: number): [CollisionMap, CollisionMap] => {
    const map = ground([{ ...WALL, height }]), water = new Uint8Array(SIZE * SIZE).fill(1);
    for (let y = 0; y < SIZE; y += 1) for (let x = 9; x < 13; x += 1) { map.blocked[y * SIZE + x] = 1; water[y * SIZE + x] = 0; }
    return [map, projectileTraversalCollision(map, { ...map, decks: undefined as never, blocked: water })];
  };
  it.each([0, 3])('is out of reach of the axe of whoever stands on it (height %i), and within reach from the bank', height => {
    const [map, line] = river(height);
    // Right below, and a tile beside it but still below.
    expect([reachesHull(at(10, 12, true), at(10, 12), map, line), reachesHull(at(9, 12, true), at(10, 12), map, line)]).toEqual([false, false]);
    expect([reachesHull(at(8, 16), at(9, 16), map, line), reachesHull(at(8, 14), at(9, 13), map, line)]).toEqual([true, true]);
  });
  it('is reached from another boat below the same bridge', () => {
    const [map, line] = river(3);
    expect([reachesHull({ ...at(11, 12), afloat: true }, at(10, 12), map, line), reachesHull(at(11, 12), at(10, 12), map, line)]).toEqual([true, false]);
  });
});

describe('residents and a deck', () => {
  it('cross on it from end to end, and pass below it', () => {
    const river = ground(); for (let y = 0; y < SIZE; y += 1) river.blocked[y * SIZE + 10] = 1;
    const over = follow(river, at(5, 12), at(16, 12))!, under = follow(ground(), at(10, 18), at(10, 5))!;
    expect(over.tiles.filter(tile => tile.endsWith('^')).length).toBeGreaterThanOrEqual(6); expect(over.end).toMatchObject({ x: at(16, 12).x, deck: false });
    expect(under.tiles).toContain('10,12'); expect(under.tiles.filter(tile => tile.endsWith('^'))).toEqual([]);
  });

  it('go up to somebody up there, and not to the same spot below', () => {
    const goal = at(11, 12, true), up = follow(ground(), at(5, 12), goal)!;
    expect(up.end).toEqual({ x: goal.x, y: goal.y, deck: true });
    expect(follow(ground(), at(5, 14), at(11, 12))!.end).toEqual({ x: goal.x, y: goal.y, deck: false });
  });

  it('do not climb a wall on the way from street to street, though over it is nearer', () => {
    // A wall across the whole land with a gate far to the side, and a stair right where one stands.
    const wall: MapDeck = { id: 'wall', tileX: 2, tileY: 11, height: 4, rows: ['.'.repeat(20)], ends: [{ tileX: 6, tileY: 11, side: 's', way: 'stairs' }, { tileX: 6, tileY: 11, side: 'n', way: 'stairs' }] };
    const map = ground([wall]); for (let x = 0; x < SIZE; x += 1) if (x !== 16) map.blocked[11 * SIZE + x] = 1;
    const way = follow(map, at(6, 13), at(6, 9))!; expect(way.end).toEqual({ x: at(6, 9).x, y: at(6, 9).y, deck: false }); expect(way.tiles).toContain('16,11'); expect(way.tiles.filter(tile => tile.endsWith('^'))).toEqual([]);
    // Where there is no other way they still go over it.
    map.blocked[11 * SIZE + 16] = 1; expect(follow(map, at(6, 13), at(6, 9))!.tiles).toContain('6,11^');
  });

  it('keep their stride on it and below it', () => {
    const stride = residentStride(bootstrapContentRegistry()), map = ground();
    const ticks = (from: Point, to: Point, on = map): number[] => { const far: number[] = []; for (let i = 0; i < 12; i += 1) { const next = walk(on, from, to, stride)!; far.push(Math.abs(next.x - from.x) + Math.abs(next.y - from.y)); from = next; } return far; };
    // The stride of today is no whole number of pixels, so every tick ends in a shorter step.
    expect(stride % 16).not.toBe(0);
    for (const far of [ticks(at(9, 12, true), at(13, 12, true)), ticks(at(9, 12), at(13, 12)), ticks(at(9, 12), at(13, 12), ground([]))]) expect(new Set(far)).toEqual(new Set([stride]));
  });

  it('walk as ever where there is no deck', () => {
    const step = advance(ground([]), { x: 5 * T, y: 5 * T + PLAYER_HITBOX_FOOT_OFFSET }, { x: 6 * T, y: 5 * T + PLAYER_HITBOX_FOOT_OFFSET });
    expect(Object.keys(step!)).toEqual(['x', 'y']);
  });
});
