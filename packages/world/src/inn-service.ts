import {
  fillNames,
  NO_NAMES,
  TILE_SIZE_FIXED,
  tileTargetWithinFixedReach,
  type ContentRegistry,
  type NamedDefinitions,
} from '@orchard/sim';
import { runtimeHearthInteriorForSpace, type HearthInterior } from '@orchard/sim/hearth-interiors';
import { farmProduction, spendable } from '@orchard/sim/living/production';
import { cookSupper } from '@orchard/sim/living/supper';
import {
  createInnService,
  DEFAULT_EAT_TICKS,
  dishPriceBronze,
  encodeInnServiceNotice,
  explainMealProvenance,
  projectInnService,
  teaPriceBronze,
  totalFishReady,
  trimServiceLogs,
  type CreateInnServiceOptions,
  type InnDish,
  type InnMealKind,
  type InnMealProvenance,
  type InnMealReceipt,
  type InnMealSlot,
  type InnPantryStockSnapshot,
  type InnSeat,
  type InnServiceProjection,
  type InnServiceState,
  type InnServiceWindow,
} from '../../sim/src/living/inn-service.js';
import { activateEconomy, household, transfer } from './economy.js';
import type { InnContext, InnState } from './inn-orders.js';

export type {
  InnDish,
  InnMealProvenance,
  InnMealReceipt,
  InnPantryStockSnapshot,
  InnSeat,
  InnServiceProjection,
  InnServiceState,
  InnServiceWindow,
};

export interface WorldPosition {
  spaceId: number;
  x: number;
  y: number;
}

export type InnServiceSite =
  | 'kitchen'
  | 'counter'
  | 'dining'
  | `table:${string}`
  | `seat:${string}`;

export type InnServiceAttendance = (site: InnServiceSite) => boolean;

const positionByAttendance = new WeakMap<object, WorldPosition>();

/** Associate a real world position with an Attendance predicate created by innAttendance. */
export function bindAttendancePosition(fn: object, position: WorldPosition) {
  positionByAttendance.set(fn, { spaceId: position.spaceId, x: position.x, y: position.y });
}

export function attendancePositionFor(fn: object): WorldPosition | undefined {
  return positionByAttendance.get(fn);
}

function requireRule(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function resolveInnInterior(registry: ContentRegistry, spaceId?: number): HearthInterior {
  if (spaceId !== undefined) {
    const exact = runtimeHearthInteriorForSpace(registry, spaceId);
    if (exact) return exact;
  }
  const cook = registry.npcs.get('npc:willow_cook');
  const fromCook = cook ? runtimeHearthInteriorForSpace(registry, cook.home.spaceId) : null;
  if (fromCook) return fromCook;
  for (const space of registry.spaces.values()) {
    if (space.retired === true) continue;
    const interior = runtimeHearthInteriorForSpace(registry, space.spaceId);
    if (interior?.kind === 'inn') return interior;
  }
  throw new Error('Missing inn interior');
}

/** Check physical attendance at the inn kitchen, service counter, dining hall, or a specific table/seat. */
export function innServiceAttendance(
  registry: ContentRegistry,
  position: WorldPosition,
  service?: InnServiceState,
): InnServiceAttendance {
  const interior = resolveInnInterior(registry, service?.spaceId);
  const cookHome = registry.npcs.get('npc:willow_cook')?.home;
  const reach = 2.5 * TILE_SIZE_FIXED;
  const tableReach = 3 * TILE_SIZE_FIXED;

  return (site) => {
    if (position.spaceId !== interior.spaceId) return false;
    if (site === 'kitchen') {
      const target = cookHome && cookHome.spaceId === interior.spaceId
        ? { tileX: cookHome.tileX, tileY: cookHome.tileY }
        : service?.kitchenPass ?? interior.service;
      return tileTargetWithinFixedReach(position.x, position.y, target, reach);
    }
    if (site === 'counter') {
      const target = service?.counter ?? interior.service;
      return tileTargetWithinFixedReach(position.x, position.y, target, reach);
    }
    if (site === 'dining') {
      const tables = service?.seats.length
        ? service.seats
        : interior.furniture
            .filter((f) => f.kind.endsWith('_dining_table'))
            .map((f) => ({ tableTileX: f.tileX, tableTileY: f.tileY }));
      if (!tables.length) {
        return tileTargetWithinFixedReach(position.x, position.y, interior.approach, 4 * TILE_SIZE_FIXED);
      }
      return tables.some((t) =>
        tileTargetWithinFixedReach(position.x, position.y, { tileX: t.tableTileX, tileY: t.tableTileY }, 4 * TILE_SIZE_FIXED),
      );
    }
    if (site.startsWith('seat:') && service) {
      const seat = service.seats.find((s) => s.seatId === site.slice(5));
      if (!seat) return false;
      return (
        tileTargetWithinFixedReach(position.x, position.y, { tileX: seat.seatTileX, tileY: seat.seatTileY }, reach) ||
        tileTargetWithinFixedReach(position.x, position.y, { tileX: seat.tableTileX, tileY: seat.tableTileY }, tableReach)
      );
    }
    if (site.startsWith('table:') && service) {
      const seat = service.seats.find((s) => s.tableId === site.slice(6));
      if (!seat) return false;
      return tileTargetWithinFixedReach(
        position.x,
        position.y,
        { tileX: seat.tableTileX, tileY: seat.tableTileY },
        tableReach,
      );
    }
    return false;
  };
}

export function pantryStockSnapshot(state: InnState): InnPantryStockSnapshot {
  const pantryBin = state.farm.ledger.bins.find((b) => b.id === 'inn:pantry');
  const landingBin = state.fish.bins.find((b) => b.id === 'landing');
  const kitchenBin = state.fish.bins.find((b) => b.id === 'kitchen');
  return {
    cookedFish: state.cooked,
    rawFishAtKitchen: kitchenBin?.units ?? 0,
    rawFishAtLanding: landingBin?.units ?? 0,
    fireLit: state.fireStart !== null,
    pantryLunch: pantryBin?.units ?? 0,
    stapleMeal: state.economy?.provisions?.meal ?? 0,
    orchardTea: state.tea ?? 0,
    innBronze: state.fish.accounts[0]?.bronze ?? 0,
  };
}

/** Households have ids of their own (`living/harbour.ts`); this is who stands for them. */
const HOUSEHOLD_NPCS: Readonly<Record<string, string>> = { nell: 'npc:willow_cook', mara: 'npc:willow_innkeeper' };

function resolveCarrierLabel(registry: ContentRegistry, worker: string): string {
  if (worker.startsWith('porter/')) return 'a travelling porter';
  if (worker.startsWith('resident/')) {
    const id = worker.slice('resident/'.length);
    const direct = registry.npcs.get(id) ?? registry.npcs.get(HOUSEHOLD_NPCS[id] ?? 'npc:' + id);
    if (direct) return direct.displayName;
    for (const npc of registry.npcs.values()) {
      if (npc.runtimeId === id) return npc.displayName;
    }
    return id.replace(/^npc:(willow_)?/, '').replaceAll('_', ' ');
  }
  return worker;
}

function resolveGuestLabel(registry: ContentRegistry, guestKind: 'npc' | 'player', guestId: string, label?: string): string {
  if (label && label.trim()) return label.trim();
  if (guestKind === 'player') return 'Guest';
  const npc = registry.npcs.get(guestId) ?? registry.npcs.get('npc:' + guestId);
  if (npc) return npc.displayName;
  for (const entry of registry.npcs.values()) {
    if (entry.runtimeId === guestId) return entry.displayName;
  }
  return guestId.replace(/^npc:(willow_)?/, '').replaceAll('_', ' ');
}

export interface OpenEveningOptions {
  spaceId?: number;
  mealSlot?: InnMealSlot;
  meal?: InnMealKind;
  targetBookings?: number;
  openingReady?: number;
  openingInbound?: number;
  openingInboundDelayTicks?: number;
  eatRequiredTicks?: number;
  window?: InnServiceWindow;
}

/** Initialize or roll forward tonight's supper service inside InnState (mutates a cloned snapshot). */
export function initEveningService(
  registry: ContentRegistry,
  state: InnState,
  tick: number,
  options: OpenEveningOptions = {},
): InnServiceState {
  const interior = resolveInnInterior(registry, options.spaceId);
  const previousCarryover = state.service?.delivery.carryoverTomorrow ?? 0;
  const createOpts: CreateInnServiceOptions = {
    town: state.fish.town,
    interior,
    tick,
    carryoverFromYesterday: previousCarryover,
    ...(options.mealSlot !== undefined ? { mealSlot: options.mealSlot } : {}),
    ...(options.meal !== undefined ? { meal: options.meal } : {}),
    ...(options.targetBookings !== undefined ? { targetBookings: options.targetBookings } : {}),
    ...(options.openingReady !== undefined ? { openingReady: options.openingReady } : {}),
    ...(options.openingInbound !== undefined ? { openingInbound: options.openingInbound } : {}),
    ...(options.openingInboundDelayTicks !== undefined
      ? { openingInboundDelayTicks: options.openingInboundDelayTicks }
      : {}),
    ...(options.eatRequiredTicks !== undefined ? { eatRequiredTicks: options.eatRequiredTicks } : {}),
    ...(options.window !== undefined ? { window: options.window } : {}),
  };
  const service = createInnService(createOpts);
  // A new evening must never move yesterday's delivered lot twice.
  service.pantry.lastObservedReceiptId = state.service?.pantry.lastObservedReceiptId ?? null;
  state.service = service;
  syncInnService(registry, state, tick);
  return service;
}

/** Observe delivery ledger receipts, hearth cooking, and missed/late deadlines against finite pantry stock. */
export function syncInnService(registry: ContentRegistry, state: InnState, tick: number): void {
  const service = state.service;
  if (!service) return;

  // 1. Settle opening inbound kitchen prep once its finite prep tick arrives.
  if (
    service.pantry.openingInbound > 0 &&
    service.pantry.openingInboundReadyTick !== null &&
    tick >= service.pantry.openingInboundReadyTick
  ) {
    service.pantry.openingReady += service.pantry.openingInbound;
    service.pantry.openingInbound = 0;
    service.pantry.openingInboundReadyTick = null;
  }

  // 2. Observe settled raw-fish delivery receipts from the existing fish ledger.
  const last = state.last;
  if (last && last.item === 'raw_fish' && last.town === service.town) {
    const receiptId = `${last.town}/${last.job}/${last.generation}/${last.tick}`;
    if (receiptId !== service.pantry.lastObservedReceiptId) {
      service.pantry.lastObservedReceiptId = receiptId;
      const source = last.worker.startsWith('resident/') ? 'npc_only' : 'player';
      const carrierLabel = resolveCarrierLabel(registry, last.worker);

      service.pantry.lastCookedFishReceiptId = receiptId;
      service.pantry.lastCookedFishCarrierActor = last.worker;
      service.pantry.lastCookedFishCarrierLabel = carrierLabel;
      service.pantry.lastCookedFishWageBronze = last.wage;

      if (last.tick <= service.window.cutoffTick) {
        service.delivery = {
          status: 'on_time',
          source,
          carrierActor: last.worker,
          carrierLabel,
          receiptId,
          jobId: last.job,
          wageBronze: last.wage,
          deliveredTick: last.tick,
          deliveredQuantity: last.quantity,
          cookedOnTime: last.quantity,
          carryoverTomorrow: 0,
          shortfallUnits: 0,
          reason: null,
        };
      } else if (last.tick < service.window.serviceEndTick) {
        const projected = cookSupper(registry, last.tick, last.quantity, service.window.serviceEndTick);
        const cookedOnTime = Math.min(last.quantity, projected.cooked);
        const carryover = last.quantity - cookedOnTime;
        // Conserve fish strictly: only the portion that can finish before closing stays on tonight's fire.
        if (carryover > 0) {
          const kitchenBin = state.fish.bins.find((b) => b.id === 'kitchen');
          if (kitchenBin) kitchenBin.units = Math.max(0, kitchenBin.units - carryover);
          if (cookedOnTime === 0) state.fireStart = null;
        }
        service.delivery = {
          status: cookedOnTime === last.quantity ? 'on_time' : 'late',
          source,
          carrierActor: last.worker,
          carrierLabel,
          receiptId,
          jobId: last.job,
          wageBronze: last.wage,
          deliveredTick: last.tick,
          deliveredQuantity: last.quantity,
          cookedOnTime,
          carryoverTomorrow: carryover,
          shortfallUnits: carryover,
          reason: cookedOnTime === last.quantity ? null : 'arrived after hearth cutoff',
        };
        if (carryover > 0) {
          service.nextDayReplenishmentNote =
            `${carryover} late fish held on agreed terms for tomorrow’s supper; tomorrow needs ${Math.max(0, 3 - carryover)} fewer raw fish.`;
        }
      } else {
        // Arrived after supper closed: conserve all delivered fish into tomorrow's stock.
        const kitchenBin = state.fish.bins.find((b) => b.id === 'kitchen');
        if (kitchenBin) kitchenBin.units = Math.max(0, kitchenBin.units - last.quantity);
        state.fireStart = null;
        service.delivery = {
          status: 'late',
          source,
          carrierActor: last.worker,
          carrierLabel,
          receiptId,
          jobId: last.job,
          wageBronze: last.wage,
          deliveredTick: last.tick,
          deliveredQuantity: last.quantity,
          cookedOnTime: 0,
          carryoverTomorrow: last.quantity,
          shortfallUnits: last.quantity,
          reason: 'arrived after supper closed',
        };
        service.nextDayReplenishmentNote =
          `All ${last.quantity} late fish held on agreed terms as tomorrow’s opening stock.`;
      }
    }
  }

  // 3. Handle partial-batch late cooking completion cleanly without losing or duplicating fish.
  if (state.fireStart !== null) {
    const kitchenBin = state.fish.bins.find((b) => b.id === 'kitchen');
    const rawUnits = kitchenBin?.units ?? 0;
    if (rawUnits > 0 && rawUnits < 3) {
      const cooked = cookSupper(registry, state.fireStart, rawUnits, tick);
      if (cooked.cooked >= rawUnits) {
        kitchenBin!.units = 0;
        state.cooked += rawUnits;
        state.fireStart = null;
        service.pantry.lastCookedTick = tick;
      }
    }
  } else if (state.cooked > 0 && service.pantry.lastCookedTick === null) {
    service.pantry.lastCookedTick = tick;
  }

  // 4. Detect missed delivery when road/bin blocked or service started without catch.
  if (service.delivery.status === 'pending') {
    const blocked = state.fish.bins.some((b) => b.blocked);
    const job = state.fish.jobs[0];
    const returningPastCutoff = job?.phase === 'returning' && tick >= service.window.cutoffTick;
    const missedServiceStart = tick >= service.window.serviceStartTick && state.fireStart === null && state.cooked === 0;
    if (blocked || returningPastCutoff || missedServiceStart) {
      const reason = blocked
        ? 'road closed'
        : returningPastCutoff
          ? 'delivery interrupted and returned'
          : 'no carrier delivered before service';
      service.delivery.status = 'missed';
      service.delivery.shortfallUnits = 3;
      service.delivery.reason = reason;
      service.nextDayReplenishmentNote =
        `Tonight’s 3-fish delivery was missed (${reason}); post tomorrow’s order early with a substitute carrier.`;
    }
  }
}

export interface ServiceCommandBase {
  town: string;
  revision: number;
  tick: number;
  requestId?: string;
}

export interface SeatGuestCommand extends ServiceCommandBase {
  seatId: string;
  guestKind: 'npc' | 'player';
  guestId: string;
  guestLabel?: string;
  atSeat: boolean;
}

export interface ServeGuestCommand extends ServiceCommandBase {
  seatId: string;
  serverActor: string;
  serverLabel?: string;
  atService: boolean;
  preferredDish?: InnDish;
  withTea?: boolean;
}

export interface EatGuestCommand extends ServiceCommandBase {
  seatId: string;
  guestId: string;
  atSeat: boolean;
  ticks: number;
}

export interface PayGuestCommand extends ServiceCommandBase {
  seatId: string;
  payerKind: 'npc' | 'player';
  payerId: string;
  payerLabel?: string;
  atSeat: boolean;
  debitPlayerBronze?: (bronze: number) => void;
}

export interface LeaveTableCommand extends ServiceCommandBase {
  seatId: string;
  guestId: string;
  turnAwayReason?: 'delivery_missed' | 'out_of_stock' | 'kitchen_closed';
}

export interface CleanTableCommand extends ServiceCommandBase {
  seatId: string;
  cleanerActor: string;
  atTable: boolean;
  payGratuityBronze?: number;
}

function beginServiceCommand(
  registry: ContentRegistry,
  input: InnState,
  cmd: ServiceCommandBase,
  digestPayload: Record<string, unknown>,
): { duplicate: true; state: InnState } | { duplicate: false; state: InnState; service: InnServiceState } {
  requireRule(cmd.town === input.fish.town, 'Wrong town');
  requireRule(Number.isSafeInteger(cmd.tick) && cmd.tick >= 0, 'Invalid tick');

  if (cmd.requestId && input.service) {
    const digest = JSON.stringify(digestPayload, Object.keys(digestPayload).sort());
    const prior = input.service.requests.find((r) => r.id === cmd.requestId);
    if (prior) {
      requireRule(prior.digest === digest, 'request ID reused');
      return { duplicate: true, state: input };
    }
  }

  requireRule(
    input.revision === cmd.revision && Number.isSafeInteger(cmd.revision + 1),
    'Order changed. Check the board.',
  );
  const state: InnState = JSON.parse(JSON.stringify(input));
  state.revision++;
  requireRule(state.service, 'Evening supper service is not open');
  syncInnService(registry, state, cmd.tick);
  if (cmd.requestId) {
    const digest = JSON.stringify(digestPayload, Object.keys(digestPayload).sort());
    state.service.requests.push({ id: cmd.requestId, digest });
    trimServiceLogs(state.service);
  }
  return { duplicate: false, state, service: state.service };
}

function findSeat(service: InnServiceState, seatId: string): InnSeat {
  const seat = service.seats.find((s) => s.seatId === seatId);
  requireRule(seat, 'Unknown dining seat');
  return seat;
}

/** Open evening service via an explicit versioned command. */
export function openEveningServiceCommand(
  registry: ContentRegistry,
  input: InnState,
  cmd: ServiceCommandBase & OpenEveningOptions,
): { state: InnState; service: InnServiceState } {
  requireRule(cmd.town === input.fish.town, 'Wrong town');
  requireRule(Number.isSafeInteger(cmd.tick) && cmd.tick >= 0, 'Invalid tick');
  requireRule(
    input.revision === cmd.revision && Number.isSafeInteger(cmd.revision + 1),
    'Order changed. Check the board.',
  );
  const state: InnState = JSON.parse(JSON.stringify(input));
  state.revision++;
  const service = initEveningService(registry, state, cmd.tick, cmd);
  return { state, service };
}

/** Seat a physically attending guest (player or NPC) at an open supper seat. */
export function seatGuest(registry: ContentRegistry, input: InnState, cmd: SeatGuestCommand): { state: InnState } {
  const started = beginServiceCommand(registry, input, cmd, {
    op: 'seat',
    seatId: cmd.seatId,
    guestKind: cmd.guestKind,
    guestId: cmd.guestId,
  });
  if (started.duplicate) return { state: started.state };
  const { state, service } = started;

  requireRule(cmd.atSeat, 'Go to the dining table to take a seat');
  requireRule(cmd.guestId.trim(), 'Missing guest identity');
  const seat = findSeat(service, cmd.seatId);
  requireRule(seat.phase === 'booked' || seat.phase === 'cleared', 'Seat is not available');
  requireRule(
    !service.seats.some(
      (s) =>
        s.guestId === cmd.guestId &&
        s.guestKind === cmd.guestKind &&
        ['seated', 'served', 'eating', 'paid'].includes(s.phase),
    ),
    'Guest already seated at another table',
  );

  seat.phase = 'seated';
  seat.guestKind = cmd.guestKind;
  seat.guestId = cmd.guestId;
  seat.guestLabel = resolveGuestLabel(registry, cmd.guestKind, cmd.guestId, cmd.guestLabel);
  seat.seatedTick = cmd.tick;
  seat.dish = null;
  seat.drink = null;
  seat.priceBronze = 0;
  seat.drinkBronze = 0;
  seat.servedTick = null;
  seat.servedBy = null;
  seat.eatTicks = 0;
  seat.eatRequiredTicks = service.eatRequiredTicks;
  seat.paidTick = null;
  seat.paymentId = null;
  seat.departedTick = null;
  seat.clearedTick = null;
  seat.turnedAwayReason = null;
  seat.provenance = null;

  return { state };
}

function consumeFiniteDish(
  registry: ContentRegistry,
  state: InnState,
  service: InnServiceState,
  tick: number,
  preferred: InnDish | undefined,
  serverActor: string,
  serverLabel: string,
): { dish: InnDish; priceBronze: number; provenance: InnMealProvenance } {
  const stock = pantryStockSnapshot(state);
  const order: InnDish[] = preferred
    ? [preferred, ...(['cooked_fish', 'pantry_lunch', 'turnip_staple'] as const).filter((d) => d !== preferred)]
    : ['cooked_fish', 'pantry_lunch', 'turnip_staple'];

  for (const candidate of order) {
    if (candidate === 'cooked_fish' && totalFishReady(service, state.cooked) > 0) {
      const priceBronze = dishPriceBronze('cooked_fish', stock, service);
      let sourceKind: InnMealProvenance['sourceKind'];
      let sourceReceiptId: string;
      let carrierActor: string | null = null;
      let carrierLabel: string | null = null;
      let carrierWageBronze = 0;
      let cookedTick: number | null = service.pantry.lastCookedTick;

      if (service.pantry.carryoverFromYesterday > 0) {
        service.pantry.carryoverFromYesterday--;
        sourceKind = 'carryover';
        sourceReceiptId = `${service.town}/carryover/day-${Math.max(0, service.serviceDay - 1)}`;
      } else if (service.pantry.openingReady > 0) {
        service.pantry.openingReady--;
        sourceKind = 'opening_ready';
        sourceReceiptId = `${service.town}/opening-prep/day-${service.serviceDay}`;
      } else {
        state.cooked--;
        state.served++;
        sourceKind = 'fish_delivery';
        sourceReceiptId = service.pantry.lastCookedFishReceiptId ?? `${service.town}/hearth/day-${service.serviceDay}`;
        carrierActor = service.pantry.lastCookedFishCarrierActor;
        carrierLabel = service.pantry.lastCookedFishCarrierLabel;
        carrierWageBronze = service.pantry.lastCookedFishWageBronze;
        cookedTick = service.pantry.lastCookedTick ?? tick;
      }

      return {
        dish: 'cooked_fish',
        priceBronze,
        provenance: {
          dish: 'cooked_fish',
          sourceKind,
          sourceReceiptId,
          carrierActor,
          carrierLabel,
          carrierWageBronze,
          cookedTick,
          servedTick: tick,
          serverActor,
          serverLabel,
        },
      };
    }

    if (candidate === 'pantry_lunch' && stock.pantryLunch > 0) {
      const priceBronze = dishPriceBronze('pantry_lunch', stock, service);
      state.farm = farmProduction(registry).apply(state.farm, tick, {
        town: state.fish.town,
        request: `svc-lunch/${state.revision}`,
        resident: 'farm',
        kind: 'serve',
      });
      state.farm.history = [];
      return {
        dish: 'pantry_lunch',
        priceBronze,
        provenance: {
          dish: 'pantry_lunch',
          sourceKind: 'farm_pantry',
          sourceReceiptId: `${service.town}/farm-pantry/rev-${state.revision}`,
          carrierActor: null,
          carrierLabel: fillNames('{first:npc:willow_resident_farmer}’s farm', registry.definitions),
          carrierWageBronze: 10,
          cookedTick: null,
          servedTick: tick,
          serverActor,
          serverLabel,
        },
      };
    }

    if (candidate === 'turnip_staple' && (state.economy?.provisions?.meal ?? 0) > 0) {
      const provisions = state.economy!.provisions!;
      provisions.meal--;
      provisions.sold++;
      return {
        dish: 'turnip_staple',
        priceBronze: 1,
        provenance: {
          dish: 'turnip_staple',
          sourceKind: 'staple_garden',
          sourceReceiptId: `${service.town}/staple/day-${service.serviceDay}/rev-${state.revision}`,
          carrierActor: null,
          carrierLabel: 'Market garden',
          carrierWageBronze: 0,
          cookedTick: null,
          servedTick: tick,
          serverActor,
          serverLabel,
        },
      };
    }
  }

  throw new Error('Pantry empty — no finite meal portions available');
}

/** Serve a finite, receipt-backed meal onto a seated guest's table setting. */
export function serveGuest(
  registry: ContentRegistry,
  input: InnState,
  cmd: ServeGuestCommand,
): { state: InnState; dish: InnDish; priceBronze: number; drinkBronze: number } {
  const started = beginServiceCommand(registry, input, cmd, {
    op: 'serve',
    seatId: cmd.seatId,
    serverActor: cmd.serverActor,
    preferredDish: cmd.preferredDish ?? null,
    withTea: !!cmd.withTea,
  });
  if (started.duplicate) {
    const existing = findSeat(started.state.service!, cmd.seatId);
    return {
      state: started.state,
      dish: existing.dish ?? 'cooked_fish',
      priceBronze: existing.priceBronze,
      drinkBronze: existing.drinkBronze,
    };
  }
  const { state, service } = started;

  requireRule(cmd.atService, 'Serve meals from the kitchen pass or dining table');
  const seat = findSeat(service, cmd.seatId);
  requireRule(seat.phase === 'seated', 'No seated guest awaiting service at this table');

  const serverLabel = cmd.serverLabel?.trim() || resolveCarrierLabel(registry, cmd.serverActor);
  const served = consumeFiniteDish(
    registry,
    state,
    service,
    cmd.tick,
    cmd.preferredDish,
    cmd.serverActor,
    serverLabel,
  );

  let drinkBronze = 0;
  if (cmd.withTea && (state.tea ?? 0) > 0) {
    drinkBronze = teaPriceBronze(pantryStockSnapshot(state));
    state.tea = (state.tea ?? 0) - 1;
    seat.drink = 'orchard_tea';
    seat.drinkBronze = drinkBronze;
  } else {
    seat.drink = null;
    seat.drinkBronze = 0;
  }

  seat.phase = 'served';
  seat.dish = served.dish;
  seat.priceBronze = served.priceBronze;
  seat.servedTick = cmd.tick;
  seat.servedBy = cmd.serverActor;
  seat.eatTicks = 0;
  seat.provenance = served.provenance;

  return {
    state,
    dish: served.dish,
    priceBronze: served.priceBronze,
    drinkBronze,
  };
}

/** Advance visible attended eating ticks for a served/eating guest at their table. */
export function advanceGuestDining(
  registry: ContentRegistry,
  input: InnState,
  cmd: EatGuestCommand,
): { state: InnState; finished: boolean; eatTicks: number } {
  const started = beginServiceCommand(registry, input, cmd, {
    op: 'eat',
    seatId: cmd.seatId,
    guestId: cmd.guestId,
    ticks: cmd.ticks,
  });
  if (started.duplicate) {
    const seat = findSeat(started.state.service!, cmd.seatId);
    return { state: started.state, finished: seat.eatTicks >= seat.eatRequiredTicks, eatTicks: seat.eatTicks };
  }
  const { state, service } = started;

  requireRule(cmd.atSeat, 'Stay at your dining table while eating');
  requireRule(Number.isSafeInteger(cmd.ticks) && cmd.ticks >= 1 && cmd.ticks <= DEFAULT_EAT_TICKS, 'Invalid eating ticks');
  const seat = findSeat(service, cmd.seatId);
  requireRule(seat.guestId === cmd.guestId, 'Not your dining seat');
  requireRule(seat.phase === 'served' || seat.phase === 'eating', 'No meal on the table to eat');

  seat.phase = 'eating';
  seat.eatTicks = Math.min(seat.eatRequiredTicks, seat.eatTicks + cmd.ticks);
  return { state, finished: seat.eatTicks >= seat.eatRequiredTicks, eatTicks: seat.eatTicks };
}

/** Settle a finished meal exactly once through the existing ledger accounts (no double payment). */
export function settleGuestPayment(
  registry: ContentRegistry,
  input: InnState,
  cmd: PayGuestCommand,
): { state: InnState; receipt: InnMealReceipt; chargeBronze: number; restoreCenti: number } {
  const started = beginServiceCommand(registry, input, cmd, {
    op: 'pay',
    seatId: cmd.seatId,
    payerKind: cmd.payerKind,
    payerId: cmd.payerId,
  });
  if (started.duplicate) {
    const seat = findSeat(started.state.service!, cmd.seatId);
    const existing = started.state.service!.pantry.servedReceipts.find((r) => r.receiptId === seat.paymentId);
    requireRule(existing, 'Missing prior payment receipt');
    return { state: started.state, receipt: existing, chargeBronze: 0, restoreCenti: 0 };
  }
  const { state, service } = started;

  requireRule(cmd.atSeat, 'Settle your supper tab at the table');
  const seat = findSeat(service, cmd.seatId);
  requireRule(seat.guestId === cmd.payerId && seat.guestKind === cmd.payerKind, 'Not your supper tab');
  requireRule(seat.phase === 'eating' && seat.eatTicks >= seat.eatRequiredTicks, 'Finish eating before settling payment');
  requireRule(seat.dish && seat.provenance && seat.servedTick !== null, 'No served meal to pay for');

  const paymentId = `${service.town}/day/${service.serviceDay}/seat/${seat.seatId}/served/${seat.servedTick}`;
  requireRule(
    !service.pantry.settledPaymentIds.includes(paymentId) && seat.paidTick === null,
    'Supper already paid',
  );

  const mealBronze = seat.priceBronze;
  const drinkBronze = seat.drinkBronze;
  const totalBronze = mealBronze + drinkBronze;
  requireRule(Number.isSafeInteger(totalBronze) && totalBronze > 0, 'Invalid meal price');

  const innAccount = state.fish.accounts[0]!;
  const farmBudget = state.farm.ledger.accounts[0]!;
  const farmOwner = state.farm.ledger.accounts.find((a) => a.id === 'farm')!;

  let chargeBronze = 0;
  if (cmd.payerKind === 'npc') {
    activateEconomy(state);
    const h = household(state.economy!, cmd.payerId);
    requireRule(h.bronze >= totalBronze, 'Household cannot afford supper');
    if (seat.dish === 'pantry_lunch') {
      const innShare = Math.min(10, mealBronze);
      const farmShare = mealBronze - innShare;
      if (innShare > 0) transfer(h, farmBudget, innShare);
      if (farmShare > 0) transfer(h, farmOwner, farmShare);
    } else {
      transfer(h, innAccount, mealBronze);
    }
    if (drinkBronze > 0) transfer(h, innAccount, drinkBronze);
    h.spent += totalBronze;
    h.meals++;
    if (seat.drink) h.drinks = (h.drinks ?? 0) + 1;
    h.lastConsumption = cmd.tick;
  } else {
    // Player wallet debit happens atomically with inn ledger credit in the caller's transaction.
    cmd.debitPlayerBronze?.(totalBronze);
    if (seat.dish === 'pantry_lunch') {
      const innShare = Math.min(10, mealBronze);
      const farmShare = mealBronze - innShare;
      farmBudget.bronze += innShare;
      farmOwner.bronze += farmShare;
    } else {
      innAccount.bronze += mealBronze;
    }
    innAccount.bronze += drinkBronze;
    chargeBronze = totalBronze;
  }

  const foodItemId = seat.dish === 'turnip_staple' ? 'item:turnip' : `item:${seat.dish}`;
  const restoreCenti = registry.items.get(foodItemId)?.food?.restoreCenti ?? 600;

  const receipt: InnMealReceipt = {
    receiptId: paymentId,
    seatId: seat.seatId,
    serviceDay: service.serviceDay,
    dish: seat.dish,
    drink: seat.drink,
    priceBronze: mealBronze,
    drinkBronze,
    totalBronze,
    payerKind: cmd.payerKind,
    payerId: cmd.payerId,
    payerLabel: cmd.payerLabel?.trim() || seat.guestLabel || resolveGuestLabel(registry, cmd.payerKind, cmd.payerId),
    paidTick: cmd.tick,
    clearedTick: null,
    provenance: { ...seat.provenance },
  };

  service.pantry.settledPaymentIds.push(paymentId);
  service.pantry.servedReceipts.push(receipt);
  trimServiceLogs(service);

  seat.phase = 'paid';
  seat.paidTick = cmd.tick;
  seat.paymentId = paymentId;

  return { state, receipt, chargeBronze, restoreCenti };
}

/** Guest departs after paying (leaving dirty dishes) or leaves turned away if unserved. */
export function leaveTable(
  registry: ContentRegistry,
  input: InnState,
  cmd: LeaveTableCommand,
): { state: InnState; phase: 'dirty' | 'turned_away' } {
  const started = beginServiceCommand(registry, input, cmd, {
    op: 'leave',
    seatId: cmd.seatId,
    guestId: cmd.guestId,
    turnAwayReason: cmd.turnAwayReason ?? null,
  });
  if (started.duplicate) {
    const seat = findSeat(started.state.service!, cmd.seatId);
    return { state: started.state, phase: seat.phase === 'turned_away' ? 'turned_away' : 'dirty' };
  }
  const { state, service } = started;

  const seat = findSeat(service, cmd.seatId);
  requireRule(seat.guestId === cmd.guestId, 'Not your dining seat');
  if (seat.phase === 'paid') {
    seat.phase = 'dirty';
    seat.departedTick = cmd.tick;
    seat.guestId = null;
    seat.guestKind = null;
    return { state, phase: 'dirty' };
  }
  requireRule(seat.phase === 'seated', 'Finish and settle your meal before leaving');
  seat.phase = 'turned_away';
  seat.departedTick = cmd.tick;
  seat.turnedAwayReason =
    cmd.turnAwayReason ?? (service.delivery.status === 'missed' ? 'delivery_missed' : 'out_of_stock');
  seat.guestId = null;
  seat.guestKind = null;
  service.nextDayReplenishmentNote =
    `Unfulfilled supper booking (${seat.turnedAwayReason.replaceAll('_', ' ')}); increase tomorrow’s opening prep and post delivery early.`;
  return { state, phase: 'turned_away' };
}

/** Clear dirty dishes from a departed guest's table, freeing the place setting. */
export function cleanTable(
  registry: ContentRegistry,
  input: InnState,
  cmd: CleanTableCommand,
): { state: InnState; pay: number } {
  const started = beginServiceCommand(registry, input, cmd, {
    op: 'clean',
    seatId: cmd.seatId,
    cleanerActor: cmd.cleanerActor,
    payGratuityBronze: cmd.payGratuityBronze ?? 0,
  });
  if (started.duplicate) return { state: started.state, pay: 0 };
  const { state, service } = started;

  requireRule(cmd.atTable, 'Move beside the dirty table to clear dishes');
  const seat = findSeat(service, cmd.seatId);
  requireRule(seat.phase === 'dirty', 'Table does not need clearing');

  let pay = 0;
  const gratuity = cmd.payGratuityBronze ?? 0;
  if (gratuity > 0) {
    requireRule(Number.isSafeInteger(gratuity) && gratuity <= 5, 'Invalid cleanup gratuity');
    if (spendable(state.fish, 'inn') >= gratuity) {
      state.fish.accounts[0]!.bronze -= gratuity;
      pay = gratuity;
    }
  }

  const receipt = seat.paymentId
    ? service.pantry.servedReceipts.find((r) => r.receiptId === seat.paymentId)
    : undefined;
  if (receipt) receipt.clearedTick = cmd.tick;

  seat.phase = 'cleared';
  seat.clearedTick = cmd.tick;
  seat.dish = null;
  seat.drink = null;
  seat.priceBronze = 0;
  seat.drinkBronze = 0;
  seat.eatTicks = 0;
  seat.provenance = null;
  seat.guestLabel = null;
  seat.servedBy = null;

  return { state, pay };
}

export interface NpcSupperGuestAttendance {
  seatId: string;
  household: string;
  guestLabel?: string;
  presentAtTable: boolean;
  withTea?: boolean;
}

export interface NpcSupperAttendance {
  staffAtKitchen: boolean;
  staffAtDining: boolean;
  staffActor?: string;
  staffLabel?: string;
  guests: readonly NpcSupperGuestAttendance[];
  eatTicksPerStep?: number;
}

/**
 * Authoritative NPC-only or hybrid supper step driven purely by actual observed attendance.
 * Advances seated -> served -> eating -> paid -> dirty -> cleared without player intervention.
 */
export function stepNpcSupperService(
  registry: ContentRegistry,
  input: InnState,
  tick: number,
  attendance: NpcSupperAttendance,
): { state: InnState; events: string[] } {
  requireRule(input.service, 'Evening supper service is not open');
  let state: InnState = JSON.parse(JSON.stringify(input));
  syncInnService(registry, state, tick);
  const events: string[] = [];
  const staffActor = attendance.staffActor ?? 'resident/npc:willow_cook';
  const staffLabel = attendance.staffLabel ?? fillNames('{first:npc:willow_cook}', registry.definitions);
  const eatStep = Math.max(1, Math.min(DEFAULT_EAT_TICKS, attendance.eatTicksPerStep ?? 20));

  for (const guest of attendance.guests) {
    const seat = state.service!.seats.find((s) => s.seatId === guest.seatId);
    if (!seat) continue;

    if (seat.phase === 'booked' && guest.presentAtTable) {
      state = seatGuest(registry, state, {
        town: state.fish.town,
        revision: state.revision,
        tick,
        seatId: seat.seatId,
        guestKind: 'npc',
        guestId: guest.household,
        ...(guest.guestLabel !== undefined ? { guestLabel: guest.guestLabel } : {}),
        atSeat: true,
      }).state;
      events.push(`seated:${seat.seatId}:${guest.household}`);
    } else if (seat.phase === 'seated' && seat.guestId === guest.household && guest.presentAtTable) {
      if (!attendance.staffAtKitchen && !attendance.staffAtDining) continue;
      const stock = pantryStockSnapshot(state);
      const hasFiniteMeal =
        totalFishReady(state.service!, stock.cookedFish) > 0 || stock.pantryLunch > 0 || stock.stapleMeal > 0;
      if (hasFiniteMeal) {
        const res = serveGuest(registry, state, {
          town: state.fish.town,
          revision: state.revision,
          tick,
          seatId: seat.seatId,
          serverActor: staffActor,
          serverLabel: staffLabel,
          atService: true,
          ...(guest.withTea !== undefined ? { withTea: guest.withTea } : {}),
        });
        state = res.state;
        events.push(`served:${seat.seatId}:${res.dish}`);
      } else if (
        state.service!.delivery.status === 'missed' ||
        tick >= state.service!.window.serviceEndTick
      ) {
        state = leaveTable(registry, state, {
          town: state.fish.town,
          revision: state.revision,
          tick,
          seatId: seat.seatId,
          guestId: guest.household,
          turnAwayReason:
            state.service!.delivery.status === 'missed' ? 'delivery_missed' : 'out_of_stock',
        }).state;
        events.push(`turned_away:${seat.seatId}`);
      }
    } else if (
      (seat.phase === 'served' || seat.phase === 'eating') &&
      seat.guestId === guest.household &&
      guest.presentAtTable
    ) {
      if (seat.eatTicks < seat.eatRequiredTicks) {
        const res = advanceGuestDining(registry, state, {
          town: state.fish.town,
          revision: state.revision,
          tick,
          seatId: seat.seatId,
          guestId: guest.household,
          atSeat: true,
          ticks: eatStep,
        });
        state = res.state;
        events.push(`eating:${seat.seatId}:${res.eatTicks}`);
      } else {
        const paid = settleGuestPayment(registry, state, {
          town: state.fish.town,
          revision: state.revision,
          tick,
          seatId: seat.seatId,
          payerKind: 'npc',
          payerId: guest.household,
          atSeat: true,
        });
        state = paid.state;
        events.push(`paid:${seat.seatId}:${paid.receipt.totalBronze}`);
      }
    } else if (seat.phase === 'paid' && seat.guestId === guest.household) {
      state = leaveTable(registry, state, {
        town: state.fish.town,
        revision: state.revision,
        tick,
        seatId: seat.seatId,
        guestId: guest.household,
      }).state;
      events.push(`left:${seat.seatId}`);
    }
  }

  if (attendance.staffAtDining) {
    for (const seat of [...state.service!.seats]) {
      if (seat.phase !== 'dirty') continue;
      state = cleanTable(registry, state, {
        town: state.fish.town,
        revision: state.revision,
        tick,
        seatId: seat.seatId,
        cleanerActor: staffActor,
        atTable: true,
      }).state;
      events.push(`cleaned:${seat.seatId}`);
    }
  }

  return { state, events };
}

/** Build the viewer-safe structured projection for menus, dialogue, and in-world rendering. */
export function buildInnServiceProjection(
  state: InnState,
  viewerId: string | null = null,
  names: NamedDefinitions = NO_NAMES,
): InnServiceProjection | null {
  if (!state.service) return null;
  return projectInnService(state.service, pantryStockSnapshot(state), state.revision, viewerId, names);
}

/** Human-readable summary + structured marker appended to innBoard only when evening service is active. */
export function innServiceBoardSuffix(state: InnState, viewerId: string, names: NamedDefinitions = NO_NAMES): string {
  const projection = buildInnServiceProjection(state, viewerId, names);
  if (!projection) return '';
  const summary =
    `${projection.innName} supper · ${projection.menu.headline} · ` +
    `${projection.counts.mealsServed}/${projection.targetBookings} served · ` +
    `${projection.pantry.fishReady} fish ready · ${projection.counts.dirty} dirty`;
  return summary + encodeInnServiceNotice(projection);
}

export interface InnServiceActionResult {
  state: InnState;
  pay: number;
  chargeBronze: number;
  restoreCenti: number;
}

/**
 * Handle `service/...` verbs routed through runInn(registry, input, revision, action, ctx).
 * Supports player customer seating, serving, eating, paying, leaving, and table cleanup.
 */
export function runInnServiceAction(
  registry: ContentRegistry,
  input: InnState,
  revision: number,
  action: string,
  ctx: InnContext,
): InnServiceActionResult {
  const parts = action.split('/');
  const verb = parts[1];
  const seatId = parts[2] ?? '';
  const extra = parts[3];
  const pos = attendancePositionFor(ctx.at);
  const serviceAt: InnServiceAttendance =
    ctx.atService ??
    (pos
      ? innServiceAttendance(registry, pos, input.service)
      : (site) => (site === 'kitchen' || site === 'counter' ? ctx.at('kitchen') : ctx.at('kitchen')));

  switch (verb) {
    case 'open': {
      requireRule(serviceAt('kitchen') || serviceAt('counter') || serviceAt('dining'), 'Visit the inn to open supper service');
      requireRule(!input.service, 'Service has already opened');
      const { state } = openEveningServiceCommand(registry, input, {
        town: input.fish.town,
        revision,
        tick: ctx.tick,
      });
      return { state, pay: 0, chargeBronze: 0, restoreCenti: 0 };
    }
    case 'seat': {
      requireRule(seatId, 'Choose a supper seat');
      const { state } = seatGuest(registry, input, {
        town: input.fish.town,
        revision,
        tick: ctx.tick,
        seatId,
        guestKind: 'player',
        guestId: ctx.actor,
        atSeat: serviceAt(`seat:${seatId}`) || serviceAt('dining'),
        ...(ctx.requestId !== undefined ? { requestId: ctx.requestId } : {}),
      });
      return { state, pay: 0, chargeBronze: 0, restoreCenti: 0 };
    }
    case 'serve': {
      requireRule(seatId, 'Choose a seated guest to serve');
      const dish =
        extra === 'cooked_fish' || extra === 'pantry_lunch' || extra === 'turnip_staple'
          ? extra
          : undefined;
      const withTea = extra === 'tea' || parts[4] === 'tea';
      const { state } = serveGuest(registry, input, {
        town: input.fish.town,
        revision,
        tick: ctx.tick,
        seatId,
        serverActor: `porter/${ctx.actor}`,
        atService: serviceAt('kitchen') || serviceAt('counter') || serviceAt(`seat:${seatId}`),
        ...(dish !== undefined ? { preferredDish: dish } : {}),
        ...(withTea ? { withTea: true } : {}),
        ...(ctx.requestId !== undefined ? { requestId: ctx.requestId } : {}),
      });
      return { state, pay: 0, chargeBronze: 0, restoreCenti: 0 };
    }
    case 'eat': {
      requireRule(seatId, 'Choose your supper seat');
      const ticks = extra ? Number.parseInt(extra, 10) : DEFAULT_EAT_TICKS;
      const { state } = advanceGuestDining(registry, input, {
        town: input.fish.town,
        revision,
        tick: ctx.tick,
        seatId,
        guestId: ctx.actor,
        atSeat: serviceAt(`seat:${seatId}`) || serviceAt('dining'),
        ticks: Number.isSafeInteger(ticks) && ticks > 0 ? Math.min(DEFAULT_EAT_TICKS, ticks) : DEFAULT_EAT_TICKS,
        ...(ctx.requestId !== undefined ? { requestId: ctx.requestId } : {}),
      });
      return { state, pay: 0, chargeBronze: 0, restoreCenti: 0 };
    }
    case 'pay': {
      requireRule(seatId, 'Choose your supper seat');
      const res = settleGuestPayment(registry, input, {
        town: input.fish.town,
        revision,
        tick: ctx.tick,
        seatId,
        payerKind: 'player',
        payerId: ctx.actor,
        atSeat: serviceAt(`seat:${seatId}`) || serviceAt('dining') || serviceAt('counter'),
        ...(ctx.debitBronze !== undefined ? { debitPlayerBronze: ctx.debitBronze } : {}),
        ...(ctx.requestId !== undefined ? { requestId: ctx.requestId } : {}),
      });
      return { state: res.state, pay: 0, chargeBronze: res.chargeBronze, restoreCenti: res.restoreCenti };
    }
    case 'leave': {
      requireRule(seatId, 'Choose your supper seat');
      const reason =
        extra === 'delivery_missed' || extra === 'out_of_stock' || extra === 'kitchen_closed'
          ? extra
          : undefined;
      requireRule(serviceAt(`seat:${seatId}`) || serviceAt('dining'), 'Return to your table');
      const { state } = leaveTable(registry, input, {
        town: input.fish.town,
        revision,
        tick: ctx.tick,
        seatId,
        guestId: ctx.actor,
        ...(reason !== undefined ? { turnAwayReason: reason } : {}),
        ...(ctx.requestId !== undefined ? { requestId: ctx.requestId } : {}),
      });
      return { state, pay: 0, chargeBronze: 0, restoreCenti: 0 };
    }
    case 'clean': {
      requireRule(seatId, 'Choose a table to clear');
      const res = cleanTable(registry, input, {
        town: input.fish.town,
        revision,
        tick: ctx.tick,
        seatId,
        cleanerActor: `porter/${ctx.actor}`,
        atTable: serviceAt(`seat:${seatId}`) || serviceAt('dining'),
        payGratuityBronze: 2,
        ...(ctx.requestId !== undefined ? { requestId: ctx.requestId } : {}),
      });
      return { state: res.state, pay: res.pay, chargeBronze: 0, restoreCenti: 0 };
    }
    default:
      throw new Error('Unknown service action');
  }
}

export { explainMealProvenance };
