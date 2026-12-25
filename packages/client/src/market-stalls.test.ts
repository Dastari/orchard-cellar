import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { DUES_DAY_MICROS as DAY, farmersUnion } from '@orchard/sim/farmers-union';
import { marketStalls } from '@orchard/sim/market-stalls';
import { describe, expect, it, vi } from 'vitest';
import { marketInteractions, marketModel, MarketNews, marketSlates, type MarketFacts, type MarketGoodRow, type MarketStallRow } from './market-stalls.js';

const registry = bootstrapContentRegistry(), rules = marketStalls(registry)!, NOW = 1_000n * DAY, [FIRST, SECOND] = rules.stalls;
const who = (hex: string) => ({ toHexString: () => hex }), space = registry.spaces.get(rules.space)!.spaceId;
const at = ({ tileX, tileY }: { tileX: number; tileY: number }) => ({ x: (tileX + 0.5) * TILE_SIZE_FIXED, y: (tileY + 1.5) * TILE_SIZE_FIXED });
const lease = (id: string, hex: string, days: number, takenBronze = 0n): MarketStallRow => ({ id, owner: who(hex), ownerName: hex === 'ann' ? 'Ann' : 'Ben', untilMicros: NOW + BigInt(days) * DAY, takenBronze });
const good = (id: bigint, hex: string, itemKind = 'tomato', label?: string): MarketGoodRow => ({ id, owner: who(hex), itemKind, quantity: 5, durability: 0, label, priceBronze: 40n });
const member = { guildId: farmersUnion(registry)!.guild, state: 'member' as const, rank: 1, paidUntilMicros: NOW + 10n * DAY };
const facts = (more: Partial<MarketFacts> = {}): MarketFacts => ({ registry, spaceId: space, player: at(FIRST!), me: 'ann', nowMicros: NOW, stalls: [], goods: [], guilds: [member], purseBronze: 5_000n, cells: [], ...more });

describe('a market stall in the game', () => {
  it('is looked at from beside it, on the island only, and says whose it is', () => {
    const open = vi.fn(), prompts = (more: Partial<MarketFacts>) => marketInteractions(facts(more), open).map(({ prompt }) => prompt);
    expect(prompts({ spaceId: space + 1 })).toEqual([]); expect(prompts({ player: at({ tileX: FIRST!.tileX, tileY: FIRST!.tileY + 5 }) })).toEqual([]);
    expect(prompts({})).toEqual(['[E] Look at the free stall']); expect(prompts({ stalls: [lease(FIRST!.id, 'ben', 1)] })).toEqual(['[E] Look at Ben’s stall']);
    expect(prompts({ stalls: [lease(FIRST!.id, 'ann', 1)] })).toEqual(['[E] Your stall']); expect(prompts({ stalls: [lease(FIRST!.id, 'ben', 0)] })).toEqual(['[E] Look at the free stall']);
    marketInteractions(facts(), open)[0]!.activate(); expect(open).toHaveBeenCalledWith(FIRST!.id);
  });
  it('offers the rent to paid-up members, and tells everybody else how to get one', () => {
    expect(marketModel(facts())!.rent.map(({ days, bronze }) => [days, bronze])).toEqual([[1, 200n], [7, 1_400n], [14, 2_800n]]);
    const stranger = marketModel(facts({ guilds: [] }))!; expect(stranger.rent).toEqual([]); expect(stranger.lines.join()).toContain(registry.guilds.get(rules.guild)!.displayName);
    expect(marketModel(facts({ guilds: [{ ...member, paidUntilMicros: NOW - 30n * DAY }] }))!.rent).toEqual([]);
    expect(marketModel(facts({ stalls: [lease(SECOND!.id, 'ann', 3)] }))!.rent).toEqual([]);
  });
  it('shows the goods of whoever rents it, and nothing of an old lease', () => {
    const goods = [good(2n, 'ben', 'cheese'), good(1n, 'ben', 'tomato', '3'), good(3n, 'cid')], shown = marketModel(facts({ stalls: [lease(FIRST!.id, 'ben', 2)], goods }))!;
    expect(shown).toMatchObject({ own: false, bag: null, rent: [], title: 'Ben’s stall' }); expect(shown.goods.map(({ id, label }) => [id, label])).toEqual([['1', '3'], ['2', undefined]]);
    expect(marketModel(facts({ stalls: [lease(FIRST!.id, 'ben', 0)], goods }))!.goods).toEqual([]);
  });
  it('lets its seller lay out what may be sold, beginning with the price of a shop with its stars', () => {
    const cells = [{ container: 'backpack', index: 2, itemKind: 'tomato', quantity: 9, durability: 0 }, { container: 'hotbar', index: 1, itemKind: 'tomato', quantity: 4, durability: 0, label: '5' }, { container: 'hotbar', index: 0, itemKind: 'homestead_deed', quantity: 1, durability: 0 }, { container: 'hearth_stash', index: 0, itemKind: 'egg', quantity: 3, durability: 0 }];
    const own = marketModel(facts({ stalls: [lease(FIRST!.id, 'ann', 2, 1_240n)], goods: [good(1n, 'ann')], cells }))!, sell = registry.items.get('item:tomato')!.economy.sell;
    expect(own.bag!.map(({ id }) => id)).toEqual(['hotbar:1', 'backpack:2']); expect(own.bag![1]!.priceBronze).toBe(BigInt(sell)); expect(own.bag![0]!.priceBronze).toBeGreaterThan(BigInt(sell));
    expect(own.lines[0]).toContain('12 silver 40 bronze'); expect(own.waiting).toEqual([]); expect(own.full).toBe(false);
    expect(marketModel(facts({ stalls: [lease(FIRST!.id, 'ann', 2)], goods: Array.from({ length: rules.mostGoods }, (_, index) => good(BigInt(index), 'ann')) }))!.full).toBe(true);
  });
  it('gives goods back that outlived the rent, unless they lie on another stall', () => {
    expect(marketModel(facts({ goods: [good(1n, 'ann'), good(2n, 'ben')] }))!.waiting.map(({ id }) => id)).toEqual(['1']);
    expect(marketModel(facts({ goods: [good(1n, 'ann')], stalls: [lease(FIRST!.id, 'ben', 1)] }))!.waiting).toHaveLength(1);
    expect(marketModel(facts({ goods: [good(1n, 'ann')], stalls: [lease(SECOND!.id, 'ann', 1)] }))!.waiting).toEqual([]);
  });
  it('shows from afar which stalls are free and where there is something to buy', () => {
    const shown = (more: Partial<MarketFacts>) => marketSlates(facts(more)).map(({ stall, open }) => `${stall.id}${open ? ' open' : ''}`), all = rules.stalls.map(({ id }) => id);
    expect(shown({})).toEqual(all); expect(shown({ spaceId: space + 1 })).toEqual([]);
    const stalls = [lease(FIRST!.id, 'ben', 1), lease(SECOND!.id, 'ann', 1)]; expect(shown({ stalls, goods: [good(1n, 'ben')] })).toEqual([`${FIRST!.id} open`, ...all.slice(2)]);
  });
  it('tells a seller of each sale once, and nothing of what was sold before they came', () => {
    const news = new MarketNews(), row = (bronze: bigint) => [lease(FIRST!.id, 'ann', 1, bronze), lease(SECOND!.id, 'ben', 1, 999n)];
    expect(news.read('ann', row(500n))).toBeNull(); expect(news.read('ann', row(500n))).toBeNull(); expect(news.read('ann', row(620n))).toBe('Sold at your stall: 1 silver 20 bronze'); expect(news.read('ann', row(620n))).toBeNull();
    expect(news.read('ben', row(700n))).toBeNull();
  });
});
