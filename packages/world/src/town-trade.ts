import {
  AUTHORITY_HZ, AUTHORITY_TICKS_PER_DAY as day, calendarAtTick, DAYS_PER_SEASON, SIM_STEPS_PER_AUTHORITY_TICK,
  TILE_SIZE_FIXED, tileTargetWithinFixedReach, type ContentRegistry,
} from '@orchard/sim';
import { townKey, type ProductionTown } from '@orchard/sim/living/towns';
import { spendable } from '@orchard/sim/living/production';
import { workAction, type Offer } from '../../sim/src/living/shortage-contracts.js';
import { FERRY_WAGE as fee } from './economy.js';
import type { InnState } from './inn-orders.js';
import { site, type Site } from './resident-route.js';
import type { ResidentHooks } from './residents.js';
import type { Payroll } from './town-authority.js';
import { steepTicks } from './tea-supply.js';

type End = { tileX: number; tileY: number; label: string };
type Leg = 'fruit' | 'tea';
type Load = {
  leg: Leg; id: string; deadline: number; player?: string; aboard?: true; resident?: true;
};

/** Private, saved with the inn. Each lot belongs to exactly one of shelf, carrier, kitchen or table.
 * The inn advances the fruit price. The packing house reserves both fees before offering a round trip.
 * The fruit proceeds stay on deposit against the return purchase. */
export type Trade = {
  town: string; issuer: string; yard: End; landing: End;
  dutyFee: number; dailyWages: number;
  picked: number; packed: number; served: number; drinks: number; meals: number;
  apple: number; pear: number; cups: number; lastHarvest?: number; lastPacked?: number;
  load?: Load; kitchen?: { ready?: number }; advance: number; proceeds: number; fees: number; receipts: number;
  active: boolean;
  staples: { meal: number; drink: number; day: number };
};

const price = 4, pairs = 2;
const firstRefusal = 120 * AUTHORITY_HZ, lease = 600 * AUTHORITY_HZ;
const from = (t: Trade, leg: Leg) => leg === 'fruit' ? t.yard : t.landing;
const to = (t: Trade, leg: Leg) => leg === 'fruit' ? t.landing : t.yard;
const point = (end: End) => site(0, end.tileX, end.tileY);
function offer(t: Trade, leg: Leg, tick: number) {
  t.load = { leg, id: 'freight/' + t.town + '/' + t.packed + '/' + leg, deadline: tick + firstRefusal,
    ...(t.fees === t.dutyFee * (leg === 'fruit' ? 2 : 1) ? { resident: true as const } : {}) };
}

export function tradeOffer(s: InnState, actor: string): Offer | null {
  const t = s.trade, load = t?.load;
  if (!t?.active || !load || load.resident) return null;
  const yours = load.player === actor;
  const { tileX, tileY } = load.aboard ? to(t, load.leg) : from(t, load.leg);
  return {
    shortageId: load.id, town: t.town, issuer: t.issuer, business: t.town, kind: 'delivery',
    item: load.leg === 'fruit' ? 'apple' : 'orchard_tea', quantity: pairs,
    pickupSite: from(t, load.leg).label, destination: to(t, load.leg).label,
    freight: { deliveryMinutes: lease / (60 * AUTHORITY_HZ), ...(load.leg === 'fruit' ? { also: 'pear' } : {}),
      ...(yours ? { next: { tileX, tileY } } : {}) },
    revision: s.revision, status: yours ? 'yours' : load.player ? 'taken' : 'open',
    actions: yours ? load.aboard ? ['complete'] : ['pickup', 'cancel'] : load.player ? [] : ['accept'],
    deadlineTick: load.deadline, budgetBronze: fee, unlock: null,
  };
}

function deliver(s: InnState, t: Trade, till?: Cash) {
  const load = t.load!;
  const held = t.fees / (load.leg === 'fruit' ? 2 : 1);
  if (!load.aboard || (held !== fee && !(till && held === t.dutyFee)) || (load.leg === 'fruit' ? t.advance : t.proceeds) !== price) throw Error('No paid consignment');
  if (load.leg === 'fruit') {
    t.proceeds += t.advance;
    t.advance = 0;
    t.kitchen = {};
  } else {
    s.fish.accounts[0]!.bronze += t.proceeds;
    t.proceeds = 0;
    t.cups += pairs;
  }
  t.receipts++;
  t.fees -= held;
  // The employed porter earns a local wage. Release unused outside hire
  // money only when that leg actually reaches its destination.
  if (till) till.bronze += held - t.dutyFee;
  delete t.load;
  return till ? t.dutyFee : fee;
}

/** Same board, signed-in sender, revision check and wallet transaction as the inn orders. */
export function carryTrade(input: InnState, action: string, actor: string, tick: number, position?: Site) {
  const job = tradeOffer(input, actor);
  const verb = job?.actions.find(a => workAction({ ...job, action: a }) === action);
  if (!job || !verb || tick >= job.deadlineTick || !position) throw Error('Check the current offer');
  const s: InnState = JSON.parse(JSON.stringify(input));
  const t = s.trade!, load = t.load!;
  const at = (end: End) => position.spaceId === 0 && tileTargetWithinFixedReach(position.x, position.y, end, 2 * TILE_SIZE_FIXED);
  let pay = 0;
  if (verb === 'accept') {
    if ([s.fish, s.farm.ledger].some(l => l.jobs.some(j => j.worker === 'porter/' + actor))) throw Error('Finish your current order');
    load.player = actor;
    load.deadline = tick + lease;
  } else if (verb === 'cancel') {
    delete load.player;
    load.deadline = tick + firstRefusal;
  } else if (verb === 'pickup') {
    if (!at(from(t, load.leg))) throw Error('Collect at ' + job.pickupSite);
    load.aboard = true;
  } else {
    if (!at(to(t, load.leg))) throw Error('Deliver at ' + job.destination);
    pay = deliver(s, t);
  }
  s.revision++;
  return { state: s, pay, learned: 0, chargeBronze: 0, restoreCenti: 0 };
}

export function tradeRoute(registry: ContentRegistry, town: ProductionTown) {
  const yard = town.sites.find(p => p.id === 'loading'), landing = town.sites.find(p => p.id === 'landing');
  const job = (role: string) => town.shifts.find(j => j.role === role);
  const porter = job('porter'), packer = job('packer');
  if (!yard || !landing || !porter || !packer) return;
  const actor = [...registry.npcs.values()].find(p => p.runtimeId === packer.resident)!;
  const label = [...registry.spaces.values()].find(p => p.spaceId === actor.home.spaceId)!.name;
  const ferry = [...registry.spaces.values()].flatMap(p => p.ferry ?? []).find(d => d[4] === landing.tileX && d[5] === landing.tileY);
  if (!ferry || yard.spaceId || landing.spaceId || !job('cook') || !job('picker') || !job('sorter')) throw Error('Invalid freight route');
  const dailyWages = town.shifts.reduce((sum, job) => sum + (job.business === porter.business ? job.payBronze : 0), 0);
  if (!porter.payBronze || porter.payBronze > fee) throw Error('Invalid carrier rate');
  return {
    dutyFee: porter.payBronze, dailyWages,
    town: town.id, issuer: actor.id, porter: BigInt(porter.resident),
    till: townKey(town.id, 'business', porter.business),
    yard: { ...yard, label: label + ' steps' }, landing: { ...landing, label: ferry[1] + ' landing' },
    trail: town.sites.filter(p => p.id.startsWith('way-')).map(p => site(0, p.tileX, p.tileY)),
  };
}
type Route = NonNullable<ReturnType<typeof tradeRoute>>;

export function openTrade(route: Route): Trade {
  const { town, issuer, yard, landing, dutyFee, dailyWages } = route;
  return { town, issuer, yard, landing, dutyFee, dailyWages, picked: 0, packed: 0, served: 0, meals: 0, drinks: 0,
    apple: 0, pear: 0, cups: 0, advance: 0, proceeds: 0, fees: 0, receipts: 0, active: true, staples: { meal: 72, drink: 96, day: -1 } };
}

type Cash = { bronze: number };
/** Sample real shifts. Never infer a trip or a harvest from elapsed time. */
export function workTrade(registry: ContentRegistry, s: InnState, t: Trade, tick: number, calendar: number,
  till: Cash, porter: Cash, working: (role: string) => boolean, at: (point: Site) => boolean, kitchen: boolean) {
  const date = Math.floor(calendar / day);
  const supplies = t.staples;
  if (date > supplies.day && working('cook')) {
    // The household garden and well supply three days at most. Keep a seed per plot.
    const turnip = registry.crops.get('crop:turnip');
    if (turnip && !turnip.retired && turnip.harvestItem === 'item:turnip') {
      supplies.meal = Math.min(72, supplies.meal + (turnip.harvestQuantity - 1) * 24);
      supplies.drink = Math.min(96, supplies.drink + 32);
      supplies.day = date;
      s.revision++;
    }
  }
  const load = t.load;
  if (load) {
    if (tick >= load.deadline && !load.resident) {
      // A waybill cannot be sold, dropped or kept. A lapse restores its sealed load at source.
      delete load.player;
      delete load.aboard;
      load.resident = true;
      s.revision++;
    }
    if (!load.resident || !working('porter')) return;
    if (!load.aboard && at(point(from(t, load.leg)))) {
      load.aboard = true;
      s.revision++;
    } else if (load.aboard && at(point(to(t, load.leg)))) {
      porter.bronze += deliver(s, t, till);
      s.revision++;
    }
    return;
  }
  // Validate both before committing stock and when the kitchen takes the basket.
  const recipe = registry.recipes.get('recipe:orchard_tea');
  if (!recipe || recipe.retired || recipe.recipeKind !== 'shapeless' || recipe.requiresKnowledge ||
        recipe.stationRequirement || recipe.skillRequirement || recipe.output.item !== 'item:orchard_tea' ||
        recipe.output.count !== 1 || recipe.inputs.length !== 2 ||
        !['item:apple', 'item:pear'].every(id => recipe.inputs.some(i => i.item === id && i.count === 1))) return;
  if (t.kitchen) {
    if (!kitchen) return;
    if (t.kitchen.ready === undefined) { t.kitchen.ready = tick + steepTicks; s.revision++; }
    else if (tick >= t.kitchen.ready) { delete t.kitchen; offer(t, 'tea', tick); s.revision++; }
    return;
  }
  if (date <= (t.lastPacked ?? -1)) return;
  if (date > (t.lastHarvest ?? -1) && working('picker') &&
      calendarAtTick(calendar * SIM_STEPS_PER_AUTHORITY_TICK).season !== 'winter') {
    const tree = (fruit: string) => registry.resources.get('resource:tree_' + fruit);
    const a = tree('apple'), p = tree('pear');
    if (!a?.retired && !p?.retired && a?.fruitHarvest?.item === 'item:apple' && p?.fruitHarvest?.item === 'item:pear') {
      t.apple = Math.min(8, t.apple + a.fruitHarvest.quantity);
      t.pear = Math.min(8, t.pear + p.fruitHarvest.quantity);
      t.lastHarvest = date;
      t.picked++;
      s.revision++;
    }
  }
  if (t.cups || t.apple < pairs || t.pear < pairs || !working('packer') || !working('sorter') || till.bronze < 2 * t.dutyFee + t.dailyWages) return;
  const reserved = s.economy!.orders.reduce((n, o) => n + (o.business === 'inn' ? o.budgetBronze : 0), 0);
  if (spendable(s.fish, 'inn') - reserved < price + fee) return;
  t.lastPacked = date;
  t.apple -= pairs;
  t.pear -= pairs;
  t.packed++;
  s.fish.accounts[0]!.bronze -= price;
  t.advance = price;
  // A poor packhouse uses its own porter. Outside hire may never spend
  // the wages set aside for the three days of winter.
  t.fees = 2 * (till.bronze >= 2 * fee + DAYS_PER_SEASON * t.dailyWages ? fee : t.dutyFee);
  till.bronze -= t.fees;
  offer(t, 'fruit', tick);
  s.revision++;
}

export function freightPost(t: Trade) {
  const load = t.load;
  return load?.resident ? point(load.aboard ? to(t, load.leg) : from(t, load.leg)) : undefined;
}

export function localTable(route: Route, payroll: Payroll, current: () => InnState): ResidentHooks {
  const till = payroll.businesses.find(b => b.key === route.till)!;
  const wallet = (id: bigint) => payroll.wallets.find(w => w.key === townKey(route.town, 'resident', String(id)))!;
  // Nobody is turned away from the well. A neighbour with money to spare
  // can pay for supper, but tea always needs an actual buyer.
  const payer = (id: bigint) => wallet(id).bronze ? wallet(id) : payroll.wallets.find(w => w.bronze > 2);
  return {
    canBuy: (id, activity, urgent) => current().trade!.staples[activity] > 0 && (activity === 'drink' || urgent || !!payer(id)),
    consume: ({ npcId, activity, urgent }) => {
      const s = current(), t = s.trade!, pay = payer(npcId);
      if (t.staples[activity] <= 0) return { consumed: false, reason: 'No supplies' };
      if (!pay && activity === 'meal' && !urgent) return { consumed: false, reason: 'No spare bronze' };
      const tea = activity === 'drink' && t.cups > 0 && !!pay && pay.bronze >= 2;
      const well = activity === 'drink' && !tea;
      const cost = !pay || (well && pay.bronze <= 4) ? 0 : tea || pay.bronze > 8 ? 2 : 1;
      if (pay) { pay.bronze -= cost; till.bronze += cost; }
      if (tea) { t.cups--; t.served++; } else t.staples[activity]--;
      if (activity === 'meal') t.meals++; else t.drinks++;
      s.revision++;
      return { consumed: true, receipt: tea ? 'orchard tea' : activity === 'meal' ? 'plain meal' : 'water' };
    },
  };
}
