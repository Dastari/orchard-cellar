import {
  AUTHORITY_HZ,
  AUTHORITY_TICKS_PER_DAY as day,
  bootstrapContentRegistry,
  TILE_SIZE_FIXED,
} from '@orchard/sim';
import { calendarAt, changedPace, tickAtCalendar } from '@orchard/sim/calendar-pace';
import { it, expect } from 'vitest';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { defaultEveningWindow, decodeInnServiceNotice, mealWindowForDay } from '../../sim/src/living/inn-service.js';
import { residentRoster } from './residents.js';
import { activateEconomy, household, isFerryOrder } from './economy.js';
import { advanceEconomy, openInn, innBoard, runInn, type InnState } from './inn-orders.js';
import { evening, retimeMeal, tickSupper } from './village-services.js';

const registry = bootstrapContentRegistry();
const start = defaultEveningWindow(0).openTick;
it('opens once on the calendar clock without replaying yesterday’s meals', () => {
  const original = openInn(registry);
  expect(evening(registry, original, 100, start - 1)).toBe(original);
  const first = evening(registry, original, 101, start);
  expect(first.service!.window.openTick).toBe(101);
  expect(evening(registry, first, 150, start + 49)).toBe(first);
  expect(decodeInnServiceNotice(innBoard(first, 'p', false))).toBeNull();
  expect(decodeInnServiceNotice(innBoard(first, 'p'))?.revision).toBe(first.revision);
  first.service!.pantry.openingReady = 0;
  first.service!.pantry.openingInbound = 0;
  first.service!.delivery.carryoverTomorrow = 2;
  const second = evening(registry, first, day + 101, day + start);
  expect(second.service!.pantry).toMatchObject({
    openingReady: 0,
    openingInbound: 0,
    carryoverFromYesterday: 2,
  });
  expect(evening(registry, second, day + 120, start)).toBe(second);
});

it('keeps the hours of a meal under way when the day gets another length', () => {
  const now = BigInt(start + 700), later = changedPace(0n, now, 190);
  let row = { town: 'willowharbour', snapshot: JSON.stringify(evening(registry, openInn(registry), start, start)) }, writes = 0;
  const ctx = { db: { world_clock: { id: { find: () => ({ authorityTick: now }) } }, inn_supply: { town: { find: () => row, update: (next: typeof row) => { row = next; writes += 1; } } } } } as unknown as Parameters<typeof retimeMeal>[0];
  const hours = () => (JSON.parse(row.snapshot) as InnState).service!.window, before = hours();
  retimeMeal(ctx, 0n, later);
  expect(hours().openTick).toBe(before.openTick); expect(writes).toBe(1);
  expect(calendarAt(later, BigInt(hours().serviceEndTick))).toBe(BigInt(before.serviceEndTick));
  retimeMeal(ctx, later, changedPace(later, now, 46)); expect(hours()).toEqual(before);
});

it('asks players for fish for each boat of a long meal, never the village, and never in a meal of a day of 46 minutes', () => {
  const QUARTER = 18_000, at = () => true, debit = () => {};
  const evenings = (lead: bigint | ReturnType<typeof changedPace>, byVillager: boolean) => {
    const open = typeof lead === 'bigint' ? start : Number(tickAtCalendar(lead, BigInt(start)));
    let state = evening(registry, openInn(registry), open, start, lead), paid = 0, ferries = 0;
    activateEconomy(state); household(state.economy!, 'home').bronze = 0; const stop = state.service!.window.serviceEndTick;
    state.fish.bins[0]!.units = 6; state.cooked = 3;
    for (let tick = open + 20; tick < stop + QUARTER; tick += 1_200) {
      state = advanceEconomy(registry, state, { town: 'willowharbour', revision: state.revision, tick, ...(byVillager ? { carrier: { household: 'home', site: tick % 2_400 < 1_200 ? 'landing' : 'kitchen' } } : {}) });
      state.fish.bins[0]!.units = 6;
      const job = state.fish.jobs[0]; if (byVillager || job === undefined || job.phase !== 'offered') continue;
      expect(isFerryOrder(job)).toBe(true); expect(innBoard(state, 'p')).toContain('for guests off the ferry'); ferries += 1;
      for (const action of ['accept', 'dispatch', 'receipt']) { const done = runInn(registry, state, state.revision, action, { tick, actor: 'p', at, learned: false, debit }); state = done.state; paid += done.pay; }
    }
    return { state, paid, ferries };
  };
  const old = evenings(0n, false); expect([old.paid, old.ferries, old.state.served]).toEqual([0, 0, 0]); expect('ferry' in old.state).toBe(false);
  const long = changedPace(0n, 0n, 200), players = evenings(long, false), village = evenings(long, true);
  // Supper is on for 42 minutes: two boats. Their guests pay 90 bronze each time, and the three fish of the village are still there.
  expect([players.paid, players.ferries, players.state.served, players.state.cooked]).toEqual([60, 2, 6, 3]);
  expect(players.state.fish.jobs.filter(isFerryOrder)).toEqual([]); expect(village.state.economy!.households[0]!.earned).toBe(0); expect(village.state.fish.jobs).toEqual([]);
});

it('observes the cook and a guest in the inn and settles the household tab once across snapshots', () => {
  const plan = residentRoster(registry).find((p) => p.role === 'cook')!;
  const guest = villageHousing(registry).assignments.find((a) => BigInt(a.runtimeId) !== plan.id)!;
  const state = openInn(registry);
  activateEconomy(state);
  household(state.economy!, guest.household).bronze = 120;
  const cook = { ...plan.post, id: plan.id, health: 100, moving: false, wanderDirection: 'working' };
  const diner = {
    spaceId: 0,
    id: BigInt(guest.runtimeId),
    x: 0,
    y: 0,
    health: 100,
    moving: false,
    wanderDirection: 'break',
  };
  let row = { town: 'willowharbour', snapshot: JSON.stringify(state) };
  let clock = BigInt(Math.max(start, plan.start));
  const ctx = {
    db: {
      inn_supply: {
        town: {
          find: () => row,
          update: (next: typeof row) => {
            row = next;
          },
        },
      },
      active_dialogue: { by_npc: { filter: () => [] } },
      world_npc: { id: { find: (id: bigint) => (id === cook.id ? cook : id === diner.id ? diner : null) } },
      town_routine: {
        key: {
          find: () => ({
            npcId: cook.id,
            calendarTick: clock,
            state: JSON.stringify({
              autonomy: { attending: true, station: { role: 'cook', post: plan.post } },
            }),
          }),
        },
      },
    },
  } as unknown as Parameters<typeof tickSupper>[0];
  function step() {
    tickSupper(ctx, registry, clock, clock);
    clock += BigInt(AUTHORITY_HZ);
    return JSON.parse(row.snapshot) as InnState;
  }
  clock += BigInt(AUTHORITY_HZ) - (clock % BigInt(AUTHORITY_HZ));
  const first = step();
  expect(first.service!.seats.every((s) => s.phase === 'booked')).toBe(true);
  // Sit the guest at the first booked table, wherever the inn's plan puts it.
  const place = first.service!.seats[0]!;
  diner.spaceId = first.service!.spaceId;
  diner.x = (place.seatTileX + 0.5) * TILE_SIZE_FIXED;
  diner.y = (place.seatTileY + 0.5) * TILE_SIZE_FIXED;
  expect(step().service!.seats[0]!.phase).toBe('seated');
  // A player can add tea to the table. If another purchase leaves the
  // household short, the full bill must wait without aborting the world tick.
  let served = step();
  expect(served.service!.seats[0]!.phase).toBe('served');
  const duration = served.service!.seats[0]!.eatRequiredTicks;
  for (let t = 0; t < duration; t += AUTHORITY_HZ) served = step();
  const seat = served.service!.seats[0]!;
  expect(seat.phase).toBe('eating');
  expect(seat.eatTicks).toBe(duration);
  seat.drink = 'orchard_tea';
  seat.drinkBronze = 2;
  household(served.economy!, guest.household).bronze = seat.priceBronze;
  row.snapshot = JSON.stringify(served);
  expect(step().service!.pantry.servedReceipts).toHaveLength(0);
  household(served.economy!, guest.household).bronze = 120;
  row.snapshot = JSON.stringify(served);
  for (let i = 0; i < 10; i++) step();
  const paid = step();
  const receipts = paid.service!.pantry.servedReceipts;
  expect(receipts).toHaveLength(1);
  expect(receipts[0]!.payerId).toBe(guest.household);
  expect(household(paid.economy!, guest.household).bronze).toBe(120 - receipts[0]!.totalBronze);
});

it.each([46, 200])('serves only partial batches to the house after supper on a %i-minute day', minutes => {
  const lead = changedPace(0n, 0n, minutes);
  const open = Number(tickAtCalendar(lead, BigInt(start)));
  const original = evening(registry, openInn(registry), open, start, lead);
  const end = original.service!.window.serviceEndTick;
  const sample = (s: InnState, tick: number) =>
    advanceEconomy(registry, s, { town: 'willowharbour', revision: s.revision, tick });
  for (const cooked of [2, 1, 3]) {
    const before = sample({ ...original, cooked, served: 3 - cooked, ...(cooked < 3 ? { servedAtClosing: 3 - cooked } : {}) }, end - 1);
    expect(before.cooked).toBe(cooked);
    const after = sample(JSON.parse(JSON.stringify(before)), end);
    expect(after.cooked).toBe(cooked === 3 ? 3 : 0);
    expect(after.served).toBe(cooked === 3 ? 0 : 3);
    expect(after.fish.accounts[0]!.bronze).toBe(before.fish.accounts[0]!.bronze);
    const next = sample(after, end + AUTHORITY_HZ);
    expect(next.served).toBe(after.served);
    if (cooked === 3) {
      const later = sample({ ...next, fish: { ...next.fish, tick: end + AUTHORITY_HZ }, cooked: 2, served: 1 }, end + 2 * AUTHORITY_HZ);
      expect(later.cooked).toBe(2);
    }
    expect(next.fish.jobs[0]?.id.startsWith('supper/') ?? false).toBe(cooked < 3);
  }
});

it.each([46, 200])('keeps unsold portions through breakfast and lunch on a %i-minute day', minutes => {
  const lead = changedPace(0n, 0n, minutes);
  const at = (time: number) => Number(tickAtCalendar(lead, BigInt(time)));
  let saved = openInn(registry);
  saved.cooked = 2;
  saved.served = 1;
  for (const slot of [0, 1, 2] as const) {
    const open = mealWindowForDay(0, slot).openTick;
    const s = evening(registry, JSON.parse(JSON.stringify(saved)), at(open), open, lead);
    saved = advanceEconomy(registry, s, {
      town: 'willowharbour', revision: s.revision, tick: s.service!.window.serviceEndTick,
    });
    expect(saved.cooked).toBe(slot === 2 ? 0 : 2);
    expect(saved.served).toBe(slot === 2 ? 3 : 1);
    expect(saved.fish.jobs[0]?.id.startsWith('supper/') ?? false).toBe(slot === 2);
  }
});

it('keeps a partial batch that sold at supper, then clears it after an uneventful day', () => {
  const s = evening(registry, openInn(registry), start, start);
  s.cooked = 1;
  s.served = 2;
  s.servedAtClosing = 1;
  const close = (state: InnState) => advanceEconomy(registry, state, {
    town: 'willowharbour', revision: state.revision, tick: state.service!.window.serviceEndTick,
  });
  const after = close(s);
  expect(after).toMatchObject({ cooked: 1, served: 2, servedAtClosing: 2 });
  const next = evening(registry, JSON.parse(JSON.stringify(after)), start + day, start + day);
  expect(close(next)).toMatchObject({ cooked: 0, served: 3 });
});

it('clears an unsold saved portion at the new supper deadline after a change of pace', () => {
  const now = BigInt(start + 700), lead = changedPace(0n, now, 200);
  const s = evening(registry, openInn(registry), start, start);
  s.cooked = 1;
  s.served = 2;
  s.servedAtClosing = 2;
  let row = { town: 'willowharbour', snapshot: JSON.stringify(s) };
  const ctx = { db: { world_clock: { id: { find: () => ({ authorityTick: now }) } },
    inn_supply: { town: { find: () => row, update: (next: typeof row) => { row = next; } } },
  } } as unknown as Parameters<typeof retimeMeal>[0];
  retimeMeal(ctx, 0n, lead);
  const moved: InnState = JSON.parse(row.snapshot);
  const before = advanceEconomy(registry, moved, {
    town: 'willowharbour', tick: s.service!.window.serviceEndTick, revision: moved.revision,
  });
  expect(before.cooked).toBe(1);
  expect(advanceEconomy(registry, before, {
    town: 'willowharbour', tick: moved.service!.window.serviceEndTick, revision: before.revision,
  })).toMatchObject({ cooked: 0, served: 3 });
});

it.each([46, 200])('gives a whole unsold batch to the house after one full day on a %i-minute day', minutes => {
  const lead = changedPace(0n, 0n, minutes);
  const at = (time: number) => Number(tickAtCalendar(lead, BigInt(time)));
  let saved = openInn(registry);
  saved.cooked = 3;
  const close = (number: number, slot: 0 | 1 | 2) => {
    const open = mealWindowForDay(number, slot).openTick;
    const s = evening(registry, JSON.parse(JSON.stringify(saved)), at(open), open, lead);
    const end = s.service!.window.serviceEndTick;
    const before = advanceEconomy(registry, s, { town: 'willowharbour', revision: s.revision, tick: end - 1 });
    expect(before.cooked).toBe(3);
    saved = advanceEconomy(registry, before, { town: 'willowharbour', revision: before.revision, tick: end });
    expect(saved.fish.accounts[0]!.bronze).toBe(before.fish.accounts[0]!.bronze);
  };
  for (const [number, slot] of [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1]] as const) {
    close(number, slot);
    expect(saved, `${number}/${slot}`).toMatchObject({ cooked: 3, served: 0 });
  }
  close(1, 2);
  expect(saved).toMatchObject({ cooked: 0, served: 3 });
  expect(saved.servedAtClosing).toBeUndefined();
  expect(saved.fish.jobs[0]?.id.startsWith('supper/')).toBe(true);
});
