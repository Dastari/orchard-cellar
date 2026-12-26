import {
  AUTHORITY_HZ,
  AUTHORITY_TICKS_PER_DAY as day,
  bootstrapContentRegistry,
  TILE_SIZE_FIXED,
} from '@orchard/sim';
import { calendarAt, changedPace } from '@orchard/sim/calendar-pace';
import { it, expect } from 'vitest';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { defaultEveningWindow, decodeInnServiceNotice } from '../../sim/src/living/inn-service.js';
import { residentRoster } from './residents.js';
import { activateEconomy, household } from './economy.js';
import { openInn, innBoard, type InnState } from './inn-orders.js';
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
