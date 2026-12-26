import { expect, it } from 'vitest';
import { AUTHORITY_HZ, AUTHORITY_TICKS_PER_DAY as day, bootstrapContentRegistry } from '@orchard/sim';
import { activateEconomy, household, transfer } from './economy.js';
import { openInn } from './inn-orders.js';
import { buyStaple, canBuyStaple, tendProvisions } from './resident-provisions.js';
import { workInputs } from './village-inputs.js';
import { settleResidentShifts } from './resident-payroll.js';
import { residentRoster } from './residents.js';

const registry = bootstrapContentRegistry();

it('keeps an empty garden empty across absent shifts and collects only one mature lot on return', () => {
  const s = openInn(registry);
  const e = activateEconomy(s);
  tendProvisions(e, registry, 0);
  const stock = e.provisions!;
  stock.meal = stock.drink = 0;
  tendProvisions(e, registry, 1);
  workInputs(s, registry, 30 * day, {});
  expect(stock).toMatchObject({ meal: 0, drink: 0 });
  const visit = { farm: { household: 'farm', learned: false } };
  workInputs(s, registry, 30 * day, visit);
  workInputs(s, registry, 30 * day + 1, visit);
  expect(stock).toMatchObject({ meal: 64, drink: 80 });
});

it('charges once per visit, protects the next meal and drink and rejects missing stock', () => {
  const s = openInn(registry);
  const e = activateEconomy(s);
  tendProvisions(e, registry, 0);
  const donor = household(e, 'donor');
  const cash = s.fish.accounts[0]!;
  const before = cash.bronze;
  transfer(cash, donor, 3);
  expect(canBuyStaple(e, 'visitor', 'meal')).toBe(true);
  expect(buyStaple(s, 'visitor', 'meal', 1)?.consumed).toBe(true);
  expect(donor).toMatchObject({ bronze: 2, spent: 1 });
  expect(canBuyStaple(e, 'visitor', 'drink')).toBe(false);
  const visitor = household(e, 'visitor');
  transfer(cash, visitor, 1);
  expect(buyStaple(s, 'visitor', 'drink', 1)).toBeUndefined();
  expect(buyStaple(s, 'visitor', 'drink', 2)?.consumed).toBe(true);
  expect(visitor).toMatchObject({ bronze: 0, spent: 1, meals: 1, drinks: 1, sponsored: 1 });
  expect(cash.bronze).toBe(before - 2);
  expect(e.provisions).toMatchObject({ meal: 127, drink: 159, sold: 2 });
  e.provisions!.meal = 0;
  expect(buyStaple(s, 'donor', 'meal', 3)).toBeUndefined();
  expect(donor.bronze).toBe(2);
});

it('limits the supplier share to attended work and one third of realized sales across reloads', () => {
  const s = openInn(registry);
  const e = activateEconomy(s);
  tendProvisions(e, registry, 0);
  const buyer = household(e, 'buyer');
  transfer(s.fish.accounts[0]!, buyer, 6);
  const cook = residentRoster(registry).find((p) => p.role === 'cook')!;
  const workers = new Map([[cook.role, cook.id]]);
  const sample = (t: number) => ({ workers, calendar: BigInt(t) });
  settleResidentShifts(s, registry, sample(0));
  for (let t = 1; t <= 6; t++) buyStaple(s, 'buyer', 'meal', t);
  const start = day + cook.start;
  settleResidentShifts(s, registry, sample(start));
  expect(e.payroll!.staples?.remaining).toBe(2);
  expect(e.households).toHaveLength(1);
  const restored = JSON.parse(JSON.stringify(s));
  for (let t = start; t < day + cook.end; t += AUTHORITY_HZ) {
    settleResidentShifts(s, registry, sample(t));
    settleResidentShifts(restored, registry, sample(t));
    settleResidentShifts(restored, registry, sample(t));
  }
  expect(restored).toEqual(s);
  expect(household(e, 'nell').earned).toBe(2);
  expect(e.payroll!.staples?.remaining).toBe(0);
  settleResidentShifts(s, registry, sample(start + day));
  expect(e.payroll!.staples?.remaining).toBe(0);
});

it('keeps market-priced fare strictly self-funded and preserves 1-bronze mutual aid', () => {
  const s = openInn(registry);
  const e = activateEconomy(s);
  tendProvisions(e, registry, 0);
  const cash = s.fish.accounts[0]!;
  const before = cash.bronze;
  const wealthy = household(e, 'wealthy');
  const modest = household(e, 'modest');
  transfer(cash, wealthy, 10);
  transfer(cash, modest, 1);

  // Market-priced fare (2 bronze) requires own funds and never drafts a neighbour.
  expect(buyStaple(s, 'modest', 'meal', 1, 2)).toBeUndefined();
  expect(wealthy.bronze).toBe(10);
  expect(modest.sponsored).toBeUndefined();

  // Reject invalid prices without mutating stock or cash.
  expect(buyStaple(s, 'wealthy', 'meal', 1, 0)).toBeUndefined();
  expect(buyStaple(s, 'wealthy', 'meal', 1, -2)).toBeUndefined();
  expect(buyStaple(s, 'wealthy', 'meal', 1, 1.5)).toBeUndefined();

  // A household with sufficient funds pays the 2-bronze market price into the inn till.
  const paid = buyStaple(s, 'wealthy', 'meal', 2, 2);
  expect(paid?.consumed).toBe(true);
  expect(JSON.parse(paid!.receipt)).toMatchObject({
    household: 'wealthy',
    payer: 'wealthy',
    item: 'turnip',
    bronze: 2,
  });
  expect(wealthy).toMatchObject({ bronze: 8, spent: 2, meals: 1 });
  expect(cash.bronze).toBe(before - 9);
  expect(e.provisions).toMatchObject({ meal: 127, sold: 1 });

  // Basic 1-bronze staples still support neighbour sponsorship when empty.
  expect(buyStaple(s, 'modest', 'drink', 3, 1)?.consumed).toBe(true);
  expect(modest.bronze).toBe(0);
  expect(buyStaple(s, 'modest', 'meal', 4, 1)?.consumed).toBe(true);
  expect(modest).toMatchObject({ bronze: 0, meals: 1, drinks: 1, sponsored: 1 });
  expect(wealthy).toMatchObject({ bronze: 7, spent: 3 });
  expect(cash.bronze).toBe(before - 7);
});

it('serves urgent staples without recording a sale when no household can pay', () => {
  const s = openInn(registry);
  const e = activateEconomy(s);
  tendProvisions(e, registry, 0);
  const h = household(e, 'visitor');
  const donor = household(e, 'donor');
  transfer(s.fish.accounts[0]!, donor, 3);
  expect(buyStaple(s, h.id, 'meal', 1, 1, true)?.consumed).toBe(true);
  expect(donor.bronze).toBe(2);
  const accounts = [...s.fish.accounts, ...s.farm.ledger.accounts, ...e.merchant.accounts, ...e.households];
  const before = accounts.map(a => a.bronze);
  expect(before.reduce((sum, n) => sum + n, 0)).toBe(550);
  expect(canBuyStaple(e, h.id, 'meal')).toBe(false);
  expect(buyStaple(s, h.id, 'meal', 2)).toBeUndefined();
  expect(buyStaple(s, h.id, 'meal', 2, 2, true)).toBeUndefined();
  for (const [tick, kind] of [[2, 'meal'], [3, 'drink']] as const) {
    expect(canBuyStaple(e, h.id, kind, true)).toBe(true);
    const result = buyStaple(s, h.id, kind, tick, 1, true);
    expect(JSON.parse(result!.receipt)).toMatchObject({ payer: null, bronze: 0 });
    expect(buyStaple(s, h.id, kind, tick, 1, true)).toBeUndefined();
  }
  expect(h).toMatchObject({ spent: 0, meals: 2, drinks: 1, sponsored: 1 });
  expect(accounts.map(a => a.bronze)).toEqual(before);
  expect(e.provisions).toMatchObject({ meal: 126, drink: 159, sold: 1 });
  e.provisions!.meal = 0;
  expect(canBuyStaple(e, h.id, 'meal', true)).toBe(false);
  expect(buyStaple(s, h.id, 'meal', 4, 1, true)).toBeUndefined();
});
