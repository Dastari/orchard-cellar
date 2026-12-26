import { workInputs, careNotice } from './village-inputs.js';
import { residentPayrollStatus, settleResidentShifts } from './resident-payroll.js';
import { sellFruit, teaCapacity, teaNotice, workTea, type TeaSupply } from './tea-supply.js';
import {
  activateEconomy,
  consumeMeal,
  FERRY_ORDER, FERRY_WAGE,
  isFerryOrder,
  consumeTea,
  haul,
  kitchenShift,
  quoteSupplies,
  supplyOrder,
  wholesale,
  workFarm,
  type Economy,
  type EconomyAttendance,
  type Meal,
} from './economy.js';
export { shortageEvents, type EconomyAttendance } from './economy.js';
import {
  AUTHORITY_HZ,
  fillNames,
  NO_NAMES,
  REAL_QUARTER_TICKS,
  runtimeHearthFerryNetwork,
  TILE_SIZE_FIXED,
  tileTargetWithinFixedReach,
  type ContentRegistry,
  type NamedDefinitions,
} from '@orchard/sim';
import {
  applyDelivery,
  createDeliveryLedger,
  type DeliveryLedger,
  type DeliveryReceipt,
} from '@orchard/sim/living/ledger';
import { farmProduction, type ProductionState } from '@orchard/sim/living/production';
import { cookSupper } from '@orchard/sim/living/supper';
import { innMealTitle } from '../../sim/src/living/inn-service.js';
import {
  bindAttendancePosition,
  innServiceBoardSuffix,
  runInnServiceAction,
  syncInnService,
  type InnServiceAttendance,
  type InnServiceState,
} from './inn-service.js';
export type { InnServiceAttendance, InnServiceState } from './inn-service.js';

const town = 'willowharbour';
const lease = 600 * AUTHORITY_HZ;
type Position = { spaceId: number; x: number; y: number };
export type Attendance = (site: 'landing' | 'kitchen' | 'farm') => boolean;
export function innAttendance(registry: ContentRegistry, position: Position): Attendance {
  const fn: Attendance = (site) => {
    const ferry = runtimeHearthFerryNetwork(registry);
    const point =
      site === 'landing'
        ? ferry?.byId.get(town)?.arrival
        : registry.npcs.get(site === 'kitchen' ? 'npc:willow_cook' : 'npc:willow_resident_farmer')?.home;
    const space = site === 'landing' ? ferry?.spaceId : point && 'spaceId' in point ? point.spaceId : null;
    return (
      !!point &&
      position.spaceId === space &&
      tileTargetWithinFixedReach(position.x, position.y, point, 2 * TILE_SIZE_FIXED)
    );
  };
  bindAttendancePosition(fn, position);
  return fn;
}

export interface InnState {
  trade?: import('./town-trade.js').Trade;
  economy?: Economy;
  /** Which meal, and how many times guests off the ferry have asked for fish in it. */
  ferry?: { readonly openTick: number; readonly asked: number };
  /** The last order whose fish they have eaten and paid. */
  ferryPaid?: string;
  tea?: number;
  teaSupply?: TeaSupply;
  service?: InnServiceState;
  revision: number;
  fish: DeliveryLedger;
  farm: ProductionState;
  cooked: number;
  served: number;
  /** Total served when fish was left at the last closing (a whole batch: at the last supper). */
  servedAtClosing?: number;
  fireStart: number | null;
  last: DeliveryReceipt | null;
}
export function openInn(registry: ContentRegistry): InnState {
  const fish = createDeliveryLedger(
    town,
    [
      {
        id: 'landing',
        item: 'raw_fish',
        units: 6,
        capacity: 6,
        blocked: false,
      },
      {
        id: 'kitchen',
        item: 'raw_fish',
        units: 0,
        capacity: 3,
        blocked: false,
      },
    ],
    [{ id: 'inn', bronze: 500, carryLimit: 0 }],
  );
  const farm = farmProduction(registry).create({
    town,
    owner: 'farm',
    employees: [],
    knowledge: {},
    bronze: 50,
    wage: 10,
    threshold: 0,
    target: 1,
    capacity: 8,
    seeds: { carrot: 0, potato: 0 },
  });
  return {
    revision: 0,
    fish,
    farm,
    cooked: 0,
    served: 0,
    fireStart: null,
    last: null,
  };
}

function requireCondition(value: unknown, reason: string): asserts value {
  if (!value) throw Error(reason);
}
function stock(state: InnState, id: string) {
  return state.farm.ledger.bins.find((b) => b.id === id)!;
}
function compact(ledger: DeliveryLedger) {
  ledger.requests = [];
  ledger.jobs = ledger.jobs.filter((j) => j.phase !== 'settled' && j.phase !== 'cancelled');
  ledger.accounts = ledger.accounts.filter(
    (a) =>
      (!a.id.startsWith('porter/') && !a.id.startsWith('resident/')) ||
      ledger.jobs.some((j) => j.worker === a.id),
  );
}
/** What a guest off the ferry pays for a fish: it covers the carrier, the cook and new fish. */
const FERRY_BRONZE_EACH = 30;
/**
 * A meal that is on for longer than a quarter of an hour (on a longer day) sees a new boat every quarter: its guests want fish
 * too. No meal of a day of 46 minutes is so long.
 */
function ferryGuests(s: InnState, tick: number) {
  const window = s.service?.window, job = s.fish.jobs[0];
  // The boat leaves with the end of the meal. And the village comes first: its own order never waits behind this one.
  const villageWaits = s.cooked === 0 && s.fireStart === null;
  if (job && isFerryOrder(job) && ['offered', 'queued'].includes(job.phase) && (!window || tick >= window.serviceEndTick || villageWaits)) {
    Object.assign(s.fish, applyDelivery(s.fish, tick, { town, kind: 'cancel', request: 'ferry gone', job: job.id, generation: job.generation }).state);
    compact(s.fish);
    if (s.ferry && villageWaits) s.ferry = { ...s.ferry, asked: s.ferry.asked - 1 };
    return;
  }
  // What was brought for them is eaten as soon as it is cooked, and pays the carrier, the cook and new fish.
  if (s.fireStart === null && s.cooked >= 3 && s.last && isFerryOrder({ id: s.last.job }) && s.ferry && s.ferryPaid !== s.last.job) {
    s.ferryPaid = s.last.job; s.cooked -= 3; s.served += 3; s.fish.accounts[0]!.bronze += 3 * FERRY_BRONZE_EACH;
  }
  if (!window || tick < window.openTick || tick >= window.serviceEndTick) return;
  const boats = Math.floor((tick - window.openTick) / REAL_QUARTER_TICKS), asked = s.ferry?.openTick === window.openTick ? s.ferry.asked : 0;
  if (boats <= asked || s.cooked === 0 || s.fish.jobs.length > 0 || s.fireStart !== null || s.fish.bins[0]!.units < 3 || s.fish.accounts[0]!.bronze < FERRY_WAGE) return;
  s.ferry = { openTick: window.openTick, asked: boats };
  s.fish = applyDelivery(s.fish, tick, {
    town, kind: 'offer', request: 'offer', job: FERRY_ORDER + s.revision, payer: 'inn', source: 'landing', destination: 'kitchen', quantity: 3, wage: FERRY_WAGE,
  }).state;
}
function review(s: InnState, registry: ContentRegistry, tick: number) {
  // Keep the next sitting's stock. At supper the house eats a partial batch that
  // nobody bought from since the preceding closing. A whole batch waits a full day,
  // from one supper to the next, so that a player has time to serve it.
  const end = s.service?.window.serviceEndTick;
  if (end !== undefined && s.fish.tick < end && tick >= end) {
    const supper = (s.service?.mealSlot ?? 2) === 2, whole = s.cooked === 3;
    if (supper && s.cooked > 0 && s.cooked <= 3 && s.servedAtClosing === s.served) {
      s.served += s.cooked;
      s.cooked = 0;
    }
    if (s.cooked === 0 || s.cooked > 3) delete s.servedAtClosing;
    else if (supper || !whole) s.servedAtClosing = s.served;
  }
  for (const ledger of [s.fish, s.farm.ledger]) {
    compact(ledger);
    Object.assign(ledger, applyDelivery(ledger, tick, { town, kind: 'advance', request: 'clock' }).state);
    const job = ledger.jobs[0];
    if (job?.phase === 'queued')
      Object.assign(
        ledger,
        applyDelivery(ledger, tick, {
          town,
          kind: 'reoffer',
          job: job.id,
          generation: job.generation,
          request: 'again',
        }).state,
      );
    compact(ledger);
  }
  if (s.service) syncInnService(registry, s, tick);
  if (s.fireStart !== null) {
    const batch = s.fish.bins[1]!.units > 0 ? Math.min(3, s.fish.bins[1]!.units) : 3;
    const result = cookSupper(registry, s.fireStart, batch, tick);
    if (result.cooked === batch) {
      s.fish.bins[1]!.units = 0;
      s.cooked += batch;
      s.fireStart = null;
    }
  }
  if (s.service) syncInnService(registry, s, tick);
  if (
    !s.fish.jobs.length &&
    s.fireStart === null &&
    s.cooked === 0 &&
    s.fish.bins[0]!.units >= 3 &&
    s.fish.accounts[0]!.bronze >= 30
  ) {
    s.fish = applyDelivery(s.fish, tick, {
      town,
      kind: 'offer',
      request: 'offer',
      job: 'supper/' + s.revision,
      payer: 'inn',
      source: 'landing',
      destination: 'kitchen',
      quantity: 3,
      wage: FERRY_WAGE,
    }).state;
  }
  ferryGuests(s, tick);
  s.farm.history = [];
  s.fish.requests = [];
  if (s.economy) quoteSupplies(s, tick);
}

// Server-only cart contract. Read the key after claim. Keep it with the cart
// across reconnect. A new attempt has a different lotId even for the same job.
// Commit state and the returned wage together in the caller's transaction.
export interface InnLot {
  townId: string;
  jobId: string;
  lotId: string;
  fromId: string;
  toId: string;
}
export function innLot(ledger: DeliveryLedger): InnLot | null {
  const j = ledger.jobs[0];
  return j
    ? {
        townId: ledger.town,
        jobId: j.id,
        lotId: j.id + '/' + j.generation,
        fromId: j.source,
        toId: j.destination,
      }
    : null;
}
export function transferInnLot(
  s: InnState,
  key: InnLot,
  action: 'dispatch' | 'receipt' | 'return',
  actor: string,
  tick: number,
  at: Attendance,
) {
  const ledger = key.fromId === 'landing' ? s.fish : s.farm.ledger;
  const expected = innLot(ledger);
  requireCondition(
    expected && Object.keys(expected).every((k) => key[k as keyof InnLot] === expected[k as keyof InnLot]),
    'Stale consignment',
  );
  const j = ledger.jobs[0]!;
  const kind = action === 'dispatch' ? 'pickup' : action === 'receipt' ? 'deliver' : 'return';
  requireCondition(
    j.phase ===
      (
        {
          pickup: 'assigned',
          deliver: 'carrying',
          return: 'returning',
        } as const
      )[kind],
    'Wrong delivery stage',
  );
  requireCondition(
    at(kind === 'deliver' ? 'kitchen' : ledger === s.fish ? 'landing' : 'farm'),
    'Go to the marked handover site',
  );
  const worker = 'porter/' + actor;
  // A stranded, expired consignment can be reclaimed at its source for no pay.
  const result = applyDelivery(ledger, tick, {
    town,
    request: 'transfer/' + s.revision,
    kind,
    job: j.id,
    generation: j.generation,
    worker: kind === 'return' ? j.worker! : worker,
    site: kind === 'deliver' ? j.destination : j.source,
  });
  Object.assign(ledger, result.state);
  if (result.receipt) {
    s.last = result.receipt;
    if (ledger === s.fish) s.fireStart = tick;
  }
  compact(ledger);
  if (s.economy) quoteSupplies(s, tick);
  return result.receipt;
}

export interface InnContext {
  tick: number;
  actor: string;
  at: Attendance;
  learned: boolean;
  debit: (item: string, count: number) => void;
  atService?: InnServiceAttendance;
  debitBronze?: (bronze: number) => void;
  requestId?: string;
}
export function runInn(
  registry: ContentRegistry,
  input: InnState,
  revision: number,
  action: string,
  ctx: InnContext,
) {
  if (action.startsWith('service/')) {
    const res = runInnServiceAction(registry, input, revision, action, ctx);
    review(res.state, registry, ctx.tick);
    return res;
  }
  requireCondition(input.revision === revision, 'Order changed. Check the board.');
  const s: InnState = JSON.parse(JSON.stringify(input));
  const { tick, actor, at, debit } = ctx;
  requireCondition(Number.isSafeInteger(revision + 1), 'Invalid order revision');
  s.revision++;
  review(s, registry, tick);
  let pay = 0;
  const request = String(s.revision);
  const worker = 'porter/' + actor;
  const ledger = action.startsWith('lunch/') ? s.farm.ledger : s.fish;
  const job = ledger.jobs[0];
  if (action.startsWith('supply/')) {
    pay = supplyOrder(s, action.slice(7), tick, at, debit);
    review(s, registry, tick);
    return { state: s, pay };
  }
  switch (action) {
    case 'check':
      // A read with no elapsed transition must not invalidate other players' commands.
      if (
        input.revision &&
        input.fireStart === s.fireStart &&
        JSON.stringify(input.service) === JSON.stringify(s.service) &&
        JSON.stringify(input.economy?.orders) === JSON.stringify(s.economy?.orders) &&
        JSON.stringify(input.fish.jobs) === JSON.stringify(s.fish.jobs) &&
        JSON.stringify(input.farm.ledger.jobs) === JSON.stringify(s.farm.ledger.jobs)
      )
        return { state: input, pay: 0 };
      break;
    case 'accept':
    case 'lunch/accept': {
      requireCondition(job?.phase === 'offered' && at('kitchen'), fillNames('Accept an open order at {first:npc:willow_cook}’s kitchen', registry.definitions));
      requireCondition(
        ![s.fish, s.farm.ledger].some((l) => l.jobs.some((j) => j.worker === worker)),
        'Finish your current order',
      );
      ledger.accounts.push({ id: worker, bronze: 0, carryLimit: 3 });
      Object.assign(
        ledger,
        applyDelivery(ledger, tick, {
          town,
          request,
          kind: 'claim',
          job: job.id,
          generation: job.generation,
          worker,
          expires: tick + lease,
        }).state,
      );
      break;
    }
    case 'refuse':
    case 'lunch/refuse':
      requireCondition(job?.worker === worker, 'Not your order');
      Object.assign(
        ledger,
        applyDelivery(ledger, tick, {
          town,
          request,
          kind: 'cancel',
          job: job.id,
          generation: job.generation,
        }).state,
      );
      break;
    case 'dispatch':
    case 'receipt':
    case 'return':
    case 'lunch/dispatch':
    case 'lunch/receipt':
    case 'lunch/return': {
      const key = innLot(ledger);
      requireCondition(key, 'No open order');
      pay =
        transferInnLot(
          s,
          key,
          action.endsWith('dispatch') ? 'dispatch' : action.endsWith('receipt') ? 'receipt' : 'return',
          actor,
          tick,
          at,
        )?.wage ?? 0;
      break;
    }
    case 'sell/apple':
    case 'sell/pear':
      pay = sellFruit(s, action === 'sell/apple' ? 'apple' : 'pear', ctx);
      break;
    case 'stock/tea': {
      requireCondition(at('kitchen') && (s.tea ?? 0) < teaCapacity, 'Tea shelf full or out of reach');
      debit('orchard_tea', 1);
      s.tea = (s.tea ?? 0) + 1;
      break;
    }
    case 'stock': {
      const bin = s.fish.bins[0]!;
      const held = job?.phase === 'carrying' || job?.phase === 'returning' ? 3 : 0;
      requireCondition(at('landing') && bin.units + held + 3 <= bin.capacity, 'Landing full or out of reach');
      debit('raw_fish', 3);
      bin.units += 3;
      break;
    }
    case 'serve':
      requireCondition(at('kitchen') && s.cooked === 3, 'Wait for three cooked fish at the kitchen');
      s.cooked = 0;
      s.served += 3;
      break;
    case 'plant':
    case 'harvest':
    case 'open':
    case 'cook':
    case 'lunch/serve':
    case 'restock': {
      requireCondition(s.farm.ledger.jobs[0]?.phase !== 'returning', 'Return the interrupted lunch first');
      const production = farmProduction(registry);
      requireCondition(at(action === 'lunch/serve' ? 'kitchen' : 'farm'), 'Visit the work site');
      const base = { town, resident: 'farm', request };
      if (action === 'plant') {
        for (const crop of ['carrot', 'potato'] as const) {
          const count = crop === 'carrot' ? 2 : 1;
          debit(crop + '_seeds', count);
          stock(s, 'item:' + crop + '_seeds').units += count;
          s.farm = production.apply(s.farm, tick, {
            ...base,
            request: request + crop,
            kind: 'plant',
            crop,
            count,
          });
        }
      } else if (action === 'harvest') {
        for (const crop of ['carrot', 'potato'] as const)
          s.farm = production.apply(s.farm, tick, {
            ...base,
            request: request + crop,
            kind: 'harvest',
            crop,
          });
        s.farm = production.apply(s.farm, tick, {
          ...base,
          kind: 'seal',
          quantity: 4,
        });
      } else {
        if (action === 'cook') s.farm.policy.knowledge.farm = ctx.learned ? ['pantry_lunch'] : [];
        s.farm = production.apply(s.farm, tick, {
          ...base,
          kind: action === 'lunch/serve' ? 'serve' : action,
        });
      }
      break;
    }
    default:
      throw Error('Unknown order action');
  }
  review(s, registry, tick);
  return { state: s, pay };
}

export function innBoard(s: InnState, actor: string, includeService = true, names: NamedDefinitions = NO_NAMES) {
  const line = (l: DeliveryLedger) => {
    const j = l.jobs[0];
    return j
      ? [
          j.id,
          j.phase,
          j.worker === 'porter/' + actor ? '(yours)' : j.worker ? '(taken)' : '',
          j.expires ? 'until tick ' + j.expires : '',
        ].join(' ')
      : 'no order';
  };
  const last = s.last;
  return [
    fillNames(`{first:npc:willow_cook}’s ${innMealTitle(s.service?.meal).toLowerCase()}${s.fish.jobs[0] && isFerryOrder(s.fish.jobs[0]) ? ' for guests off the ferry' : ''} · 30 bronze · `, names) + line(s.fish),
    teaNotice(s),
    careNotice(s),
    residentPayrollStatus(s),
    'Landing ' +
      s.fish.bins[0]!.units +
      '/6 raw fish · kitchen ' +
      s.fish.bins[1]!.units +
      ' raw · ' +
      s.cooked +
      ' cooked · ' +
      s.served +
      ' served · ' +
      s.fish.accounts[0]!.bronze +
      ' bronze',
    s.fireStart !== null
      ? 'Fire lit. Check after two minutes.'
      : s.cooked
        ? 'Serve supper to reopen orders.'
        : s.fish.accounts[0]!.bronze < 30
          ? 'Insufficient funds'
          : s.fish.bins[0]!.units < 3
            ? 'Landing needs fish'
            : '',
    ...(s.economy?.orders ?? []).map(
      (o) =>
        o.business +
        ' buying ' +
        o.quantity +
        ' ' +
        o.item +
        ' · ' +
        o.budgetBronze +
        ' bronze until tick ' +
        o.deadline,
    ),
    'Farm lunch · 10 bronze · ' + line(s.farm.ledger),
    s.farm.ledger.bins
      .filter((b) => !b.id.endsWith('_seeds'))
      .map((b) => b.id.replace('item:', '') + ' ' + b.units + '/' + b.capacity)
      .join(' · '),
    [
      s.farm.plots.length ? 'Crops planted · allow 15 min' : '',
      s.farm.barrel ? 'Barrel sealed · allow 30 min' : '',
      s.farm.shortage ??
        (!stock(s, 'farm:lunch').units && !s.farm.ledger.jobs.length && !stock(s, 'inn:pantry').units
          ? 'Lunch needed'
          : ''),
      s.farm.ledger.accounts[0]!.bronze + ' bronze',
    ]
      .filter(Boolean)
      .join(' · '),
    last
      ? 'Last receipt ' +
        last.job +
        ' · ' +
        last.quantity +
        ' ' +
        last.item +
        ' · ' +
        last.wage +
        ' bronze ' +
        (last.worker === 'porter/' + actor ? 'to you' : 'paid')
      : '',
    includeService && s.service ? innServiceBoardSuffix(s, actor, names) : '',
  ]
    .filter(Boolean)
    .join('\n');
}

interface EconomyCommand {
  town: string;
  revision: number;
  tick: number;
}

function beginEconomy(registry: ContentRegistry, input: InnState, cmd: EconomyCommand) {
  requireCondition(
    cmd.town === town &&
      input.fish.town === town &&
      input.farm.ledger.town === town &&
      input.farm.policy.town === town &&
      (!input.economy || input.economy.merchant.town === town),
    'Wrong town',
  );
  requireCondition(
    input.revision === cmd.revision && Number.isSafeInteger(cmd.revision + 1),
    'Order changed',
  );
  const state: InnState = JSON.parse(JSON.stringify(input));
  state.revision++;
  review(state, registry, cmd.tick);
  activateEconomy(state);
  return state;
}

/** Persist the returned snapshot in inn_supply. One authoritative attendance
 * sample per tick. No offline work is inferred from elapsed wall time. */
export function advanceEconomy(
  registry: ContentRegistry,
  input: InnState,
  cmd: EconomyCommand & EconomyAttendance,
) {
  const { tick } = cmd;
  const s = beginEconomy(registry, input, cmd);
  if (s.economy!.lastTick === tick) return input;
  s.economy!.lastTick = tick;
  workInputs(s, registry, tick, cmd);
  wholesale(s, tick);
  if (cmd.farm) workFarm(s, registry, tick, cmd.farm, cmd.day);
  if (cmd.kitchen) {
    kitchenShift(s, cmd.kitchen);
    workTea(s, registry, tick);
  }
  if (cmd.carrier) haul(s, tick, cmd.carrier);
  if (cmd.payroll) settleResidentShifts(s, registry, cmd.payroll);
  review(s, registry, tick);
  // Clock-only polls should not invalidate a player's displayed revision.
  if (input.economy) {
    const comparable = {
      ...s,
      revision: input.revision,
      economy: { ...s.economy!, lastTick: input.economy.lastTick },
      fish: { ...s.fish, tick: input.fish.tick },
      farm: {
        ...s.farm,
        ledger: { ...s.farm.ledger, tick: input.farm.ledger.tick },
      },
    };
    if (JSON.stringify(comparable) === JSON.stringify(input)) return input;
    // Fractional attendance must persist without expiring an open board.
    // Opening warrants and actual payments still change account balances.
    if (cmd.payroll && input.economy.payroll) {
      comparable.economy.payroll = input.economy.payroll;
      if (JSON.stringify(comparable) === JSON.stringify(input)) s.revision = input.revision;
    }
  }
  return s;
}

/** Commit state and apply restoreCenti to this resident together. Stale
 * revisions fail before any food or bronze is moved. */
export function purchaseHouseholdMeal(
  registry: ContentRegistry,
  input: InnState,
  cmd: EconomyCommand & {
    household: string;
    item: Meal;
    maxBronze: number;
  },
) {
  const s = beginEconomy(registry, input, cmd);
  const receipt = consumeMeal(s, registry, cmd.tick, cmd.household, cmd.item, cmd.maxBronze);
  review(s, registry, cmd.tick);
  return { state: s, receipt };
}

export function purchaseHouseholdDrink(
  registry: ContentRegistry,
  input: InnState,
  cmd: EconomyCommand & { household: string },
) {
  const state = beginEconomy(registry, input, cmd);
  const receipt = consumeTea(state, cmd.household);
  review(state, registry, cmd.tick);
  return { state, receipt };
}
