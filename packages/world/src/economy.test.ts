import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, AUTHORITY_TICKS_PER_DAY as day } from '@orchard/sim';
import { canBuyProvision, household as householdAccount, transfer } from './economy.js';
import {
  advanceEconomy,
  openInn,
  purchaseHouseholdMeal,
  runInn,
  shortageEvents,
  type EconomyAttendance,
  type InnState,
} from './inn-orders.js';

const registry = bootstrapContentRegistry();
const town = 'willowharbour';
const household = 'millers';
const farm = { household, learned: true };
const sample = (s: InnState, tick: number, attendance: EconomyAttendance = {}) =>
  advanceEconomy(registry, s, { town, tick, revision: s.revision, ...attendance });
const restart = (s: InnState): InnState => JSON.parse(JSON.stringify(s));
function total(s: InnState) {
  return [
    ...s.fish.accounts,
    ...s.farm.ledger.accounts,
    ...s.economy!.merchant.accounts,
    ...s.economy!.households,
  ].reduce((n, a) => n + a.bronze, 0);
}

it('runs unattended by players through crop growth, preserving, cooking, haul, payment and consumption across restart', () => {
  const start = openInn(registry);
  const planted = sample(start, 0, { farm, carrier: { household, site: 'landing' } });
  expect(planted.farm.plots).toHaveLength(2);
  expect(sample(planted, 0, { farm })).toBe(planted);
  expect(planted.economy!.households[0]!.earned).toBe(12);
  const arrive = sample(restart(planted), 100, { carrier: { household, site: 'kitchen' } });
  expect(arrive.economy!.households[0]!.earned).toBe(42);
  const hot = sample(arrive, 2500, { kitchen: household });
  expect(hot.cooked).toBe(3);
  expect(sample(hot, 2501, { kitchen: household }).economy!.households[0]!.earned).toBe(54);
  const meal = {
    town,
    household,
    item: 'cooked_fish',
    tick: 2500,
    maxBronze: 25,
    revision: hot.revision,
  } as const;
  expect(() => purchaseHouseholdMeal(registry, hot, { ...meal, maxBronze: 1 })).toThrow();
  const paid = purchaseHouseholdMeal(registry, hot, meal);
  expect(paid.receipt.restoreCenti).toBe(2400);
  expect(() => purchaseHouseholdMeal(registry, paid.state, meal)).toThrow('changed');
  expect(hot.cooked).toBe(3);
  const finish = (input: InnState) => {
    let s = input;
    for (let i = 1; i <= 5; i++) {
      s = sample(s, i * day, { farm });
      expect(total(s)).toBe(550);
    }
    expect(s.farm.ledger.jobs[0]?.phase).toBe('offered');
    s = sample(s, 5 * day + 1, { carrier: { household, site: 'farm' } });
    s = sample(s, 5 * day + 100, { carrier: { household, site: 'kitchen' } });
    return purchaseHouseholdMeal(registry, s, {
      ...meal,
      item: 'pantry_lunch',
      tick: 5 * day + 101,
      maxBronze: 35,
      revision: s.revision,
    });
  };
  const result = finish(restart(paid.state));
  expect(result).toEqual(finish(paid.state));
  expect(result.receipt.restoreCenti).toBe(3600);
  expect(result.state.economy!.households[0]!.meals).toBe(2);
  expect(total(result.state)).toBe(550);
  expect(start.economy).toBeUndefined();
});

it('exhausts finite fish, buys player goods atomically and rejects rival, expired and cross-town commands', () => {
  const start = openInn(registry);
  start.fish.bins[0]!.units = 0;
  const stocked = sample(start, 0);
  expect(stocked.economy!.merchant.bins[0]!.units).toBe(0);
  expect(stocked.fish.bins[0]!.units).toBe(6);
  const loading = sample(stocked, 1, { carrier: { household, site: 'landing' } });
  expect(shortageEvents(loading).some((o) => o.business === 'inn')).toBe(false);
  const s = sample(loading, 2, { carrier: { household, site: 'kitchen' } });
  const [o] = shortageEvents(s);
  expect(o).toMatchObject({ town, item: 'raw_fish', business: 'inn', quantity: 3, budgetBronze: 48 });
  expect(sample(s, 3)).toBe(s);
  const debit = vi.fn();
  const ctx = { actor: 'alice', tick: 3, at: () => true, learned: false, debit };
  const action = 'supply/' + o!.id;
  expect(() => runInn(registry, s, s.revision, action, { ...ctx, tick: o!.deadline })).toThrow();
  expect(() => runInn(registry, s, s.revision, action, { ...ctx, at: () => false })).toThrow();
  expect(() => advanceEconomy(registry, s, { town: 'other', revision: s.revision, tick: 4 })).toThrow();
  const sale = runInn(registry, restart(s), s.revision, action, ctx);
  expect(sale.pay).toBe(48);
  expect(total(sale.state) + sale.pay).toBe(550);
  expect(sale.state.fish.bins[0]!.units).toBe(6);
  expect(() => runInn(registry, sale.state, s.revision, action, ctx)).toThrow();
  expect(() => runInn(registry, sale.state, sale.state.revision, action, ctx)).toThrow();
  expect(debit).toHaveBeenCalledExactlyOnceWith('raw_fish', 3);
});

it('leaves assigned player work and its reserved wage intact and pays nothing for missed work', () => {
  const input = openInn(registry);
  input.fish.accounts[0]!.bronze = 30;
  const s = runInn(registry, input, 0, 'accept', {
    actor: 'alice',
    tick: 0,
    at: () => true,
    learned: false,
    debit: vi.fn(),
  }).state;
  const next = sample(s, 1, { carrier: { household, site: 'landing' } });
  expect(next.fish.jobs[0]?.worker).toBe('porter/alice');
  expect(next.economy!.households).toEqual([]);
  expect(next.fish.accounts[0]!.bronze).toBe(30);
  expect(total(next)).toBe(80);
});

it('restocks the merchant from paid player lots and resells only received goods', () => {
  const start = openInn(registry);
  start.fish.bins[0]!.units = 0;
  const empty = sample(start, 0);
  const order = shortageEvents(empty).find((o) => o.business === 'merchant' && o.item === 'raw_fish')!;
  const ctx = { actor: 'fisher', tick: 1, at: () => true, learned: false, debit: vi.fn() };
  const action = 'supply/' + order.id;
  expect(() =>
    runInn(registry, empty, empty.revision, action, {
      ...ctx,
      debit: () => {
        throw Error('short inventory');
      },
    }),
  ).toThrow('short inventory');
  expect(empty.economy!.merchant.bins[0]!.units).toBe(0);
  const sold = runInn(registry, empty, empty.revision, action, ctx);
  expect(ctx.debit).toHaveBeenCalledExactlyOnceWith('raw_fish', 6);
  const loaded = sample(sold.state, 2, { carrier: { household, site: 'landing' } });
  const arrived = sample(loaded, 3, { carrier: { household, site: 'kitchen' } });
  const replenished = sample(arrived, 4);
  expect(replenished.economy!.merchant.bins[0]!.units).toBe(3);
  expect(replenished.fish.bins[0]!.units).toBe(6);
  expect(total(replenished) + sold.pay).toBe(550);
});

it('requires physical return of an expired resident lot and keeps its space free', () => {
  const loaded = sample(openInn(registry), 0, { carrier: { household, site: 'landing' } });
  const stranded = sample(loaded, day, { carrier: { household, site: 'kitchen' } });
  expect(stranded.fish.jobs[0]?.phase).toBe('returning');
  const returned = sample(restart(stranded), day + 1, { carrier: { household, site: 'landing' } });
  expect(returned.fish.bins[0]!.units).toBe(6);
  expect(returned.economy!.households).toEqual([]);
  expect(total(returned)).toBe(550);
});

it('respects discretionary staple reserves when quoting inn meals and orchard tea', () => {
  const s = sample(openInn(registry), 0);
  s.cooked = 3; // marketPrice(16, 3, 3) = 12
  s.tea = 12; // marketPrice(4, 12, 12) = 3
  const buyer = householdAccount(s.economy!, 'buyer');
  transfer(s.fish.accounts[0]!, buyer, 15);
  expect(canBuyProvision(s, registry, 'buyer', 'meal')).toBe(true);
  expect(canBuyProvision(s, registry, 'buyer', 'meal', 3)).toBe(true);
  expect(canBuyProvision(s, registry, 'buyer', 'meal', 4)).toBe(false);
  expect(canBuyProvision(s, registry, 'buyer', 'drink', 12)).toBe(true);
  expect(canBuyProvision(s, registry, 'buyer', 'drink', 13)).toBe(false);
  expect(canBuyProvision(s, registry, 'buyer', 'drink', -1)).toBe(false);
  expect(total(s)).toBe(550);
});
