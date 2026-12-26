import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseItemDefinition } from './content/definitions.js';
import { LURE_REMEMBERED_TICKS, LURE_SAME_SPOT_TILES, lureDraws, lureFlightTicks, lureLanding, lureTurn } from './lure.js';
import { TILE_SIZE_FIXED as TILE, type CollisionMap } from './state.js';

const SIZE = 40, at = (x: number, y: number) => ({ x: x * TILE, y: y * TILE });
const field = (blocked: readonly number[] = []): CollisionMap => { const grid = new Uint8Array(SIZE * SIZE); for (const tile of blocked) grid[tile] = 1; return { width: SIZE, height: SIZE, blocked: grid }; };
const pebble = bootstrapContentRegistry().items.get('item:pebble')!.lure!, from = { ...at(10.5, 10.5) };
const tilesFrom = (place: { x: number; y: number }) => [place.x / TILE, place.y / TILE];

describe('a pebble that is thrown', () => {
  it('is worth what the owner agreed: two to eight tiles, heard six tiles off, one a second', () => {
    expect(pebble).toEqual({ nearestTiles: 2, farthestTiles: 8, noiseTiles: 6, waitTicks: 20 });
  });
  it('lands where one aims, and never nearer or farther than the arm throws', () => {
    expect([15.5, 40.5, 11].map(x => tilesFrom(lureLanding(from, at(x, 10.5), pebble, field())!))).toEqual([[15.5, 10.5], [18.5, 10.5], [12.5, 10.5]]);
    expect(lureLanding(from, from, pebble, field())).toBeNull();
  });
  it('stops before a wall, and does not leave the hand when the wall is right there', () => {
    const wall = (column: number) => field(Array.from({ length: SIZE }, (_, y) => y * SIZE + column));
    const [x] = tilesFrom(lureLanding(from, at(17.5, 10.5), pebble, wall(14))!);
    expect(x).toBeGreaterThan(13); expect(x).toBeLessThan(14);
    expect(lureLanding(from, at(17.5, 10.5), pebble, wall(11))).toBeNull();
  });
  it('flies longer the farther it goes', () => { expect([2, 8].map(tiles => lureFlightTicks(from, { x: from.x + tiles * TILE, y: from.y }))).toEqual([7, 13]); });
});

describe('the second pebble at one spot', () => {
  const place = at(20, 20), near = { ...at(20 + LURE_SAME_SPOT_TILES, 20) }, far = at(21 + LURE_SAME_SPOT_TILES, 20);
  it('only turns heads, and the third shows where they come from', () => {
    expect(lureTurn(place, 900n, [])).toBe(1);
    expect(lureTurn(place, 900n, [{ ...near, landsTick: 500n }])).toBe(2);
    expect(lureTurn(place, 900n, [{ ...near, landsTick: 500n }, { ...place, landsTick: 700n }, { ...place, landsTick: 800n }])).toBe(3);
  });
  it('is a first one again somewhere else, or a minute later; what is still in the air does not count', () => {
    expect(lureTurn(place, 900n, [{ ...far, landsTick: 500n }])).toBe(1);
    expect(lureTurn(place, 500n + BigInt(LURE_REMEMBERED_TICKS), [{ ...near, landsTick: 500n }])).toBe(1);
    expect(lureTurn(place, 900n, [{ ...place, landsTick: 900n }, { ...place, landsTick: 905n }])).toBe(1);
  });
  it('sends a watcher there, then a step that way, then a step towards the one who threw', () => {
    const watcher = at(20, 10), noise = { ...place, fromX: 10 * TILE, fromY: 10 * TILE };
    expect([1, 2, 3].map(turn => tilesFrom(lureDraws(watcher, { ...noise, turn: turn as 1 })))).toEqual([[20, 20], [20, 11], [19, 10]]);
  });
});

it('reads a lure from the content and refuses one that makes no sense', () => {
  const item = { id: 'item:test', kind: 'item', schemaVersion: 1, displayName: 'Test', icon: { asset: 'icon_item_pebble' }, maxStack: 9, tags: ['item.resource'], economy: { buy: null, sell: 1 } };
  expect(parseItemDefinition({ ...item, lure: pebble })).toMatchObject({ lure: pebble });
  for (const wrong of [{ nearestTiles: 9 }, { noiseTiles: 0 }, { waitTicks: 0 }, { farthestTiles: 33 }]) expect(() => parseItemDefinition({ ...item, lure: { ...pebble, ...wrong } }), JSON.stringify(wrong)).toThrow();
});
