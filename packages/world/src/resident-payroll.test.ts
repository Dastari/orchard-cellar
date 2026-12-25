import { expect, it } from 'vitest';
import { AUTHORITY_HZ as hz, AUTHORITY_TICKS_PER_DAY as day, bootstrapContentRegistry } from '@orchard/sim';
import { townKey } from '@orchard/sim/living/towns';
import { villageHousing } from '../../sim/src/living/harbour.js';
import type { WorldReducerContext } from './index.js';
import { advanceEconomy, openInn, type InnState } from './inn-orders.js';
import { residentPayrollStatus, sampleResidentShifts, settleResidentShifts } from './resident-payroll.js';
import { residentRoster } from './residents.js';

const registry = bootstrapContentRegistry();
const posts = residentRoster(registry);
const town = 'willowharbour';
const homes = villageHousing(registry).assignments;
const household = (role: string) =>
  homes.find((a) => a.runtimeId === String(posts.find((p) => p.role === role)!.id))!.household;
const workers = new Map(posts.map((p) => [p.role, p.id]));
const restart = (s: InnState): InnState => JSON.parse(JSON.stringify(s));
function total(s: InnState) {
  const e = s.economy!;
  return [
    ...s.fish.accounts,
    ...s.farm.ledger.accounts,
    ...e.merchant.accounts,
    ...e.households,
    ...e.payroll!.employers,
  ].reduce((sum, a) => sum + a.bronze, 0);
}
function start() {
  return advanceEconomy(registry, openInn(registry), {
    town,
    revision: 0,
    tick: 0,
    farm: { household: household('resident_farmer'), learned: true },
    carrier: { household: household('resident_reader'), site: 'landing' },
  });
}
it('rehearses all sixteen households with finite warrants, actual production, restart and exhaustion', () => {
  // Thirteen more live in the houses of the families. They are at their posts too, and the wages of the sixteen stay as they were.
  expect(posts).toHaveLength(29);
  expect(homes).toHaveLength(16);
  let s = start();
  s = advanceEconomy(registry, s, {
    town,
    revision: s.revision,
    tick: 100,
    carrier: { household: household('resident_reader'), site: 'kitchen' },
  });
  s = advanceEconomy(registry, s, {
    town,
    revision: s.revision,
    tick: 2500,
    kitchen: household('cook'),
  });
  // Put all on-duty actors at their own posts, with current station records.
  // The scheduler owns travel. This fixture exercises its payroll read path.
  let calendar = 0n;
  const actors = new Map(
    posts.map((p) => [
      p.id,
      {
        ...p.post,
        health: 100,
        moving: false,
        wanderDirection: p.role === 'fisherman_fin' ? 'fish_cast' : 'working',
      },
    ]),
  );
  const routines = new Map(
    posts.map((p) => [
      townKey(town, 'resident', String(p.id)),
      {
        npcId: p.id,
        get calendarTick() {
          return calendar;
        },
        state: JSON.stringify({ autonomy: { attending: true, station: { role: p.role, post: p.post } } }),
      },
    ]),
  );
  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => actors.get(id) } },
      active_dialogue: { by_npc: { filter: () => [] } },
      town_routine: { key: { find: (key: string) => routines.get(key) } },
    },
  } as unknown as WorldReducerContext;
  function run(input: InnState, reload: boolean) {
    let state = input;
    for (let t = 2500; t < day * 2; t += hz) {
      if (reload && t === day + 3000) state = restart(state);
      calendar = BigInt(t);
      settleResidentShifts(state, registry, sampleResidentShifts(ctx, registry, calendar, true));
    }
    return state;
  }
  const finish = run(restart(s), true);
  expect(finish).toEqual(run(s, false));
  const e = finish.economy!;
  expect(e.payroll!.employers).toHaveLength(13);
  expect(e.households).toHaveLength(16);
  for (const h of homes) expect(e.households.find((a) => a.id === h.household)!.earned).toBeGreaterThan(0);
  for (const [role, amount] of [
    ['cook', 12],
    ['resident_reader', 30],
    ['resident_farmer', 12],
  ] as const)
    expect(e.households.find((a) => a.id === household(role))!.earned).toBe(amount);
  expect(total(finish)).toBe(550);
  const before = restart(finish);
  for (const t of [day * 2 - hz, day, 2500])
    settleResidentShifts(finish, registry, { calendar: BigInt(t), workers });
  expect(finish).toEqual(before);
  settleResidentShifts(finish, registry, {
    calendar: BigInt(day * 2 + 3000),
    workers,
  });
  expect(residentPayrollStatus(finish)).toContain('smith');
  expect(e.households).toEqual(before.economy!.households);
  expect(total(finish)).toBe(550);
});

it('credits only observed relief time and excludes dialogue, missing attendance, travel and skipped days', () => {
  const s = start();
  const post = posts.find((p) => p.role === 'innkeeper')!;
  const relief = workers.get('harbour_guide')!;
  let calendar = BigInt(post.start);
  let talking = false;
  const npc = {
    ...post.post,
    health: 100,
    moving: false,
    wanderDirection: 'working',
  };
  const ctx = {
    db: {
      world_npc: { id: { find: (id: bigint) => (id === relief ? npc : null) } },
      active_dialogue: { by_npc: { filter: () => (talking ? [{}] : []) } },
      town_routine: {
        key: {
          find: (key: string) =>
            key === townKey(town, 'resident', String(relief))
              ? {
                  npcId: relief,
                  calendarTick: calendar,
                  state: JSON.stringify({
                    autonomy: {
                      attending: true,
                      station: { role: post.role, post: post.post },
                    },
                  }),
                }
              : null,
        },
      },
    },
  } as unknown as WorldReducerContext;
  function poll() {
    const sample = sampleResidentShifts(ctx, registry, calendar, true);
    settleResidentShifts(s, registry, sample);
    calendar += BigInt(hz);
    return sample.workers.get(post.role);
  }
  expect(poll()).toBe(relief);
  talking = true;
  expect(poll()).toBeUndefined();
  talking = false;
  npc.moving = true;
  expect(poll()).toBeUndefined();
  npc.moving = false;
  for (let i = 1; i < 130; i++) poll();
  const employer = s.economy!.payroll!.employers.find((b) => b.role === post.role)!;
  expect(employer.credits).toEqual([{ household: household('harbour_guide'), samples: 130, paid: 1 }]);
  expect(s.economy!.households.find((h) => h.id === 'mara')).toBeUndefined();
  calendar += BigInt(10 * day);
  poll();
  expect(employer.bronze).toBe(15);
  expect(total(s)).toBe(550);
});

it('preserves freight holds and kitchen cash when no full round can be warranted', () => {
  const s = start();
  s.fish.accounts[0]!.bronze = 42;
  const cash = s.fish.accounts[0]!;
  for (const t of [3000, day + 3000]) {
    settleResidentShifts(s, registry, { calendar: BigInt(t), workers });
    expect(residentPayrollStatus(s)).toContain('innkeeper');
    expect(s.economy!.payroll!.employers.every((b) => b.opening === 0 && b.bronze === 0)).toBe(true);
    expect(cash.bronze).toBe(42);
    expect(s.fish.jobs[0]!.wage).toBe(30);
  }
});

it('saves fractional attendance without expiring the board or duplicating credit on replay', () => {
  const post = posts.find((p) => p.role === 'innkeeper')!;
  const attend = (s: InnState, tick: number) =>
    advanceEconomy(registry, s, {
      town,
      revision: s.revision,
      tick,
      payroll: { calendar: BigInt(tick), workers: new Map([[post.role, post.id]]) },
    });
  const initial = attend(openInn(registry), post.start);
  const next = attend(restart(initial), post.start + hz);
  expect(next.economy!.payroll!.employers.find((e) => e.role === post.role)!.credits[0]!.samples).toBe(2);
  expect(next.revision).toBe(initial.revision);
  expect(attend(restart(next), post.start + hz)).toEqual(next);
  expect(total(next)).toBe(550);
});

it('keeps fractional work with the actual worker across days and restarts', () => {
  const post = posts.find((p) => p.role === 'smith')!;
  const relief = workers.get('harbour_guide')!;
  function attend(s: InnState, d: number, id: bigint, count: number) {
    for (let i = 0; i < count; i++)
      settleResidentShifts(s, registry, {
        calendar: BigInt(d * day + post.start + i * hz),
        workers: new Map([[post.role, id]]),
      });
  }
  const s = start();
  // Thirty-five observed seconds are less than one coin on a 14-hour shop shift. A substitute cannot
  // collect the first worker's remainder, even on the very next shift.
  attend(s, 0, post.id, 35);
  attend(s, 1, relief, 35);
  const restored = restart(s);
  for (const state of [s, restored]) {
    const earned = () => state.economy!.households.find((h) => h.id === household('smith'))?.earned;
    expect(earned()).toBeUndefined();
    expect(state.economy!.households.find((h) => h.id === household('harbour_guide'))).toBeUndefined();
    attend(state, 2, post.id, 35);
    expect(earned()).toBe(1);
    expect(total(state)).toBe(550);
  }
  expect(restored).toEqual(s);
});

it('pays a full split shift from one warrant without requiring attendance during the break', () => {
  const post = posts.find((p) => p.role === 'marlow')!;
  const s = start();
  for (let t = post.start; t < post.end; t += hz) {
    if (t >= post.pause && t < post.pause + day / 4) continue;
    settleResidentShifts(s, registry, { calendar: BigInt(t), workers: new Map([[post.role, post.id]]) });
  }
  // Without mid-day sales, Marlow draws his full 16-bronze opening warrant across both halves of the split shift.
  expect(s.economy!.households.find((h) => h.id === household(post.role))!.earned).toBe(16);
  expect(total(s)).toBe(550);
});

it('credits remote ferry commuters for mandatory commute distance while capping daily pay at available warrant', () => {
  const bob = posts.find((p) => p.role === 'farmer_bob')!;
  const delve = posts.find((p) => p.role === 'delve_quartermaster')!;
  const smith = posts.find((p) => p.role === 'smith')!;
  const s = start();
  const sampleWorkers = new Map([
    [bob.role, bob.id],
    [delve.role, delve.id],
    [smith.role, smith.id],
  ]);
  // Attend 420 seconds (same ~26% share of the 46-minute day's shop shift).
  for (let i = 0; i < 420; i++) {
    settleResidentShifts(s, registry, {
      calendar: BigInt(bob.start + i * hz),
      workers: sampleWorkers,
    });
  }
  const bobEarned = s.economy!.households.find((h) => h.id === household(bob.role))!.earned;
  const delveEarned = s.economy!.households.find((h) => h.id === household(delve.role))!.earned;
  const smithEarned = s.economy!.households.find((h) => h.id === household(smith.role))!.earned;
  expect(delveEarned).toBeGreaterThanOrEqual(6);
  expect(delveEarned).toBeGreaterThan(smithEarned);
  expect(delveEarned).toBeLessThanOrEqual(16);
  // Bob lives where they work, so they are paid like everybody without a crossing.
  expect(bobEarned).toBeLessThan(delveEarned);
  expect(bobEarned).toBeGreaterThanOrEqual(smithEarned);
  expect(total(s)).toBe(550);

  // Full shift attendance without mid-day renewals never exceeds the 16-bronze opening warrant.
  const full = restart(start());
  for (let t = bob.start; t < bob.end; t += hz) {
    settleResidentShifts(full, registry, {
      calendar: BigInt(t),
      workers: new Map([[bob.role, bob.id]]),
    });
  }
  expect(full.economy!.households.find((h) => h.id === household(bob.role))!.earned).toBe(16);
  expect(total(full)).toBe(550);
});

it('pays a full 24 bronze across three daily tranches when inn revenue recycles between shifts', () => {
  const post = posts.find((p) => p.role === 'smith')!;
  const s = start();
  // Seed payroll at 06:00, then let smith work all day while trading recycles cash into the inn before 11:30 & 16:00.
  settleResidentShifts(s, registry, { calendar: 0n, workers: new Map() });
  const emp = s.economy!.payroll!.employers.find((b) => b.role === post.role)!;
  // Drain other opening warrants into inn till via a simulated shopper to represent trading sales.
  let recycled = false;
  for (let t = post.start; t < post.end; t += hz) {
    if (!recycled && emp.bronze <= 8) {
      const wallet = s.economy!.households.find((h) => h.id === household(post.role))!;
      const spend = Math.min(wallet.bronze, 8);
      wallet.bronze -= spend;
      s.fish.accounts[0]!.bronze += spend;
      recycled = true;
    }
    settleResidentShifts(s, registry, { calendar: BigInt(t), workers: new Map([[post.role, post.id]]) });
  }
  expect(s.economy!.households.find((h) => h.id === household(post.role))!.earned).toBe(24);
  expect(total(s)).toBe(550);
});

it('records post-opening capital so day-one trading proceeds can renew shifts on day two', () => {
  const s = start();
  settleResidentShifts(s, registry, { calendar: BigInt(0), workers: new Map() });
  const payroll = s.economy!.payroll!;
  expect(payroll.capital).toEqual({
    inn: s.fish.accounts[0]!.bronze,
    farm: s.farm.ledger.accounts.find((a) => a.id === 'farm')!.bronze,
    merchant: s.economy!.merchant.accounts[0]!.bronze,
  });
  // Drain one employer warrant and simulate day-one trading sales back into the inn.
  const emp = payroll.employers[0]!;
  emp.bronze = 0;
  s.fish.accounts[0]!.bronze += 8;
  // Rebalance conservation by taking those 8 from opening warrant transferred above.
  const moved = emp.opening;
  s.fish.accounts[0]!.bronze -= 8;
  const inn = s.fish.accounts[0]!;
  inn.bronze += moved;
  expect(total(s)).toBe(550);
  settleResidentShifts(s, registry, { calendar: BigInt(day), workers: new Map() });
  expect(emp.funded).toBe(true);
  expect(emp.bronze).toBe(8);
  expect(total(s)).toBe(550);
});
