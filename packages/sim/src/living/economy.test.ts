import { expect, it } from 'vitest';
import { marketPrice, replenishOrders, type Demand } from './economy.js';

it('allocates one budget across competing lines, renewing only changed or expired quotes', () => {
  const demand: Demand[] = ['carrot_seeds', 'potato_seeds'].map((item) => ({
    item: item as Demand['item'],
    business: 'farm',
    quantity: 2,
    unitBronze: 5,
  }));
  const cash = new Map([['farm', 15]]);
  const first = replenishOrders('a', 0, 20, 1, [], demand, cash);
  expect(first.map((o) => o.budgetBronze)).toEqual([10, 5]);
  expect(replenishOrders('a', 19, 20, 2, first, demand, cash)).toEqual(first);
  for (const [town, tick] of [
    ['b', 1],
    ['a', 20],
  ] as const) {
    const next = replenishOrders(town, tick, 20, 3, first, demand, cash);
    expect(next[0]!.id).not.toBe(first[0]!.id);
  }
  cash.set('farm', 0);
  expect(replenishOrders('a', 1, 20, 2, first, demand, cash)).toEqual([]);
});

it('clamps scarcity premiums and rejects out-of-range stock', () => {
  expect([0, 4, 8].map((n) => marketPrice(20, n, 8))).toEqual([25, 20, 15]);
  expect(() => marketPrice(20, 9, 8)).toThrow();
});
