import { describe, expect, it } from 'vitest';
import { resolveFishingLoot, rollLoot } from './index.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { besideTreasure, treasureChunks, treasureDistanceFits, treasureMayMove, treasureNumbers, treasureWords, TREASURE_LOOT, TREASURE_MAP } from './treasure-maps.js';

const registry = bootstrapContentRegistry(), numbers = treasureNumbers(registry), here = { tileX: 200, tileY: 200 };
const rolls = (...of: number[]) => { let at = 0; return () => of[at++ % of.length]!; };

describe('treasure maps', () => {
  it('have their numbers in the content', () => {
    const balances = new Map(registry.balances), row = balances.get('balance:treasure_reach_tiles')!;
    balances.set('balance:treasure_reach_tiles', { ...row, value: 5 } as typeof row);
    expect([treasureNumbers({ ...registry, balances }).reachTiles, registry.balances.has('balance:treasure_nearest_tiles'), registry.balances.has('balance:treasure_farthest_tiles'), registry.balances.has('balance:treasure_fresh_minutes')]).toEqual([5, true, true, true]);
  });
  it('lead a walk away, neither round the corner nor over the whole land, and never off it', () => {
    const chunks = treasureChunks(numbers, here, 832, rolls(0.3, 0.9, 0.1)); expect(chunks.length).toBeGreaterThan(100);
    expect(new Set(chunks.map(({ chunkX, chunkY }) => `${chunkX}/${chunkY}`)).size).toBe(chunks.length);
    for (const { chunkX, chunkY } of chunks) expect(treasureDistanceFits(numbers, here, { tileX: chunkX * 16 + 8, tileY: chunkY * 16 + 8 })).toBe(true);
    for (const { chunkX, chunkY } of treasureChunks(numbers, { tileX: 2, tileY: 830 }, 832, rolls(0.5))) { expect(Math.min(chunkX, chunkY)).toBeGreaterThanOrEqual(0); expect(Math.max(chunkX, chunkY)).toBeLessThan(52); }
    expect(treasureChunks(numbers, here, 832, rolls(0.8, 0.2))[0]).not.toEqual(chunks[0]);
  });
  it('are dug up beside the cross, and may be read afresh after a while', () => {
    expect([2, 3].map((far) => besideTreasure(numbers, here, { tileX: 200 + far, tileY: 198 }))).toEqual([true, false]);
    expect([59n, 60n].map((minutes) => treasureMayMove(numbers, 5n, 5n + minutes * 60_000_000n))).toEqual([false, true]);
  });
  it('say in words where to go', () => {
    expect(treasureWords('Oak Tree', here, { tileX: 260, tileY: 140 })).toBe('Under an oak tree, some 80 steps to the north-east');
    expect(treasureWords('Birch Tree', here, { tileX: 200, tileY: 243 })).toBe('Under a birch tree, some 40 steps to the south');
    expect(['west', 'east']).toEqual([-50, 50].map((x) => treasureWords('Oak', here, { tileX: 200 + x, tileY: 201 }).split(' ').at(-1)));
    expect(treasureWords('Oak', here, { tileX: 204, tileY: 200 })).toBe('Under an oak, very near');
  });
  it('are a rare catch, and never hang on a common one', () => {
    let found = 0; const casts = 20_000;
    for (let cast = 0; cast < casts; cast += 1) {
      const { quality, drops } = resolveFishingLoot(registry.loots, [cast, 'map'], 10, 3, [], undefined, undefined, { season: 'spring', night: false, rain: false });
      if (drops.some(({ itemKind }) => itemKind === TREASURE_MAP)) { found += 1; expect(quality).not.toBe('common'); }
    }
    // About one in an hour of fishing, at a hundred catches an hour.
    expect(found / casts).toBeGreaterThan(0.005); expect(found / casts).toBeLessThan(0.02);
  });
  it('lead to things of worth, always, but not to a fortune', () => {
    let sum = 0; const chests = 4_000, sell = (kind: string) => registry.items.get(`item:${kind}`)!.economy.sell ?? 0;
    for (let chest = 0; chest < chests; chest += 1) { const worth = rollLoot(registry.loots, { lootId: TREASURE_LOOT, seedParts: [chest] }).drops.reduce((total, { itemKind, quantity }) => total + sell(itemKind) * quantity, 0); expect(worth).toBeGreaterThanOrEqual(200); sum += worth; }
    expect(sum / chests).toBeGreaterThan(450); expect(sum / chests).toBeLessThan(900);
  });
});
