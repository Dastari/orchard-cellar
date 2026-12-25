import { bootstrapContentRegistry } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { TreasureNews, treasureOnlyLooks, type TreasureSpotRow } from './treasure-map.js';

const registry = bootstrapContentRegistry(), here = { spaceId: 0, tileX: 100, tileY: 100 }, MINUTE = 60_000_000n;
const spot: TreasureSpotRow = { spaceId: 0, tileX: 100, tileY: 40, beside: 'tree_oak', readMicros: 5n };
describe('a treasure map in the hand', () => {
  it('only says again where the cross is, until there is something to dig or a new cross to get', () => {
    expect(treasureOnlyLooks(registry, spot, here, 6n)).toBe(true); expect(treasureOnlyLooks(registry, undefined, here, 6n)).toBe(false);
    expect(treasureOnlyLooks(registry, spot, { ...here, tileY: 41 }, 6n)).toBe(false); expect(treasureOnlyLooks(registry, spot, { ...here, spaceId: 3 }, 6n)).toBe(false);
    expect(treasureOnlyLooks(registry, spot, here, 6n + 60n * MINUTE)).toBe(false);
  });
  it('tells of a new cross and of the treasure, each once, and nothing on coming in', () => {
    const news = new TreasureNews(), read = (row: TreasureSpotRow | undefined, session = 'a') => news.read(session, registry, row, here);
    expect(read(undefined)).toBeNull(); expect(read(spot)).toBe('Under an oak tree, some 60 steps to the north'); expect(read({ ...spot })).toBeNull();
    expect(read({ ...spot, tileX: 160, tileY: 100, readMicros: 9n })).toBe('Under an oak tree, some 60 steps to the east');
    expect(read(undefined)).toBe('You dig up a buried treasure!'); expect(read(undefined)).toBeNull(); expect(read(spot, 'b')).toBeNull();
  });
});
