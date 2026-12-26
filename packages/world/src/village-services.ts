import { AUTHORITY_HZ, type ContentRegistry } from '@orchard/sim';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { calendarAt, tickAtCalendar, type CalendarLead } from '@orchard/sim/calendar-pace';
import { activeMealWindow, dishPriceBronze, totalFishReady } from '../../sim/src/living/inn-service.js';
import type { WorldReducerContext } from './index.js';
import type { InnState } from './inn-orders.js';
import {
  innServiceAttendance,
  openEveningServiceCommand,
  pantryStockSnapshot,
  stepNpcSupperService,
  type NpcSupperGuestAttendance,
} from './inn-service.js';
import { townServiceWorker } from './town-authority.js';

// The calendar decides when the doors open (breakfast, midday, supper).
// Delivery, eating and expiry use authority ticks, including after a calendar change or retained-world import.
export function evening(registry: ContentRegistry, input: InnState, tick: number, calendar: number, lead: CalendarLead = BigInt(calendar - tick)) {
  const active = activeMealWindow(calendar);
  if (!active) return input;
  const { serviceDay: today, mealSlot, meal, window } = active;
  if (
    input.service &&
    (input.service.serviceDay > today ||
      (input.service.serviceDay === today && (input.service.mealSlot ?? 2) >= mealSlot))
  )
    return input;
  const at = (calendarTick: number) => Number(tickAtCalendar(lead, BigInt(calendarTick)));
  const state = openEveningServiceCommand(registry, input, {
    town: input.fish.town,
    revision: input.revision,
    tick,
    mealSlot,
    meal,
    // Only the initial opening has starter meals. Keep unused stock, without
    // replaying the previous delivery or refreshing the starter allowance.
    ...(input.service && {
      openingReady:
        input.service.pantry.openingReady +
        input.service.pantry.openingInbound +
        input.service.pantry.carryoverFromYesterday,
      openingInbound: 0,
    }),
    window: {
      openTick: at(window.openTick),
      cutoffTick: at(window.cutoffTick),
      serviceStartTick: at(window.serviceStartTick),
      serviceEndTick: at(window.serviceEndTick),
    },
  }).state;
  state.service!.serviceDay = today;
  state.service!.mealSlot = mealSlot;
  state.service!.meal = meal;
  return state;
}

const housing = new WeakMap<ContentRegistry, ReturnType<typeof villageHousing>>();
function homes(registry: ContentRegistry) {
  let value = housing.get(registry);
  if (!value) {
    value = villageHousing(registry);
    housing.set(registry, value);
  }
  return value.assignments;
}

/** The length of a day changed while a meal is on: its hours are kept as moments of the clock, so they move along. */
export function retimeMeal(ctx: Pick<WorldReducerContext, 'db'>, before: CalendarLead, after: CalendarLead): void {
  const table = ctx.db.inn_supply.town, row = table.find('willowharbour'), now = ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n;
  const state = row === null ? null : JSON.parse(row.snapshot) as InnState;
  if (row === null || !state?.service || BigInt(state.service.window.serviceEndTick) <= now) return;
  const at = (tick: number) => BigInt(tick) <= now ? tick : Number(tickAtCalendar(after, calendarAt(before, BigInt(tick))));
  const { openTick, cutoffTick, serviceStartTick, serviceEndTick } = state.service.window;
  state.service.window = { openTick: at(openTick), cutoffTick: at(cutoffTick), serviceStartTick: at(serviceStartTick), serviceEndTick: at(serviceEndTick) };
  table.update({ ...row, snapshot: JSON.stringify(state) });
}

export function tickSupper(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  authority: bigint,
  calendar: bigint,
  lead: CalendarLead = calendar - authority,
) {
  if (authority % BigInt(AUTHORITY_HZ)) return;
  const time = Number(calendar);
  if (!activeMealWindow(time)) return;
  const table = ctx.db.inn_supply.town;
  const row = table.find('willowharbour');
  if (!row || !registry.npcs.has('npc:willow_cook')) return;
  const tick = Number(authority);
  const initial: InnState = JSON.parse(row.snapshot);
  let state = evening(registry, initial, tick, time, lead);
  const service = state.service!;
  const cook = townServiceWorker(ctx, registry, 'cook', calendar);
  const worker = cook === undefined ? null : ctx.db.world_npc.id.find(cook);
  const at = worker && innServiceAttendance(registry, worker, service);
  const kitchen = !!at?.('kitchen'),
    dining = !!at?.('dining');
  const guests: NpcSupperGuestAttendance[] = [];
  const stock = pantryStockSnapshot(state);
  const dish =
    totalFishReady(service, stock.cookedFish) > 0
      ? 'cooked_fish'
      : stock.pantryLunch
        ? 'pantry_lunch'
        : stock.stapleMeal
          ? 'turnip_staple'
          : null;
  const used = new Set<string>();
  const residents = homes(registry);
  for (const member of residents) {
    const id = BigInt(member.runtimeId);
    const npc = ctx.db.world_npc.id.find(id);
    if (
      !npc?.health ||
      npc.spaceId !== service.spaceId ||
      npc.moving ||
      npc.rider !== undefined ||
      id === cook ||
      !['break', 'home', 'meal'].includes(npc.wanderDirection)
    )
      continue;
    if ([...ctx.db.active_dialogue.by_npc.filter(id)].length) continue;
    const account = state.economy?.households.find((h) => h.id === member.household);
    if (!account || guests.some((g) => g.household === account.id)) continue;
    const near = innServiceAttendance(registry, npc, service);
    const existing = service.seats.find((s) => s.guestKind === 'npc' && s.guestId === account.id);
    if (
      !existing &&
      (!dish ||
        (!kitchen && !dining) ||
        service.pantry.servedReceipts.some((r) => r.payerKind === 'npc' && r.payerId === account.id))
    )
      continue;
    const seat =
      existing ??
      service.seats.find((s) => s.phase === 'booked' && !used.has(s.seatId) && near(`seat:${s.seatId}`));
    if (!seat || !near(`seat:${seat.seatId}`)) continue;
    const cost =
      seat.phase === 'paid'
        ? 0
        : seat.priceBronze
          ? seat.priceBronze + seat.drinkBronze
          : dish
            ? dishPriceBronze(dish, stock, service)
            : 0;
    if (account.bronze < cost) continue;
    used.add(seat.seatId);
    guests.push({
      seatId: seat.seatId,
      household: account.id,
      presentAtTable: true,
      guestLabel: member.actor.displayName,
    });
  }
  if (guests.length || (dining && service.seats.some((s) => s.phase === 'dirty'))) {
    state = stepNpcSupperService(registry, state, tick, {
      staffAtKitchen: kitchen,
      staffAtDining: dining,
      guests,
      eatTicksPerStep: AUTHORITY_HZ,
      ...(worker && {
        staffActor: 'resident/' + worker.id,
        staffLabel:
          residents.find((member) => member.runtimeId === String(worker.id))?.actor.displayName ?? 'Cook',
      }),
    }).state;
  }
  if (state.revision !== initial.revision) table.update({ ...row, snapshot: JSON.stringify(state) });
}
