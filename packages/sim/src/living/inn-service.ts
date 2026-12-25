import { fillNamesIn, NO_NAMES, type NamedDefinitions } from '../content/name-references.js';
import type { HearthInterior } from '../hearth-interiors.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../time.js';
import { marketPrice } from './economy.js';

export type InnDish = 'cooked_fish' | 'pantry_lunch' | 'turnip_staple';
export type InnDrink = 'orchard_tea';
export type InnMealKind = 'breakfast' | 'midday' | 'supper';
export const INN_MEALS: readonly InnMealKind[] = ['breakfast', 'midday', 'supper'] as const;
export type InnMealSlot = 0 | 1 | 2;
export type InnSeatPhase =
  | 'booked'
  | 'seated'
  | 'served'
  | 'eating'
  | 'paid'
  | 'dirty'
  | 'cleared'
  | 'turned_away';
export type InnDeliveryTiming = 'pending' | 'on_time' | 'late' | 'missed';
export type InnDeliverySource = 'none' | 'player' | 'npc_only';
export type InnMenuStatus = 'full_fish' | 'partial_alternate' | 'alternate_only' | 'shortfall';
export type InnMood = 'content' | 'busy' | 'strained' | 'worried';

export interface InnServiceWindow {
  openTick: number;
  cutoffTick: number;
  serviceStartTick: number;
  serviceEndTick: number;
}

export interface InnDeliveryStatus {
  status: InnDeliveryTiming;
  source: InnDeliverySource;
  carrierActor: string | null;
  carrierLabel: string | null;
  receiptId: string | null;
  jobId: string | null;
  wageBronze: number;
  deliveredTick: number | null;
  deliveredQuantity: number;
  cookedOnTime: number;
  carryoverTomorrow: number;
  shortfallUnits: number;
  reason: string | null;
}

export interface InnMealProvenance {
  dish: InnDish;
  sourceKind: 'opening_ready' | 'opening_inbound' | 'carryover' | 'fish_delivery' | 'farm_pantry' | 'staple_garden';
  sourceReceiptId: string;
  carrierActor: string | null;
  carrierLabel: string | null;
  carrierWageBronze: number;
  cookedTick: number | null;
  servedTick: number;
  serverActor: string;
  serverLabel: string;
}

export interface InnMealReceipt {
  receiptId: string;
  seatId: string;
  serviceDay: number;
  dish: InnDish;
  drink: InnDrink | null;
  priceBronze: number;
  drinkBronze: number;
  totalBronze: number;
  payerKind: 'npc' | 'player';
  payerId: string;
  payerLabel: string;
  paidTick: number;
  clearedTick: number | null;
  provenance: InnMealProvenance;
}

export interface InnSeatLayout {
  seatId: string;
  tableId: string;
  tableTileX: number;
  tableTileY: number;
  seatTileX: number;
  seatTileY: number;
  plateOffsetPx: readonly [number, number];
}

export interface InnSeat extends InnSeatLayout {
  phase: InnSeatPhase;
  guestKind: 'npc' | 'player' | null;
  guestId: string | null;
  guestLabel: string | null;
  bookedAtTick: number;
  seatedTick: number | null;
  dish: InnDish | null;
  drink: InnDrink | null;
  priceBronze: number;
  drinkBronze: number;
  servedTick: number | null;
  servedBy: string | null;
  eatTicks: number;
  eatRequiredTicks: number;
  paidTick: number | null;
  paymentId: string | null;
  departedTick: number | null;
  clearedTick: number | null;
  turnedAwayReason: string | null;
  provenance: InnMealProvenance | null;
}

export interface InnPantryTracker {
  openingReady: number;
  openingInbound: number;
  openingInboundReadyTick: number | null;
  carryoverFromYesterday: number;
  lastObservedReceiptId: string | null;
  lastCookedFishReceiptId: string | null;
  lastCookedFishCarrierActor: string | null;
  lastCookedFishCarrierLabel: string | null;
  lastCookedFishWageBronze: number;
  lastCookedTick: number | null;
  servedReceipts: InnMealReceipt[];
  settledPaymentIds: string[];
}

export interface InnServiceState {
  version: 1;
  town: string;
  innName: string;
  spaceId: number;
  serviceDay: number;
  /** 0 = breakfast, 1 = midday, 2 = supper. Omitted on pre-World-D4 snapshots (treated as 2 / supper). */
  mealSlot?: InnMealSlot;
  meal?: InnMealKind;
  targetBookings: number;
  eatRequiredTicks: number;
  kitchenPass: { tileX: number; tileY: number };
  hearth: { tileX: number; tileY: number } | null;
  counter: { tileX: number; tileY: number };
  window: InnServiceWindow;
  delivery: InnDeliveryStatus;
  pantry: InnPantryTracker;
  seats: InnSeat[];
  nextDayReplenishmentNote: string | null;
  requests: { id: string; digest: string }[];
}

export interface InnPantryStockSnapshot {
  cookedFish: number;
  rawFishAtKitchen: number;
  rawFishAtLanding: number;
  fireLit: boolean;
  pantryLunch: number;
  stapleMeal: number;
  orchardTea: number;
  innBronze: number;
}

export interface InnMenuEntry {
  dish: InnDish | InnDrink;
  label: string;
  kind: 'main' | 'alternate' | 'emergency' | 'drink';
  sprite: string;
  available: number;
  priceBronze: number;
  status: 'available' | 'cooking' | 'sold_out' | 'substituted';
  note: string;
}

export interface InnMenuProjection {
  status: InnMenuStatus;
  headline: string;
  consequence: string;
  carryoverNote: string | null;
  nextDayNote: string | null;
  dishes: InnMenuEntry[];
}

export interface InnDialogueLine {
  speakerId: string;
  speakerName: string;
  mood: InnMood;
  line: string;
}

export interface InnSeatProjection {
  seatId: string;
  tableId: string;
  tableTileX: number;
  tableTileY: number;
  seatTileX: number;
  seatTileY: number;
  plateOffsetPx: readonly [number, number];
  phase: InnSeatPhase;
  guestKind: 'npc' | 'player' | null;
  guestLabel: string | null;
  isViewer: boolean;
  dish: InnDish | null;
  drink: InnDrink | null;
  priceBronze: number;
  drinkBronze: number;
  eatProgress: number;
  turnedAwayReason: string | null;
  provenanceSummary: string | null;
}

export interface InnServiceProjection {
  version: 1;
  revision: number;
  town: string;
  innName: string;
  spaceId: number;
  serviceDay: number;
  mealSlot?: InnMealSlot;
  meal?: InnMealKind;
  targetBookings: number;
  kitchenPass: { tileX: number; tileY: number };
  hearth: { tileX: number; tileY: number } | null;
  counter: { tileX: number; tileY: number };
  window: InnServiceWindow;
  delivery: {
    status: InnDeliveryTiming;
    source: InnDeliverySource;
    carrierLabel: string | null;
    deliveredQuantity: number;
    cookedOnTime: number;
    carryoverTomorrow: number;
    shortfallUnits: number;
    reason: string | null;
  };
  pantry: {
    fishReady: number;
    fishInbound: number;
    fishCooking: boolean;
    pantryLunch: number;
    stapleMeal: number;
    orchardTea: number;
    carryoverFromYesterday: number;
  };
  counts: {
    booked: number;
    seated: number;
    served: number;
    eating: number;
    paid: number;
    dirty: number;
    cleared: number;
    turnedAway: number;
    mealsServed: number;
  };
  nellMood: InnMood;
  menu: InnMenuProjection;
  dialogue: InnDialogueLine[];
  seats: InnSeatProjection[];
  recentReceipts: {
    receiptId: string;
    seatId: string;
    dish: InnDish;
    totalBronze: number;
    explanation: string;
  }[];
}

export const innServiceMarker = '\n[Inn service v1] ';
export const DEFAULT_EAT_TICKS = 60;
export const DEFAULT_SIX_SUPPER_BOOKINGS = 6;
const MAX_HISTORY_REQUESTS = 32;
const MAX_RECEIPTS = 16;
const MAX_SETTLED_PAYMENTS = 64;

const atClockOfDay = (dayStart: number, hour: number, minute = 0) =>
  dayStart + Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY);

const MEAL_SCHEDULE: readonly {
  readonly slot: InnMealSlot;
  readonly meal: InnMealKind;
  readonly open: readonly [number, number];
  readonly cutoff: readonly [number, number];
  readonly start: readonly [number, number];
  readonly end: readonly [number, number];
}[] = [
  { slot: 0, meal: 'breakfast', open: [7, 0], cutoff: [8, 0], start: [8, 30], end: [10, 30] },
  { slot: 1, meal: 'midday', open: [11, 30], cutoff: [12, 30], start: [13, 0], end: [15, 0] },
  { slot: 2, meal: 'supper', open: [16, 0], cutoff: [17, 30], start: [18, 0], end: [21, 0] },
] as const;

export function mealWindowForDay(serviceDay: number, slot: InnMealSlot): InnServiceWindow {
  const dayStart = serviceDay * AUTHORITY_TICKS_PER_DAY;
  const spec = MEAL_SCHEDULE[slot]!;
  return {
    openTick: atClockOfDay(dayStart, spec.open[0], spec.open[1]),
    cutoffTick: atClockOfDay(dayStart, spec.cutoff[0], spec.cutoff[1]),
    serviceStartTick: atClockOfDay(dayStart, spec.start[0], spec.start[1]),
    serviceEndTick: atClockOfDay(dayStart, spec.end[0], spec.end[1]),
  };
}

export function activeMealWindow(calendarTick: number): {
  readonly serviceDay: number;
  readonly mealSlot: InnMealSlot;
  readonly meal: InnMealKind;
  readonly window: InnServiceWindow;
} | null {
  const safe = Math.max(0, Math.floor(calendarTick));
  const serviceDay = Math.floor(safe / AUTHORITY_TICKS_PER_DAY);
  for (const spec of MEAL_SCHEDULE) {
    const window = mealWindowForDay(serviceDay, spec.slot);
    if (safe >= window.openTick && safe < window.serviceEndTick) {
      return { serviceDay, mealSlot: spec.slot, meal: spec.meal, window };
    }
  }
  return null;
}

export function defaultEveningWindow(serviceDay: number): InnServiceWindow {
  return mealWindowForDay(serviceDay, 2);
}

export function innMealTitle(meal?: InnMealKind): string {
  switch (meal) {
    case 'breakfast':
      return 'Breakfast';
    case 'midday':
      return 'Midday Meal';
    default:
      return 'Supper';
  }
}

/** Discover dining seats dynamically from any HearthInterior — no town hard-coding. */
export function discoverInnLayout(interior: HearthInterior, targetBookings = DEFAULT_SIX_SUPPER_BOOKINGS) {
  const diningTables = interior.furniture
    .filter((f) => f.kind.endsWith('_dining_table'))
    .sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX);
  const tables = diningTables.length
    ? diningTables
    : interior.furniture
        .filter((f) => f.kind.endsWith('_writing_table'))
        .sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX);

  const seats: InnSeatLayout[] = [];
  if (tables.length > 0) {
    const perTable = Math.max(1, Math.ceil(targetBookings / tables.length));
    const seatSlots: readonly (readonly [number, number, readonly [number, number]])[] = [
      [-2, 1, [-15, -16]],
      [0, 1, [0, -16]],
      [2, 1, [15, -16]],
      [-1, -1, [-10, -22]],
      [1, -1, [10, -22]],
      [0, -1, [0, -22]],
    ];
    for (let t = 0; t < tables.length && seats.length < targetBookings; t++) {
      const table = tables[t]!;
      const nearbyChairs = interior.furniture
        .filter(
          (f) =>
            /_(chair|stool|bench|armchair)$/.test(f.kind) &&
            Math.abs(f.tileX - table.tileX) <= 3 &&
            Math.abs(f.tileY - table.tileY) <= 2,
        )
        .sort((a, b) => a.tileX - b.tileX || a.tileY - b.tileY);

      for (let s = 0; s < perTable && seats.length < targetBookings; s++) {
        const slot = seatSlots[s % seatSlots.length]!;
        // Everyone gets a real chair when there are enough; otherwise two sit and the rest stand along the front.
        const seated = nearbyChairs.length >= perTable;
        const chair = seated ? nearbyChairs[s] : s === 0 ? nearbyChairs[0] : s === perTable - 1 ? nearbyChairs[1] : undefined;
        seats.push({
          seatId: `table-${t + 1}-seat-${s + 1}`,
          tableId: table.id,
          tableTileX: table.tileX,
          tableTileY: table.tileY,
          seatTileX: chair ? chair.tileX : table.tileX + slot[0],
          seatTileY: chair ? chair.tileY : table.tileY + slot[1],
          plateOffsetPx: seated ? [(chair!.tileX - table.tileX) * 10, chair!.tileY < table.tileY ? -22 : -16] : slot[2],
        });
      }
    }
  } else {
    for (let s = 0; s < targetBookings; s++) {
      seats.push({
        seatId: `counter-seat-${s + 1}`,
        tableId: 'counter',
        tableTileX: interior.service.tileX,
        tableTileY: interior.service.tileY,
        seatTileX: interior.approach.tileX + (s % 3) - 1,
        seatTileY: interior.approach.tileY + Math.floor(s / 3),
        plateOffsetPx: [((s % 3) - 1) * 10, -12],
      });
    }
  }

  const range = interior.furniture.find((f) => /_(?:cooking_)?range$/.test(f.kind));
  const kitchenTable = interior.furniture.find(
    (f) => /_(?:writing|chopping)_table$/.test(f.kind) && range && Math.abs(f.tileX - range.tileX) <= 3 && Math.abs(f.tileY - range.tileY) <= 4,
  );
  const hearth = interior.furniture.find((f) => f.kind.endsWith('_hearth')) ?? null;

  return {
    seats,
    kitchenPass: kitchenTable
      ? { tileX: kitchenTable.tileX, tileY: kitchenTable.tileY }
      : range
        ? { tileX: range.tileX, tileY: range.tileY + 1 }
        : { tileX: interior.service.tileX, tileY: interior.service.tileY },
    hearth: hearth ? { tileX: hearth.tileX, tileY: hearth.tileY } : null,
    counter: { tileX: interior.service.tileX, tileY: interior.service.tileY },
  };
}

export interface CreateInnServiceOptions {
  town: string;
  interior: HearthInterior;
  tick: number;
  mealSlot?: InnMealSlot;
  meal?: InnMealKind;
  targetBookings?: number;
  openingReady?: number;
  openingInbound?: number;
  openingInboundDelayTicks?: number;
  carryoverFromYesterday?: number;
  eatRequiredTicks?: number;
  window?: InnServiceWindow;
}

export function createInnService(options: CreateInnServiceOptions): InnServiceState {
  const {
    town,
    interior,
    tick,
    targetBookings = DEFAULT_SIX_SUPPER_BOOKINGS,
    openingReady = 2,
    openingInbound = 1,
    openingInboundDelayTicks = 200,
    carryoverFromYesterday = 0,
    eatRequiredTicks = DEFAULT_EAT_TICKS,
  } = options;
  if (!town.trim()) throw new Error('Missing inn town');
  if (!Number.isSafeInteger(tick) || tick < 0) throw new Error('Invalid service tick');
  if (!Number.isSafeInteger(targetBookings) || targetBookings < 1 || targetBookings > 12) {
    throw new Error('Invalid supper booking count');
  }
  if (!Number.isSafeInteger(openingReady) || openingReady < 0 || !Number.isSafeInteger(openingInbound) || openingInbound < 0) {
    throw new Error('Invalid opening portions');
  }
  if (!Number.isSafeInteger(carryoverFromYesterday) || carryoverFromYesterday < 0) {
    throw new Error('Invalid carryover stock');
  }
  if (!Number.isSafeInteger(eatRequiredTicks) || eatRequiredTicks < 1) {
    throw new Error('Invalid eating duration');
  }

  const serviceDay = Math.floor(tick / AUTHORITY_TICKS_PER_DAY);
  const mealSlot: InnMealSlot = options.mealSlot ?? 2;
  const meal: InnMealKind = options.meal ?? INN_MEALS[mealSlot]!;
  const window = options.window ?? mealWindowForDay(serviceDay, mealSlot);
  const layout = discoverInnLayout(interior, targetBookings);

  return {
    version: 1,
    town,
    innName: interior.name,
    spaceId: interior.spaceId,
    serviceDay,
    mealSlot,
    meal,
    targetBookings,
    eatRequiredTicks,
    kitchenPass: layout.kitchenPass,
    hearth: layout.hearth,
    counter: layout.counter,
    window: { ...window },
    delivery: {
      status: 'pending',
      source: 'none',
      carrierActor: null,
      carrierLabel: null,
      receiptId: null,
      jobId: null,
      wageBronze: 0,
      deliveredTick: null,
      deliveredQuantity: 0,
      cookedOnTime: 0,
      carryoverTomorrow: 0,
      shortfallUnits: 0,
      reason: null,
    },
    pantry: {
      openingReady,
      openingInbound,
      openingInboundReadyTick: openingInbound > 0 ? tick + openingInboundDelayTicks : null,
      carryoverFromYesterday,
      lastObservedReceiptId: null,
      lastCookedFishReceiptId: null,
      lastCookedFishCarrierActor: null,
      lastCookedFishCarrierLabel: null,
      lastCookedFishWageBronze: 0,
      lastCookedTick: null,
      servedReceipts: [],
      settledPaymentIds: [],
    },
    seats: layout.seats.map((seat) => ({
      ...seat,
      phase: 'booked',
      guestKind: null,
      guestId: null,
      guestLabel: null,
      bookedAtTick: tick,
      seatedTick: null,
      dish: null,
      drink: null,
      priceBronze: 0,
      drinkBronze: 0,
      servedTick: null,
      servedBy: null,
      eatTicks: 0,
      eatRequiredTicks,
      paidTick: null,
      paymentId: null,
      departedTick: null,
      clearedTick: null,
      turnedAwayReason: null,
      provenance: null,
    })),
    nextDayReplenishmentNote: null,
    requests: [],
  };
}

export function trimServiceLogs(service: InnServiceState) {
  if (service.requests.length > MAX_HISTORY_REQUESTS) {
    service.requests = service.requests.slice(-MAX_HISTORY_REQUESTS);
  }
  if (service.pantry.servedReceipts.length > MAX_RECEIPTS) {
    service.pantry.servedReceipts = service.pantry.servedReceipts.slice(-MAX_RECEIPTS);
  }
  if (service.pantry.settledPaymentIds.length > MAX_SETTLED_PAYMENTS) {
    service.pantry.settledPaymentIds = service.pantry.settledPaymentIds.slice(-MAX_SETTLED_PAYMENTS);
  }
}

export function totalFishReady(service: InnServiceState, cookedFishInKitchen: number): number {
  return service.pantry.openingReady + service.pantry.carryoverFromYesterday + cookedFishInKitchen;
}

export function dishPriceBronze(dish: InnDish, stock: InnPantryStockSnapshot, service: InnServiceState): number {
  if (dish === 'cooked_fish') {
    const units = totalFishReady(service, stock.cookedFish);
    return marketPrice(16, Math.min(6, units), 6);
  }
  if (dish === 'pantry_lunch') {
    return marketPrice(24, Math.min(8, stock.pantryLunch), 8);
  }
  return 1;
}

export function teaPriceBronze(stock: InnPantryStockSnapshot): number {
  return marketPrice(4, Math.min(12, stock.orchardTea), 12);
}

export function dishLabel(dish: InnDish): string {
  switch (dish) {
    case 'cooked_fish':
      return 'Roast Harbour Fish';
    case 'pantry_lunch':
      return 'Farm Pantry Lunch';
    case 'turnip_staple':
      return 'Hearth Turnip Broth';
  }
}

export function dishSprite(dish: InnDish | InnDrink): string {
  switch (dish) {
    case 'cooked_fish':
      return 'item_cf_cooked_fish';
    case 'pantry_lunch':
      return 'icon_food_hearty_stew';
    case 'turnip_staple':
      return 'item_cf_crop_turnip';
    case 'orchard_tea':
      return 'icon_cf_effect_orchard_tea';
  }
}

function viewerActorLabel(actorId: string | null, storedLabel: string | null, viewerId: string | null): string | null {
  if (!actorId && !storedLabel) return null;
  if (actorId?.startsWith('porter/')) {
    const hex = actorId.slice('porter/'.length);
    return viewerId && hex === viewerId ? 'you' : 'a travelling porter';
  }
  if (actorId?.startsWith('player/')) {
    const hex = actorId.slice('player/'.length);
    return viewerId && hex === viewerId ? 'you' : 'a guest';
  }
  return storedLabel ?? actorId;
}

export function explainMealProvenance(receipt: InnMealReceipt, viewerId: string | null = null): string {
  const { provenance } = receipt;
  const payer =
    receipt.payerKind === 'player'
      ? viewerId && receipt.payerId === viewerId
        ? 'you'
        : 'a guest'
      : receipt.payerLabel;
  const server = viewerActorLabel(provenance.serverActor, provenance.serverLabel, viewerId) ?? 'the kitchen';
  const carrier = viewerActorLabel(provenance.carrierActor, provenance.carrierLabel, viewerId);
  const dish = dishLabel(receipt.dish);
  const drink = receipt.drink ? ` with Orchard Tea (+${receipt.drinkBronze}b)` : '';

  switch (provenance.sourceKind) {
    case 'fish_delivery':
      return `${dish}${drink} traced to delivery ${provenance.sourceReceiptId}, hauled by ${carrier ?? 'a carrier'} for ${provenance.carrierWageBronze} bronze, cooked on the hearth, served by ${server}, and paid ${receipt.totalBronze} bronze by ${payer}.`;
    case 'carryover':
      return `${dish}${drink} came from yesterday’s late delivery carryover (${provenance.sourceReceiptId}), served by ${server}, and paid ${receipt.totalBronze} bronze by ${payer}.`;
    case 'opening_ready':
    case 'opening_inbound':
      return `${dish}${drink} came from kitchen prep (${provenance.sourceReceiptId}), served by ${server}, and paid ${receipt.totalBronze} bronze by ${payer}.`;
    case 'farm_pantry':
      return `${dish}${drink} substituted from {first:npc:willow_resident_farmer}’s farm pantry (${provenance.sourceReceiptId}), served by ${server}, and paid ${receipt.totalBronze} bronze by ${payer}.`;
    case 'staple_garden':
      return `${dish}${drink} drawn from emergency staple stock (${provenance.sourceReceiptId}), served by ${server}, and paid ${receipt.totalBronze} bronze by ${payer}.`;
  }
}

export function computeNellMood(service: InnServiceState, menuStatus: InnMenuStatus): InnMood {
  const turnedAway = service.seats.filter((s) => s.phase === 'turned_away').length;
  const dirty = service.seats.filter((s) => s.phase === 'dirty').length;
  if (turnedAway > 0 || menuStatus === 'shortfall') return 'worried';
  if (service.delivery.status === 'missed' || service.delivery.status === 'late' || dirty >= 3) return 'strained';
  if (service.seats.some((s) => s.phase === 'seated' || s.phase === 'served' || s.phase === 'eating')) return 'busy';
  return 'content';
}

export function projectInnMenu(
  service: InnServiceState,
  stock: InnPantryStockSnapshot,
  viewerId: string | null = null,
): InnMenuProjection {
  const fishReady = totalFishReady(service, stock.cookedFish);
  const remainingUnserved = service.seats.filter((s) => s.phase === 'booked' || s.phase === 'seated').length;
  const delivery = service.delivery;
  const carrier = viewerActorLabel(delivery.carrierActor, delivery.carrierLabel, viewerId);

  let status: InnMenuStatus;
  if (delivery.status === 'missed' || delivery.status === 'late') {
    if (fishReady >= remainingUnserved && remainingUnserved > 0) {
      status = 'partial_alternate';
    } else if (fishReady > 0 && (stock.pantryLunch > 0 || stock.stapleMeal > 0)) {
      status = 'partial_alternate';
    } else if (fishReady === 0 && (stock.pantryLunch > 0 || stock.stapleMeal > 0)) {
      status = 'alternate_only';
    } else if (remainingUnserved > 0 && fishReady + stock.pantryLunch + stock.stapleMeal < remainingUnserved) {
      status = 'shortfall';
    } else {
      status = 'partial_alternate';
    }
  } else if (fishReady + service.pantry.openingInbound + (stock.fireLit ? stock.rawFishAtKitchen : 0) >= remainingUnserved) {
    status = 'full_fish';
  } else if (fishReady > 0 && (stock.pantryLunch > 0 || stock.stapleMeal > 0)) {
    status = 'partial_alternate';
  } else if (stock.pantryLunch > 0 || stock.stapleMeal > 0) {
    status = 'alternate_only';
  } else {
    status = 'shortfall';
  }

  const mealTitle = innMealTitle(service.meal);
  const mealLower = mealTitle.toLowerCase();
  let headline = `Full Harbour ${mealTitle}`;
  let consequence = `Six bookings planned · ${fishReady} roast fish ready` + (service.pantry.openingInbound ? `, ${service.pantry.openingInbound} finishing in kitchen` : '') + '.';

  if (delivery.status === 'on_time') {
    headline =
      delivery.source === 'npc_only'
        ? `Full Harbour ${mealTitle} · Resident Delivery`
        : `Full Harbour ${mealTitle} · Catch Delivered`;
    consequence =
      delivery.source === 'npc_only'
        ? `${carrier ?? 'A resident porter'} brought ${delivery.deliveredQuantity} raw fish in time (${delivery.wageBronze} bronze paid). Full fish ${mealLower} is on.`
        : `${carrier === 'you' ? 'Your' : 'A porter’s'} delivery of ${delivery.deliveredQuantity} raw fish arrived on time (${delivery.wageBronze} bronze paid). Full fish ${mealLower} is on.`;
  } else if (delivery.status === 'late') {
    headline = 'Late Catch · Alternate Menu & Carryover';
    consequence =
      `Delivery from ${carrier ?? 'the landing'} arrived late${delivery.reason ? ` (${delivery.reason})` : ''}. ` +
      (delivery.cookedOnTime > 0
        ? `Only ${delivery.cookedOnTime} cooked before service; `
        : 'None cooked before service; ') +
      `${delivery.carryoverTomorrow} fish held for the next meal. Remaining guests move to alternate dishes.`;
  } else if (delivery.status === 'missed') {
    headline = status === 'shortfall' ? `Short Catch · ${mealTitle} Shortfall` : 'Short Catch · Alternate Menu Active';
    consequence =
      `Landing fish order missed${delivery.reason ? ` (${delivery.reason})` : ''}. ` +
      (stock.pantryLunch > 0
        ? `{first:npc:willow_cook} substituted Farm Pantry Lunch (${stock.pantryLunch} available).`
        : stock.stapleMeal > 0
          ? `{first:npc:willow_cook} fell back to Hearth Turnip Broth (${stock.stapleMeal} available).`
          : 'No alternate pantry stock remains — late guests will be turned away.');
  } else if (stock.fireLit) {
    headline = `Harbour ${mealTitle} · Hearth Cooking`;
    consequence = `${stock.rawFishAtKitchen} raw fish roasting on the hearth (${fishReady} portions already ready).`;
  }

  const fishStatus: InnMenuEntry['status'] =
    fishReady > 0 ? 'available' : stock.fireLit ? 'cooking' : 'sold_out';
  const lunchStatus: InnMenuEntry['status'] =
    stock.pantryLunch > 0
      ? delivery.status === 'late' || delivery.status === 'missed'
        ? 'substituted'
        : 'available'
      : 'sold_out';
  const stapleStatus: InnMenuEntry['status'] =
    stock.stapleMeal > 0
      ? fishReady === 0 && stock.pantryLunch === 0
        ? 'substituted'
        : 'available'
      : 'sold_out';
  const teaStatus: InnMenuEntry['status'] = stock.orchardTea > 0 ? 'available' : 'sold_out';

  const dishes: InnMenuEntry[] = [
    {
      dish: 'cooked_fish',
      label: dishLabel('cooked_fish'),
      kind: 'main',
      sprite: dishSprite('cooked_fish'),
      available: fishReady,
      priceBronze: dishPriceBronze('cooked_fish', stock, service),
      status: fishStatus,
      note:
        fishReady > 0
          ? `${fishReady} ready${service.pantry.carryoverFromYesterday ? ` (incl. ${service.pantry.carryoverFromYesterday} carryover)` : ''}`
          : stock.fireLit
            ? `${stock.rawFishAtKitchen} roasting on the fire`
            : delivery.status === 'missed'
              ? 'Missed catch — sold out'
              : delivery.status === 'late'
                ? `Late catch held for tomorrow (${delivery.carryoverTomorrow})`
                : 'Awaiting landing delivery',
    },
    {
      dish: 'pantry_lunch',
      label: dishLabel('pantry_lunch'),
      kind: 'alternate',
      sprite: dishSprite('pantry_lunch'),
      available: stock.pantryLunch,
      priceBronze: dishPriceBronze('pantry_lunch', stock, service),
      status: lunchStatus,
      note:
        stock.pantryLunch > 0
          ? lunchStatus === 'substituted'
            ? `Tonight’s substitute (${stock.pantryLunch} in pantry)`
            : `${stock.pantryLunch} in pantry`
          : 'Farm pantry empty',
    },
    {
      dish: 'turnip_staple',
      label: dishLabel('turnip_staple'),
      kind: 'emergency',
      sprite: dishSprite('turnip_staple'),
      available: stock.stapleMeal,
      priceBronze: 1,
      status: stapleStatus,
      note:
        stock.stapleMeal > 0
          ? stapleStatus === 'substituted'
            ? `Emergency fallback (${stock.stapleMeal} bowls)`
            : `${stock.stapleMeal} emergency bowls`
          : 'Garden staple empty',
    },
    {
      dish: 'orchard_tea',
      label: 'Orchard Tea',
      kind: 'drink',
      sprite: dishSprite('orchard_tea'),
      available: stock.orchardTea,
      priceBronze: teaPriceBronze(stock),
      status: teaStatus,
      note: stock.orchardTea > 0 ? `${stock.orchardTea} cups steeped` : 'Kettle dry',
    },
  ];

  const carryoverNote =
    delivery.carryoverTomorrow > 0
      ? `Agreed late terms: ${delivery.carryoverTomorrow} raw fish held as tomorrow’s opening stock.`
      : service.pantry.carryoverFromYesterday > 0
        ? `Includes ${service.pantry.carryoverFromYesterday} fish carried over from yesterday’s late delivery.`
        : null;

  return {
    status,
    headline,
    consequence,
    carryoverNote,
    nextDayNote: service.nextDayReplenishmentNote,
    dishes,
  };
}

export function projectInnDialogue(
  service: InnServiceState,
  menu: InnMenuProjection,
  stock: InnPantryStockSnapshot,
  viewerId: string | null = null,
): InnDialogueLine[] {
  const mood = computeNellMood(service, menu.status);
  const delivery = service.delivery;
  const carrier = viewerActorLabel(delivery.carrierActor, delivery.carrierLabel, viewerId);
  const servedCount = service.pantry.servedReceipts.length;
  const dirtyCount = service.seats.filter((s) => s.phase === 'dirty').length;
  const turnedAwayCount = service.seats.filter((s) => s.phase === 'turned_away').length;
  const fishReady = totalFishReady(service, stock.cookedFish);

  let nellLine: string;
  if (delivery.status === 'missed') {
    nellLine =
      turnedAwayCount > 0
        ? `The catch never reached the kitchen${delivery.reason ? ` (${delivery.reason})` : ''}. I had to turn ${turnedAwayCount} guest${turnedAwayCount === 1 ? '' : 's'} away and post tomorrow’s replacement order early.`
        : `We missed the landing fish${delivery.reason ? ` (${delivery.reason})` : ''}, so I’ve switched the chalkboard to our alternate pantry menu to cover the six bookings.`;
  } else if (delivery.status === 'late') {
    nellLine =
      `The fish from ${carrier ?? 'the landing'} came in past the hearth cutoff. ` +
      (delivery.cookedOnTime > 0
        ? `I got ${delivery.cookedOnTime} roasted for tonight, and we’re holding ${delivery.carryoverTomorrow} on agreed terms for tomorrow’s supper.`
        : `We’re serving our alternate menu tonight and holding all ${delivery.carryoverTomorrow} fish on agreed terms for tomorrow’s supper.`);
  } else if (delivery.status === 'on_time' && delivery.source === 'npc_only') {
    nellLine = `${carrier ?? 'Our resident crew'} hauled all ${delivery.deliveredQuantity} fish from the landing on time for ${delivery.wageBronze} bronze. All six supper settings are covered.`;
  } else if (delivery.status === 'on_time') {
    nellLine =
      carrier === 'you'
        ? `Thank you for bringing those ${delivery.deliveredQuantity} fish in before service — the hearth is full and all six suppers are on track.`
        : `The landing catch is in and paid (${delivery.wageBronze} bronze). ${fishReady} roast fish ready at the pass.`;
  } else if (stock.fireLit) {
    nellLine = `Three fish are roasting on the range now. ${fishReady} portions are ready at the pass for our six supper bookings.`;
  } else {
    nellLine = `Six bookings tonight: ${fishReady} ready${service.pantry.openingInbound ? `, ${service.pantry.openingInbound} finishing up` : ''}, and I still need three raw fish hauled from the landing.`;
  }

  let maraLine: string;
  if (dirtyCount > 0) {
    maraLine = `${servedCount} served so far, and ${dirtyCount} table setting${dirtyCount === 1 ? '' : 's'} need clearing before we close the hall.`;
  } else if (turnedAwayCount > 0) {
    maraLine = `I’ve logged ${turnedAwayCount} unfulfilled booking${turnedAwayCount === 1 ? '' : 's'} in the inn ledger so tomorrow’s pantry request goes out early.`;
  } else if (servedCount >= service.targetBookings) {
    maraLine = `Every booking has eaten, paid, and left the hall in order. The ledger and pantry tally match to the coin.`;
  } else {
    maraLine = `Welcome to ${service.innName}. Take any open supper seat — our chalkboard shows exact portions in the pantry.`;
  }

  const lines: InnDialogueLine[] = [
    { speakerId: 'npc:willow_cook', speakerName: '{first:npc:willow_cook}', mood, line: nellLine },
    {
      speakerId: 'npc:willow_innkeeper',
      speakerName: '{first:npc:willow_innkeeper}',
      mood: turnedAwayCount > 0 ? 'strained' : dirtyCount >= 3 ? 'busy' : 'content',
      line: maraLine,
    },
  ];

  const latestReceipt = service.pantry.servedReceipts.at(-1);
  if (latestReceipt) {
    lines.push({
      speakerId: 'inn:ledger',
      speakerName: 'Supper Ledger',
      mood: 'content',
      line: explainMealProvenance(latestReceipt, viewerId),
    });
  }

  return lines;
}

/** What one viewer sees of the supper. The texts of this file point at people; their names are filled in here. */
export function projectInnService(
  service: InnServiceState,
  stock: InnPantryStockSnapshot,
  revision: number,
  viewerId: string | null = null,
  names: NamedDefinitions = NO_NAMES,
): InnServiceProjection {
  const menu = projectInnMenu(service, stock, viewerId);
  const dialogue = projectInnDialogue(service, menu, stock, viewerId);
  const nellMood = computeNellMood(service, menu.status);

  const count = (phase: InnSeatPhase) => service.seats.filter((s) => s.phase === phase).length;

  const projection: InnServiceProjection = {
    version: 1,
    revision,
    town: service.town,
    innName: service.innName,
    spaceId: service.spaceId,
    serviceDay: service.serviceDay,
    ...(service.mealSlot !== undefined ? { mealSlot: service.mealSlot } : {}),
    ...(service.meal !== undefined ? { meal: service.meal } : {}),
    targetBookings: service.targetBookings,
    kitchenPass: { ...service.kitchenPass },
    hearth: service.hearth ? { ...service.hearth } : null,
    counter: { ...service.counter },
    window: { ...service.window },
    delivery: {
      status: service.delivery.status,
      source: service.delivery.source,
      carrierLabel: viewerActorLabel(service.delivery.carrierActor, service.delivery.carrierLabel, viewerId),
      deliveredQuantity: service.delivery.deliveredQuantity,
      cookedOnTime: service.delivery.cookedOnTime,
      carryoverTomorrow: service.delivery.carryoverTomorrow,
      shortfallUnits: service.delivery.shortfallUnits,
      reason: service.delivery.reason,
    },
    pantry: {
      fishReady: totalFishReady(service, stock.cookedFish),
      fishInbound: service.pantry.openingInbound,
      fishCooking: stock.fireLit,
      pantryLunch: stock.pantryLunch,
      stapleMeal: stock.stapleMeal,
      orchardTea: stock.orchardTea,
      carryoverFromYesterday: service.pantry.carryoverFromYesterday,
    },
    counts: {
      booked: count('booked'),
      seated: count('seated'),
      served: count('served'),
      eating: count('eating'),
      paid: count('paid'),
      dirty: count('dirty'),
      cleared: count('cleared'),
      turnedAway: count('turned_away'),
      mealsServed: service.pantry.servedReceipts.length,
    },
    nellMood,
    menu,
    dialogue,
    seats: service.seats.map((seat) => {
      const isViewer = seat.guestKind === 'player' && !!viewerId && seat.guestId === viewerId;
      const guestLabel =
        seat.guestKind === 'player'
          ? isViewer
            ? 'You'
            : 'Guest'
          : seat.guestLabel;
      const matchingReceipt = seat.paymentId
        ? service.pantry.servedReceipts.find((r) => r.receiptId === seat.paymentId)
        : undefined;
      return {
        seatId: seat.seatId,
        tableId: seat.tableId,
        tableTileX: seat.tableTileX,
        tableTileY: seat.tableTileY,
        seatTileX: seat.seatTileX,
        seatTileY: seat.seatTileY,
        plateOffsetPx: seat.plateOffsetPx,
        phase: seat.phase,
        guestKind: seat.guestKind,
        guestLabel,
        isViewer,
        dish: seat.dish,
        drink: seat.drink,
        priceBronze: seat.priceBronze,
        drinkBronze: seat.drinkBronze,
        eatProgress: seat.eatRequiredTicks > 0 ? Math.min(1, seat.eatTicks / seat.eatRequiredTicks) : 0,
        turnedAwayReason: seat.turnedAwayReason,
        provenanceSummary: matchingReceipt ? explainMealProvenance(matchingReceipt, viewerId) : null,
      };
    }),
    recentReceipts: service.pantry.servedReceipts.slice(-4).map((r) => ({
      receiptId: r.receiptId,
      seatId: r.seatId,
      dish: r.dish,
      totalBronze: r.totalBronze,
      explanation: explainMealProvenance(r, viewerId),
    })),
  };
  return fillNamesIn(projection, names);
}

export function encodeInnServiceNotice(projection: InnServiceProjection): string {
  return innServiceMarker + JSON.stringify(projection);
}

export function decodeInnServiceNotice(notice: string, expectedRevision?: number): InnServiceProjection | null {
  const start = notice.indexOf(innServiceMarker);
  if (start < 0) return null;
  const rest = notice.slice(start + innServiceMarker.length);
  const nextLine = rest.indexOf('\n');
  const raw = nextLine >= 0 ? rest.slice(0, nextLine) : rest;
  try {
    const parsed = JSON.parse(raw) as InnServiceProjection;
    if (
      !parsed ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.seats) ||
      typeof parsed.revision !== 'number' ||
      (expectedRevision !== undefined && parsed.revision !== expectedRevision)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
