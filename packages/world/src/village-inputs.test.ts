import { expect, it } from 'vitest';
import { bootstrapContentRegistry, AUTHORITY_TICKS_PER_DAY as day } from '@orchard/sim';
import { activateEconomy, household, transfer } from './economy.js';
import {
  advanceEconomy,
  innBoard,
  openInn,
  purchaseHouseholdDrink,
  purchaseHouseholdMeal,
  type InnState,
  type EconomyAttendance,
} from './inn-orders.js';
import { residentCare } from './resident-care.js';
import { residentRoster } from './residents.js';
import { steepTicks } from './tea-supply.js';

const registry = bootstrapContentRegistry();
const town = 'willowharbour';
const farm = { household: 'home', learned: true };
const workers = new Map(
  residentRoster(registry)
    .filter((p) => ['resident_orchard', 'resident_gardener'].includes(p.role))
    .map((p) => [p.role, p.id]),
);
const staffed = (tick: number) => ({ farm, payroll: { calendar: BigInt(tick), workers } });
const restart = (s: InnState): InnState => JSON.parse(JSON.stringify(s));
const step = (s: InnState, tick: number, crew: EconomyAttendance = {}) =>
  advanceEconomy(registry, s, { town, tick, revision: s.revision, ...crew });
const shelf = (s: InnState, id: string) => s.economy!.merchant.bins.find((b) => b.id === id)!;
function check(s: InnState) {
  const ledgers = [s.fish, s.farm.ledger, s.economy!.merchant];
  for (const ledger of ledgers)
    for (const b of ledger.bins) {
      expect(b.units).toBeGreaterThanOrEqual(0);
      expect(b.units).toBeLessThanOrEqual(b.capacity);
    }
  const wallets = [
    ...ledgers.flatMap((l) => l.accounts),
    ...s.economy!.households,
    ...(s.economy!.payroll?.employers ?? []),
  ];
  expect(wallets.every((a) => Number.isSafeInteger(a.bronze) && a.bronze >= 0)).toBe(true);
  expect(wallets.reduce((n, a) => n + a.bronze, 0)).toBe(550);
}

it('sells tea and care through 36 attended days from depleted legacy lots with deterministic reloads', () => {
  const plan = residentRoster(registry).find((p) => p.role === 'innkeeper')!;
  const bed = plan.home!.position;
  function run(reload: boolean) {
    let s = step(openInn(registry), 0);
    transfer(s.fish.accounts[0]!, household(s.economy!, 'home'), 260);
    const care = residentCare(
      registry,
      () => s,
      (next) => {
        s = next;
      },
      () => 'home',
      () => ({ ...bed, health: 100, moving: false }),
    );
    for (let i = 1; i <= 16; i++) expect(care.care!(plan.id, i, bed)).toBe(true);
    expect(care.canCare!(plan.id)).toBe(false);
    expect(innBoard(s, 'player')).toContain('garlic needed');
    s.teaSupply = { apple: 0, pear: 0 };
    s = step(s, 20, staffed(20));
    expect(s.teaSupply?.apple).toBe(0);
    for (let i = 1; i <= 36; i++) {
      const tick = i * day + 20;
      if (reload) s = restart(s);
      s = step(s, tick, { ...staffed(tick), kitchen: 'cook' });
      expect(step(s, tick, { farm })).toBe(s);
      s = step(s, tick + steepTicks, { kitchen: 'cook' });
      s = purchaseHouseholdDrink(registry, s, {
        town,
        household: 'home',
        tick: tick + steepTicks + 1,
        revision: s.revision,
      }).state;
      expect(care.care!(plan.id, tick + steepTicks + 2, bed)).toBe(true);
      check(s);
    }
    expect(s.economy!.households[0]!.drinks).toBe(36);
    expect(shelf(s, 'carrot_seeds').units).toBeGreaterThan(4);
    expect(shelf(s, 'potato_seeds').units).toBeGreaterThan(2);
    return s;
  }
  expect(run(true)).toEqual(run(false));
});

it('requires return visits, respects cooldown, blocked and full shelves and never banks missed days', () => {
  const old = step(openInn(registry), 0);
  old.teaSupply = { apple: 0, pear: 48 };
  shelf(old, 'carrot_seeds').blocked = true;
  shelf(old, 'potato_seeds').units = 12;
  const start = step(old, 1, staffed(1));
  const early = step(start, day, staffed(day));
  expect(early.teaSupply).toEqual(old.teaSupply);
  const absent = step(restart(early), 40 * day);
  expect(absent.teaSupply).toEqual(old.teaSupply);
  const back = step(absent, 40 * day + 1, staffed(40 * day + 1));
  expect(back.teaSupply).toEqual({ apple: 2, pear: 48 });
  expect(shelf(back, 'carrot_seeds').units).toBe(shelf(start, 'carrot_seeds').units);
  expect(back.economy!.harvest?.potato).toBeUndefined();
  expect(back.economy!.merchant.bins).toHaveLength(3);
  check(back);
});

it('lands only one fish per attended window and preserves space for returning cargo', () => {
  const loaded = step(openInn(registry), 0, { carrier: { household: 'home', site: 'landing' } });
  const stranded = step(loaded, day, { reeling: true });
  expect(stranded.fish.bins[0]!.units).toBe(3);
  expect(stranded.economy!.harvest?.fish).toBeUndefined();
  const empty = step(openInn(registry), 0);
  empty.fish.bins[0]!.units = 3;
  shelf(empty, 'raw_fish').units = 0;
  const absent = step(empty, 31 * day);
  expect(absent.fish.bins[0]!.units).toBe(3);
  const caught = step(absent, 31 * day + 1, { reeling: true });
  expect(caught.fish.bins[0]!.units).toBe(4);
  expect(caught.economy!.orders.find((o) => o.business === 'inn')?.quantity).toBe(2);
  const early = step(restart(caught), 32 * day, { reeling: true });
  expect(early.fish.bins[0]!.units).toBe(4);
  const next = step(early, 32 * day + 1, { reeling: true });
  expect(next.fish.bins[0]!.units).toBe(5);
  check(next);
});

it('feeds a household for 36 days from attended catches after both fish stores run out', () => {
  const old = openInn(registry);
  old.fish.bins[0]!.units = 0;
  activateEconomy(old);
  shelf(old, 'raw_fish').units = 0;
  let s = step(old, 0);
  transfer(s.fish.accounts[0]!, household(s.economy!, 'home'), 50);
  for (let i = 1; i <= 36; i++) {
    const tick = i * day;
    s = step(restart(s), tick, { reeling: true });
    if (i % 3 === 0) {
      s = step(s, tick + 1, { carrier: { household: 'home', site: 'landing' } });
      s = step(s, tick + 2, { carrier: { household: 'home', site: 'kitchen' } });
      s = step(s, tick + 2500, { kitchen: 'home' });
      for (let n = 0; n < 3; n++) {
        s = purchaseHouseholdMeal(registry, s, {
          town,
          tick: tick + 2501 + n,
          revision: s.revision,
          household: 'home',
          item: 'cooked_fish',
          maxBronze: 25,
        }).state;
      }
    }
    check(s);
  }
  expect(s.served).toBe(36);
  expect(s.fish.bins[0]!.units).toBe(0);
});

it('grows seed lots from empty shelves before the farm can buy and plant them', () => {
  const old = openInn(registry);
  activateEconomy(old);
  for (const item of ['carrot_seeds', 'potato_seeds']) shelf(old, item).units = 0;
  const start = step(old, 0, { farm });
  expect(start.farm.plots).toHaveLength(0);
  const half = step(start, day, { farm });
  expect(half.farm.plots).toHaveLength(0);
  expect(shelf(half, 'carrot_seeds').units).toBe(1);
  expect(half.economy!.orders.find((o) => o.business === 'farm' && o.item === 'carrot_seeds')?.quantity).toBe(
    2,
  );
  const planted = step(restart(half), 2 * day, { farm });
  expect(planted.farm.plots.map((p) => p.count)).toEqual([2, 1]);
  expect(shelf(planted, 'carrot_seeds').units).toBe(0);
  expect(planted.economy!.merchant.accounts[0]!.bronze).toBeGreaterThan(0);
  check(planted);
});
