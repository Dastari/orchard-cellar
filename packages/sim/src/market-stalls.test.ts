import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseBalanceDefinition } from './content/definitions.js';
import { goodRefusal, isLet, leaseDays, marketStalls, planLease, planPurchase, stallAt } from './market-stalls.js';

const registry = bootstrapContentRegistry(), rules = marketStalls(registry)!, DAY = 86_400_000_000n, NOW = 1_000n * DAY;
const ask = (more: Partial<Parameters<typeof planLease>[0]> = {}) => planLease({ rules, member: true, days: 1, nowMicros: NOW, balanceBronze: 100_000n, lease: undefined, own: false, elsewhere: false, ...more });
const until = (days: number) => ({ id: 'orchard', untilMicros: NOW + BigInt(days) * DAY });

describe('a stall at the market', () => {
  it('is served from the tiles around it, and never two at once', () => {
    const [first] = rules.stalls;
    expect(stallAt(rules, { tileX: first!.tileX, tileY: first!.tileY + rules.reachTiles })?.id).toBe(first!.id);
    expect(stallAt(rules, { tileX: first!.tileX, tileY: first!.tileY + rules.reachTiles + 1 })).toBeNull();
    for (const stall of rules.stalls) expect(stallAt(rules, stall)?.id).toBe(stall.id);
    const row = registry.balances.get('balance:market_stalls')!, close = { ...rules, stalls: [rules.stalls[0], { ...rules.stalls[1]!, tileX: first!.tileX + 1, tileY: first!.tileY }] };
    expect(() => parseBalanceDefinition({ ...row, fields: close })).toThrow(/out of reach/u);
  });
  it('is let by the real day to members with the money for it', () => {
    expect(ask({ days: 3 })).toEqual({ ok: true, bronze: BigInt(rules.rentBronze * 3), untilMicros: NOW + 3n * DAY });
    expect(ask({ member: false })).toEqual({ ok: false, code: 'market_members_only' });
    expect(ask({ balanceBronze: BigInt(rules.rentBronze) - 1n })).toEqual({ ok: false, code: 'insufficient_funds' });
    for (const days of [0, -1, 1.5]) expect(ask({ days })).toEqual({ ok: false, code: 'market_days_invalid' });
  });
  it('belongs to one person until the rent ends, and each person has one', () => {
    expect(ask({ lease: until(1) })).toEqual({ ok: false, code: 'market_stall_taken' });
    expect(ask({ lease: { id: 'orchard', untilMicros: NOW } })).toMatchObject({ ok: true, untilMicros: NOW + DAY });
    expect(ask({ elsewhere: true })).toEqual({ ok: false, code: 'market_one_stall' });
    expect([isLet(until(1), NOW), isLet(until(0), NOW), isLet(undefined, NOW)]).toEqual([true, false, false]);
  });
  it('can be kept longer, and the days already paid count', () => {
    expect(ask({ lease: until(2), own: true, days: 5 })).toMatchObject({ ok: true, untilMicros: NOW + 7n * DAY, bronze: BigInt(rules.rentBronze * 5) });
    expect(ask({ lease: until(2), own: true, days: rules.mostDays })).toEqual({ ok: false, code: 'market_days_too_many' });
    expect(leaseDays(rules, undefined, NOW)).toEqual([1, 7, 14]); expect(leaseDays(rules, until(5), NOW)).toEqual([1, 7]); expect(leaseDays(rules, until(14), NOW)).toEqual([]);
  });
});
describe('goods on a stall', () => {
  const tomatoes = { itemKind: 'tomato', quantity: 12, priceBronze: 30n };
  it('are what may go from hand to hand, at a price in reason, as many as fit', () => {
    expect(goodRefusal(registry, rules, tomatoes, 0)).toBeNull();
    expect(goodRefusal(registry, rules, tomatoes, rules.mostGoods)).toBe('market_stall_full');
    for (const priceBronze of [0n, BigInt(rules.mostPriceBronze) + 1n]) expect(goodRefusal(registry, rules, { ...tomatoes, priceBronze }, 0)).toBe('market_price_invalid');
    expect(goodRefusal(registry, rules, { ...tomatoes, itemKind: 'homestead_deed' }, 0)).toBe('item_not_tradeable');
  });
  it('are bought by the piece at the price that was seen', () => {
    expect(planPurchase(tomatoes, { quantity: 5, priceBronze: 30n }, 150n)).toEqual({ ok: true, bronze: 150n, left: 7 });
    expect(planPurchase(tomatoes, { quantity: 5, priceBronze: 30n }, 149n)).toEqual({ ok: false, code: 'insufficient_funds' });
    expect(planPurchase(tomatoes, { quantity: 5, priceBronze: 29n }, 150n)).toEqual({ ok: false, code: 'market_price_changed' });
    for (const quantity of [0, 13, 0.5]) expect(planPurchase(tomatoes, { quantity, priceBronze: 30n }, 9_999n)).toEqual({ ok: false, code: 'market_goods_gone' });
  });
});
