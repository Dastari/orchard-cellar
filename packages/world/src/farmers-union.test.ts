vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { DUES_DAY_MICROS as DAY, farmersUnion } from '@orchard/sim/farmers-union';
import { buyerOf, countDelivery, duesBill, duesPaidByLetter, memberContent, payDues } from './farmers-union.js';
import { leavePlayerGuild, ownGuildRows, setGuildClockOffset } from './guilds.js';
import { QuestWorld } from './quest-runs.fixture.js';

const registry = bootstrapContentRegistry(), rules = farmersUnion(registry)!, TAVI = BigInt(registry.npcs.get('npc:willow_storekeeper')!.runtimeId), SMITH = BigInt(registry.npcs.get('npc:willow_smith')!.runtimeId);
const PERIOD = BigInt(rules.duesDays) * DAY, DUES = BigInt(rules.duesByRank[0]!);
function farmer(bronze: bigint) {
  const w = new QuestWorld(registry), wallet = w.db['player_wallet']!.identity;
  wallet.update({ ...wallet.find(w.me)!, balanceBronze: bronze });
  return { w, held: () => w.bronze, row: () => ownGuildRows(w.ctx)[0], pay: (periods: number, npc = TAVI) => w.attempt(() => { payDues(w.ctx, registry, npc, periods); }) };
}

describe('dues of the farmers’ union in the world', () => {
  it('make a member with the first payment, and take exactly that much', () => {
    const { w, held, row, pay } = farmer(5_000n);
    expect(buyerOf(w.ctx, registry)).toEqual({ rank: 0, shelves: [] });
    expect(pay(1)).toBeNull();
    expect(row()).toMatchObject({ guildId: rules.guild, state: 'member', rank: 1, paidUntilMicros: w.nowMicros + PERIOD });
    expect(held()).toBe(5_000n - DUES);
    expect(buyerOf(w.ctx, registry)).toEqual({ rank: 1, shelves: [rules.guild] });
    expect(pay(2)).toBeNull();
    expect(row()!.paidUntilMicros).toBe(w.nowMicros + PERIOD * 3n); expect(held()).toBe(5_000n - DUES * 3n);
  });

  it('are refused elsewhere, too far ahead and with too little in the purse, and nothing is taken', () => {
    const { held, pay } = farmer(DUES);
    expect(pay(1, SMITH)).toBe('guild_dues_elsewhere'); expect(pay(rules.mostPeriods + 1)).toBe('guild_dues_too_far'); expect(pay(0)).toBe('guild_dues_invalid');
    expect(pay(2)).toBe('insufficient_funds'); expect(held()).toBe(DUES);
  });

  it('may be forgotten: the membership rests, keeps its rank, and goes on without a debt', () => {
    const { w, held, row, pay } = farmer(5_000n);
    pay(1); countDelivery(w.ctx, registry, TAVI, [{ itemKind: 'potato', quantity: rules.dutyGoods * 2 }]);
    const standing = row()!.standing; expect(standing).toBe(rules.dutyStanding * 2);
    setGuildClockOffset(w.ctx, PERIOD + DAY); expect(buyerOf(w.ctx, registry).rank).toBe(1);
    setGuildClockOffset(w.ctx, PERIOD + BigInt(rules.graceDays) * DAY); expect(buyerOf(w.ctx, registry)).toEqual({ rank: 0, shelves: [] });
    expect(row()).toMatchObject({ state: 'member', rank: 1, standing });
    expect(pay(1)).toBeNull(); expect(held()).toBe(5_000n - DUES * 2n); expect(buyerOf(w.ctx, registry).rank).toBe(1);
  });

  it('are kept for somebody who leaves and comes back', () => {
    const { w, held, row, pay } = farmer(5_000n);
    pay(1); const until = row()!.paidUntilMicros;
    leavePlayerGuild(w.ctx, w.identity, rules.guild, true); expect(buyerOf(w.ctx, registry).rank).toBe(0);
    setGuildClockOffset(w.ctx, DAY); expect(pay(0)).toBeNull();
    expect(row()).toMatchObject({ state: 'member', paidUntilMicros: until }); expect(held()).toBe(5_000n - DUES);
  });

  it('can be asked for by a letter, once for each time they run out', () => {
    const { w, held, row, pay } = farmer(5_000n), bill = () => duesBill(w.ctx, registry, w.identity);
    expect(bill()).toBeNull(); pay(1); expect(bill()).toBeNull();
    setGuildClockOffset(w.ctx, PERIOD - DAY); const asked = bill()!; expect(asked.bronze).toBe(DUES);
    // Still the same letter when the dues are late.
    setGuildClockOffset(w.ctx, PERIOD + DAY); expect(bill()).toEqual(asked);
    const until = row()!.paidUntilMicros; duesPaidByLetter(w.ctx, registry, w.identity);
    expect(row()!.paidUntilMicros).toBe(until + PERIOD); expect(held()).toBe(5_000n - DUES); expect(bill()).toBeNull();
    setGuildClockOffset(w.ctx, PERIOD * 2n - DAY); expect(bill()!.key).not.toBe(asked.key);
    // Nobody is asked for anything while the membership rests.
    setGuildClockOffset(w.ctx, PERIOD * 9n); expect(bill()).toBeNull();
  });

  it('count deliveries to the union for at most ten a day', () => {
    const { w, row, pay } = farmer(5_000n);
    pay(1); countDelivery(w.ctx, registry, SMITH, [{ itemKind: 'potato', quantity: 500 }]); expect(row()!.standing).toBe(0);
    countDelivery(w.ctx, registry, TAVI, [{ itemKind: 'potato', quantity: 5_000 }]); expect(row()!.standing).toBe(rules.dutyStanding * 10);
  });
});

it('one price rule for the purchase, the sale and the shelf of the world', () => {
  const content = { economyFor: () => ({ buyPriceBronze: 100, sellPriceBronze: 25 }) } as never;
  expect([5, 0].map((rank) => memberContent(registry, content, TAVI, rank).economyFor('potato_seeds')?.buyPriceBronze)).toEqual([90, 100]);
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), buy = source.slice(source.indexOf('function purchaseMerchantCart('), source.indexOf('/** Sales remove')), sell = source.slice(source.indexOf('function sellMerchantCartTransaction('), source.indexOf("const innTown = 'willowharbour';"));
  expect(buy).toContain('runtimeMerchantOffers(registry, merchant.shopId, buyer.shelves)');
  expect(sell).toContain('memberSale(registry, starredSale(registry, planned.sold ?? [], plainPrice), active.npcId, rank)');
  expect(sell).toContain('if (rank > 0) countDelivery(ctx, registry, active.npcId, lines);');
});
