import type { Provisions } from './resident-provisions.js';
import type { HarvestTimes } from './village-inputs.js';
import { AUTHORITY_TICKS_PER_DAY as day, REAL_QUARTER_TICKS, type ContentRegistry } from '@orchard/sim';
import { applyDelivery, createDeliveryLedger, type DeliveryLedger } from '@orchard/sim/living/ledger';
import {
  farmProduction,
  marketPrice,
  replenishOrders,
  spendable,
  type Shortage,
  type SupplyItem,
} from '@orchard/sim/living/production';
import type { InnState } from './inn-orders.js';
import type { ResidentPayroll, ShiftSample } from './resident-payroll.js';

export interface Economy {
  provisions?: Provisions;
  harvest?: HarvestTimes;
  payroll?: ResidentPayroll;
  merchant: DeliveryLedger;
  orders: Shortage[];
  lastTick: number;
  shifts: { farm: number; farmJobs?: number; kitchen: number };
  households: {
    id: string;
    bronze: number;
    earned: number;
    spent: number;
    meals: number;
    drinks?: number;
    sponsored?: number;
    lastConsumption?: number;
  }[];
}
/** Whether players may bring this fish for guests off the ferry. Nothing the village eats goes to them. */
export const FERRY_ORDER = 'ferry/';
export const FERRY_WAGE = 30;
export const isFerryOrder = (job: { readonly id: string }): boolean => job.id.startsWith(FERRY_ORDER);
type Account = { bronze: number };
const opening = { raw_fish: 6, carrot_seeds: 4, potato_seeds: 2 };
const supply = ['raw_fish', 'carrot_seeds', 'potato_seeds'] as const;
const bin = (l: DeliveryLedger, id: string) => l.bins.find((b) => b.id === id)!;
const farmAccount = (s: InnState) => s.farm.ledger.accounts.find((a) => a.id === 'farm')!;
const buyer = (s: InnState, item: SupplyItem) => (item === 'raw_fish' ? s.fish.accounts[0]! : farmAccount(s));
const target = (s: InnState, item: SupplyItem) =>
  item === 'raw_fish' ? bin(s.fish, 'landing') : bin(s.farm.ledger, 'item:' + item);

export function transfer(from: Account, to: Account, amount: number) {
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    from.bronze < amount ||
    !Number.isSafeInteger(to.bronze + amount)
  )
    throw Error('Invalid payment');
  from.bronze -= amount;
  to.bronze += amount;
}

export function household(e: Economy, id: string) {
  if (!id.trim()) throw Error('Missing household');
  let h = e.households.find((h) => h.id === id);
  if (!h) {
    h = { id, bronze: 0, earned: 0, spent: 0, meals: 0 };
    e.households.push(h);
  }
  return h;
}

// First activation capitalises the farm from uncommitted inn cash. Opening
// wholesale lots are finite and never reset on a calendar or content change.
export function activateEconomy(s: InnState) {
  if (s.economy) return s.economy;
  const initial = Math.min(120, Math.floor(spendable(s.fish, 'inn') / 3));
  if (initial > 0) transfer(s.fish.accounts[0]!, farmAccount(s), initial);
  const e: Economy = {
    merchant: createDeliveryLedger(
      s.fish.town,
      supply.map((item) => ({
        id: item,
        item,
        units: opening[item],
        capacity: 12,
        blocked: false,
      })),
      [{ id: 'merchant', bronze: 0, carryLimit: 0 }],
    ),
    orders: [],
    lastTick: -1,
    shifts: { farm: -1, kitchen: -1 },
    households: [],
  };
  s.economy = e;
  return e;
}

export function gap(s: InnState, item: SupplyItem) {
  const row = target(s, item);
  const returning =
    item === 'raw_fish'
      ? s.fish.jobs.reduce((n, j) => n + (['carrying', 'returning'].includes(j.phase) ? j.quantity : 0), 0)
      : 0;
  const desired = item === 'raw_fish' ? 6 : item === 'carrot_seeds' ? 2 : 1;
  return row.blocked ? 0 : Math.max(0, Math.min(row.capacity, desired) - row.units - returning);
}

export function quoteSupplies(s: InnState, tick: number) {
  const e = s.economy!;
  e.orders = replenishOrders(
    s.fish.town,
    tick,
    REAL_QUARTER_TICKS,
    s.revision,
    e.orders,
    [
      ...supply.map((item) => {
        const row = target(s, item);
        return {
          business: item === 'raw_fish' ? 'inn' : 'farm',
          item,
          quantity: gap(s, item),
          unitBronze: marketPrice(item === 'raw_fish' ? 16 : 5, row.units, row.capacity),
        };
      }),
      ...supply.map((item) => {
        const row = bin(e.merchant, item);
        return {
          business: 'merchant',
          item,
          quantity: row.blocked ? 0 : Math.max(0, opening[item] - row.units),
          unitBronze: marketPrice(item === 'raw_fish' ? 12 : 4, row.units, row.capacity),
        };
      }),
    ],
    new Map([
      ['merchant', e.merchant.accounts[0]!.bronze],
      ['inn', spendable(s.fish, 'inn')],
      ['farm', farmAccount(s).bronze],
    ]),
  );
}

export function shortageEvents(s: InnState): Shortage[] {
  return s.economy?.orders.map((o) => ({ ...o })) ?? [];
}

// The caller owns inventory debit + wallet credit in the same DB transaction.
export function supplyOrder(
  s: InnState,
  id: string,
  tick: number,
  at: (site: 'farm' | 'landing') => boolean,
  debit: (item: string, count: number) => void,
) {
  const order = s.economy?.orders.find((o) => o.id === id);
  if (
    !order ||
    order.town !== s.fish.town ||
    tick >= order.deadline ||
    !at(order.item === 'raw_fish' ? 'landing' : 'farm')
  )
    throw Error('Order unavailable');
  quoteSupplies(s, tick);
  if (!s.economy!.orders.some((o) => o.id === id)) throw Error('Order changed');
  debit(order.item, order.quantity);
  const merchant = s.economy!.merchant;
  const wholesale = order.business === 'merchant';
  const payer = wholesale ? merchant.accounts[0]! : buyer(s, order.item);
  const destination = wholesale ? bin(merchant, order.item) : target(s, order.item);
  payer.bronze -= order.budgetBronze;
  destination.units += order.quantity;
  return order.budgetBronze;
}

export function wholesale(s: InnState, tick: number) {
  const e = s.economy!;
  quoteSupplies(s, tick);
  for (const order of e.orders) {
    if (order.business === 'merchant') continue;
    const shelf = bin(e.merchant, order.item);
    if (shelf.blocked || shelf.units < order.quantity) continue;
    transfer(buyer(s, order.item), e.merchant.accounts[0]!, order.budgetBronze);
    shelf.units -= order.quantity;
    target(s, order.item).units += order.quantity;
  }
  quoteSupplies(s, tick);
}

export interface EconomyAttendance {
  reeling?: boolean;
  /** The day the farm's jobs are counted for. */
  day?: number;
  payroll?: ShiftSample;
  farm?: { household: string; learned: boolean };
  kitchen?: string;
  carrier?: { household: string; site: 'landing' | 'farm' | 'kitchen' };
}

/** Three farm jobs in a day of the calendar: the village eats by the calendar too, and the farm's purse pays each job (World-D4). */
export const FARM_JOBS_PER_DAY = 3;

export function workFarm(
  s: InnState,
  registry: ContentRegistry,
  tick: number,
  worker: NonNullable<EconomyAttendance['farm']>,
  today = Math.floor(tick / day),
) {
  const e = s.economy!;
  const doneToday = e.shifts.farm === today ? (e.shifts.farmJobs ?? FARM_JOBS_PER_DAY) : 0;
  if (doneToday >= FARM_JOBS_PER_DAY || farmAccount(s).bronze < 12) return;
  const production = farmProduction(registry);
  let farm = s.farm;
  const units = (item: string) => bin(farm.ledger, 'item:' + item).units;
  const base = {
    town: s.fish.town,
    resident: 'farm',
    request: 'work/' + s.revision,
  };

  try {
    if (worker.learned && units('preserved_carrot') && units('potato')) {
      const knowledge = farm.policy.knowledge;

      const prepared = {
        ...farm,
        policy: {
          ...farm.policy,
          knowledge: { ...knowledge, farm: ['pantry_lunch'] },
        },
      };
      const cooked = production.apply(prepared, tick, {
        ...base,
        kind: 'cook',
      });
      cooked.policy.knowledge = knowledge;
      farm = cooked;
    } else if (farm.barrel) farm = production.apply(farm, tick, { ...base, kind: 'open' });
    else if (units('carrot') >= 4)
      farm = production.apply(farm, tick, {
        ...base,
        kind: 'seal',
        quantity: 4,
      });
    else if (farm.plots.length) {
      for (const { crop } of farm.plots)
        farm = production.apply(farm, tick, {
          ...base,
          request: base.request + crop,
          kind: 'harvest',
          crop,
        });
    } else {
      for (const crop of ['carrot', 'potato'] as const) {
        if (crop === 'potato' && units('potato') >= 3) continue;
        farm = production.apply(farm, tick, {
          ...base,
          request: base.request + crop,
          kind: 'plant',
          crop,
          count: crop === 'carrot' ? 2 : 1,
        });
      }
    }
  } catch (error) {
    if (
      error instanceof Error &&
      /^(immature crop|barrel not ready|missing item:|full |blocked bin)/.test(error.message)
    )
      return;
    throw error;
  }
  s.farm = farm;
  const h = household(e, worker.household);
  transfer(farmAccount(s), h, 12);
  h.earned += 12;
  e.shifts.farm = today;
  e.shifts.farmJobs = doneToday + 1;
}

// Separate attended pickup and receipt. Never appropriate player cargo or
// release a stranded lot without a physical return to its source.
export function haul(s: InnState, tick: number, carrier: NonNullable<EconomyAttendance['carrier']>) {
  const worker = 'resident/' + carrier.household;
  const ledgers = [s.fish, s.farm.ledger];
  const busy = ledgers.find((l) => l.jobs.some((j) => j.worker === worker));
  const ledger = busy ?? (carrier.site === 'landing' ? s.fish : s.farm.ledger);
  const j = ledger.jobs[0];
  if (!j) return;
  const source = ledger === s.fish ? 'landing' : 'farm';
  const key = {
    town: ledger.town,
    job: j.id,
    generation: j.generation,
    worker,
  };
  // What guests off the ferry ask for is work for players: the village is paid by itself, not from outside.
  if (!busy && j.phase === 'offered' && !isFerryOrder(j) && carrier.site === source && !bin(ledger, j.source).blocked) {
    ledger.accounts.push({ id: worker, bronze: 0, carryLimit: 3 });
    const claim = applyDelivery(ledger, tick, {
      ...key,
      kind: 'claim',
      request: 'hire',
      expires: tick + REAL_QUARTER_TICKS,
    });
    Object.assign(
      ledger,
      applyDelivery(claim.state, tick, {
        ...key,
        kind: 'pickup',
        request: 'load',
        site: j.source,
      }).state,
    );
  } else if (
    j.worker === worker &&
    j.phase === 'carrying' &&
    carrier.site === 'kitchen' &&
    !bin(ledger, j.destination).blocked
  ) {
    const result = applyDelivery(ledger, tick, {
      ...key,
      kind: 'deliver',
      request: 'arrive',
      site: j.destination,
    });
    Object.assign(ledger, result.state);
    s.last = result.receipt;
    if (ledger === s.fish) s.fireStart = tick;
    const h = household(s.economy!, carrier.household);
    transfer(
      ledger.accounts.find((a) => a.id === worker)!,
      h,
      j.wage,
    );
    h.earned += j.wage;
  } else if (
    j.worker === worker &&
    j.phase === 'returning' &&
    carrier.site === source &&
    !bin(ledger, j.source).blocked
  ) {
    Object.assign(
      ledger,
      applyDelivery(ledger, tick, {
        ...key,
        kind: 'return',
        request: 'unload',
        site: j.source,
      }).state,
    );
  }
}

export type Meal = 'cooked_fish' | 'pantry_lunch';
function mealQuote(s: InnState, registry: ContentRegistry, item: Meal) {
  const fish = item === 'cooked_fish';
  const units = fish ? s.cooked : bin(s.farm.ledger, 'inn:pantry').units;
  const cost = marketPrice(fish ? 16 : 24, units, fish ? 3 : s.farm.policy.capacity);
  return { units, cost, food: registry.items.get('item:' + item)?.food };
}

function teaQuote(s: InnState) {
  const stock = s.tea ?? 0;
  return { stock, cost: marketPrice(4, stock, 12) };
}

// A quote is only a planning hint. Settlement checks the current price and stock again.
export function canBuyProvision(
  s: InnState,
  registry: ContentRegistry,
  id: string,
  activity: 'meal' | 'drink',
  reserve = 0,
) {
  const h = s.economy?.households.find((h) => h.id === id);
  if (!h || !Number.isSafeInteger(reserve) || reserve < 0) return false;
  const budget = h.bronze - reserve;
  if (budget < 1) return false;
  if (activity === 'drink') {
    const { stock, cost } = teaQuote(s);
    return stock > 0 && budget >= cost;
  }
  return (['cooked_fish', 'pantry_lunch'] as const).some((item) => {
    const { units, cost, food } = mealQuote(s, registry, item);
    return !!food && units > 0 && budget >= cost;
  });
}

export function consumeMeal(
  s: InnState,
  registry: ContentRegistry,
  tick: number,
  id: string,
  item: Meal,
  maxBronze: number,
) {
  const e = s.economy!;
  const h = e.households.find((h) => h.id === id);
  const fish = item === 'cooked_fish';
  const { units, cost, food } = mealQuote(s, registry, item);
  if (!h || !food || !units || !Number.isSafeInteger(maxBronze) || cost > maxBronze || cost > h.bronze)
    throw Error('Meal unavailable');
  if (fish) {
    s.cooked--;
    s.served++;
    transfer(h, s.fish.accounts[0]!, cost);
  } else {
    s.farm = farmProduction(registry).apply(s.farm, tick, {
      town: s.fish.town,
      request: 'meal/' + s.revision,
      resident: 'farm',
      kind: 'serve',
    });
    transfer(h, s.farm.ledger.accounts[0]!, 10);
    transfer(h, farmAccount(s), cost - 10);
  }
  h.spent += cost;
  h.meals++;
  return { household: id, item, bronze: cost, restoreCenti: food.restoreCenti };
}

export function consumeTea(s: InnState, id: string) {
  const h = s.economy?.households.find((h) => h.id === id);
  const { stock, cost } = teaQuote(s);
  if (!h || !stock || h.bronze < cost) throw Error('Drink unavailable');
  transfer(h, s.fish.accounts[0]!, cost);
  s.tea = stock - 1;
  h.spent += cost;
  h.drinks = (h.drinks ?? 0) + 1;
  return { household: id, item: 'orchard_tea', bronze: cost };
}

export function kitchenShift(s: InnState, id: string) {
  const e = s.economy!;
  const batch = s.served + s.cooked;
  if (e.shifts.kitchen === batch || !s.cooked || spendable(s.fish, 'inn') < 12) return;
  const h = household(e, id);
  transfer(s.fish.accounts[0]!, h, 12);
  h.earned += 12;
  e.shifts.kitchen = batch;
}
