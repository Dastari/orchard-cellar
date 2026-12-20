import { AUTHORITY_HZ, AUTHORITY_TICKS_PER_DAY as day, type ContentRegistry } from '@orchard/sim';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { defaultEveningWindow, dishPriceBronze, totalFishReady } from '../../sim/src/living/inn-service.js';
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

// The calendar decides when the doors open. Delivery, eating and expiry use
// authority ticks, including after a calendar change or a retained-world import.
export function evening(registry: ContentRegistry, input: InnState, tick: number, calendar: number) {
  const today = Math.floor(calendar / day);
  const window = defaultEveningWindow(today);
  if (
    calendar < window.openTick ||
    calendar >= window.serviceEndTick ||
    (input.service && input.service.serviceDay >= today)
  )
    return input;
  const offset = tick - calendar;
  const state = openEveningServiceCommand(registry, input, {
    town: input.fish.town,
    revision: input.revision,
    tick,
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
      openTick: window.openTick + offset,
      cutoffTick: window.cutoffTick + offset,
      serviceStartTick: window.serviceStartTick + offset,
      serviceEndTick: window.serviceEndTick + offset,
    },
  }).state;
  state.service!.serviceDay = today;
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

export function tickSupper(
  ctx: WorldReducerContext,
  registry: ContentRegistry,
  authority: bigint,
  calendar: bigint,
) {
  if (authority % BigInt(AUTHORITY_HZ)) return;
  const time = Number(calendar);
  const period = defaultEveningWindow(Math.floor(time / day));
  if (time < period.openTick || time >= period.serviceEndTick) return;
  const table = ctx.db.inn_supply.town;
  const row = table.find('willowharbour');
  if (!row || !registry.npcs.has('npc:willow_cook')) return;
  const tick = Number(authority);
  const initial: InnState = JSON.parse(row.snapshot);
  let state = evening(registry, initial, tick, time);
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
