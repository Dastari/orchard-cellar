import { processTopologyForObject, settleProcess } from '../behaviour/handlers/processors.js';
import { runtimeObjectProcessor } from '../content/processor-authority.js';
import type { ContentRegistry } from '../content/registry.js';
import { runtimeMaxStack } from '../content/runtime.js';
import type { ItemStack } from '../item-containers.js';
import { AUTHORITY_HZ } from '../net-timing.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../time.js';
import { createResident, stepResident, type Opportunity } from './intentions.js';
import { applyDelivery, createDeliveryLedger, type DeliveryCommand } from './ledger.js';
import { whoCanServe, type rehearseShifts } from './shifts.js';
import { validateTownPlan, type TownPlan } from './towns.js';

export type SupperScenario = 'normal' | 'tired' | 'blocked' | 'interrupted';

const atHour = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);
const regularOffer = atHour(14);
const service = atHour(18);
// The original fixed trip remains available for LW-01 comparisons.
const baselineLeg = 10 * AUTHORITY_HZ;
export interface SupperTravel {
  /** Authority ticks by porter runtime ID. Missing or null means unreachable. */
  approach: Readonly<Record<string, number | null>>;
  toDesk: number;
  toKitchen: number;
  /** The inn exit and entrance occupy different tiles. */
  returnFromKitchen?: number;
}

function tripFor(id: string, travel: SupperTravel | null | undefined) {
  if (travel === null) return null;
  if (!travel) return { approach: 0, toDesk: baselineLeg, duration: 2 * baselineLeg };
  const approach = travel.approach[id];
  if (approach == null) return null;
  const { toDesk, toKitchen } = travel;
  if (![approach, toDesk, toKitchen].every(Number.isSafeInteger) || approach < 0 || toDesk <= 0 || toKitchen <= 0) {
    throw new Error('Invalid supper travel time');
  }
  const duration = approach + toDesk + toKitchen;
  if (duration >= service - regularOffer) return null;
  return { approach, toDesk, duration };
}

// Project the receiving bin through the shared cooking fire. Keep the delivery
// snapshot separate from the supper snapshot so neither can be spent twice.
export function cookSupper(registry: ContentRegistry, tick: number, quantity: number, until = service) {
  const fire = runtimeObjectProcessor(registry, { kind: 'cooking_fire' });
  const topology = fire && processTopologyForObject(fire.object);
  if (fire?.adapter !== 'campfire_cooking' || !topology || topology.inputSlots.length !== 1
    || topology.outputSlots.length !== 1) throw new Error('Unexpected supper kitchen');
  const slots = Array<ItemStack | null>(topology.slotCount).fill(null);
  slots[topology.inputSlots[0]!] = { itemKind: 'raw_fish', quantity };
  const result = settleProcess(fire.definitions, fire.adapter,
    { slots, lit: true, startTick: BigInt(tick) }, BigInt(until), {
      topology, catchUpCap: fire.processor.catchUpCap,
      maxStackForItem: item => runtimeMaxStack(registry, item),
    });
  const output = result.slots[topology.outputSlots[0]!];
  return { cooked: output?.itemKind === 'cooked_fish' ? output.quantity : 0,
    remaining: result.slots[topology.inputSlots[0]!]?.quantity ?? 0 };
}

/** Omit travel for the original comparison. Explicit null closes the delivery route. */
export function rehearseSupper(registry: ContentRegistry, plan: TownPlan, scenario: SupperScenario,
  travel?: SupperTravel | null, dispatch: 'regular' | 'planned' = 'regular',
  attendance?: ReturnType<typeof rehearseShifts>) {
  validateTownPlan(registry, plan);
  const town = 'willowharbour';
  const district = plan.towns.find(t => t.id === town);
  if (!district || !['landing', 'kitchen'].every(id => district.sites.some(s => s.id === id))) {
    throw new Error('Missing supper sites');
  }

  const job = 'supper-fish';
  const quantity = 3;
  const wage = 30;
  const candidates = ['willow_resident_orchard', 'willow_resident_farmer'].map(role => {
    const actor = registry.npcs.get('npc:' + role);
    if (!actor || actor.retired || actor.mount) throw new Error('Missing porter ' + role);
    return { actor, trip: tripFor(actor.runtimeId, travel) };
  });
  let start = regularOffer;
  if (dispatch === 'planned' && candidates.some(p => p.trip)) {
    // Reserve time for a substitute as well as the preferred worker. The
    // cooking fire still determines real output from the final receipt.
    const fish = runtimeObjectProcessor(registry, { kind: 'cooking_fire' })?.definitions
      .find(def => def.input.item === 'item:raw_fish');
    if (!fish) throw new Error('Missing supper process');
    const lead = Math.ceil(quantity / fish.input.count) * fish.ticksPerUnit;
    const longest = Math.max(...candidates.map(p => p.trip?.duration ?? 0));
    start = Math.min(regularOffer, service - lead - longest);
    if (start < 1) throw new Error('Supper requires an earlier service day');
  }
  const porters = candidates.map(({ actor, trip }, priority) => {
    const tired = scenario === 'tired' && priority === 0;
    const state = { ...createResident(Number(actor.runtimeId), { energy: tired ? 100 : 800 }), tick: start - 1 };
    const offers: Opportunity[] = [
      { id: job, activity: 'service', durationTicks: trip?.duration ?? 1, wages: wage, fit: priority === 0 ? 90 : 60,
        ...((scenario === 'blocked' || !trip) && { blocked: 'road closed' }) },
      { id: 'bed', activity: 'sleep', durationTicks: 6000 },
    ];
    const decision = stepResident(state, { day: 0, offers });
    return { id: actor.runtimeId, name: actor.displayName, decision, offers, trip };
  });
  // Only willing candidates enter arbitration. A losing bid never starts a shift.
  const willing = porters.filter(p => p.decision.resident.current?.offer.id === job);
  willing.sort((a, b) => b.decision.candidates[0]!.points - a.decision.candidates[0]!.points
    || Number(a.id) - Number(b.id));
  const winner = willing[0];
  let state = createDeliveryLedger(town, [
    { id: 'landing', item: 'raw_fish', units: quantity, capacity: quantity, blocked: false },
    { id: 'kitchen', item: 'raw_fish', units: 0, capacity: quantity, blocked: false },
  ], [
    { id: 'inn', bronze: district.budgetBronze, carryLimit: 0 },
    ...porters.map(({ id }) => ({ id, bronze: 0, carryLimit: quantity })),
  ]);
  const timeline: { tick: number; event: DeliveryCommand['kind'] | 'desk'; landing: number; kitchen: number }[] = [];
  const record = (tick: number, event: typeof timeline[number]['event']) =>
    timeline.push({ tick, event, landing: state.bins[0]!.units, kitchen: state.bins[1]!.units });
  const run = (tick: number, command: DeliveryCommand) => {
    state = applyDelivery(state, tick, command).state;
    record(tick, command.kind);
  };
  const demand = { town, job };
  run(start, { ...demand, kind: 'offer', request: 'offer', payer: 'inn',
    source: 'landing', destination: 'kitchen', quantity, wage });

  let interruption: string | null = null;
  if (winner) {
    const attempt = { ...demand, worker: winner.id, generation: 1 };
    if (!winner.trip) throw new Error('Claimed unreachable delivery');
    const pickup = start + winner.trip.approach;
    const desk = pickup + winner.trip.toDesk;
    const arrival = start + winner.trip.duration;
    run(start, { ...attempt, kind: 'claim', request: 'claim', expires: arrival + 1 });
    const collect = () => {
      if (attendance && !whoCanServe(attendance, town, 'landing', pickup)) {
        interruption = 'landing vacant';
        run(pickup, { ...demand, generation: 1, kind: 'cancel', request: 'cancel' });
      } else {
        run(pickup, { ...attempt, kind: 'pickup', request: 'pickup', site: 'landing' });
      }
    };
    if (pickup === start) collect();
    let resident = winner.decision.resident;
    while (!interruption && resident.tick < arrival) {
      const exhausted = scenario === 'interrupted' && resident.tick + 1 === desk;
      const result = stepResident(resident, { day: 0, offers: resident.tick + 1 === arrival ? [] : winner.offers,
        ...(exhausted && { events: { energy: -800 } }) });
      resident = result.resident;
      if (resident.tick === desk) record(desk, 'desk');
      if (result.interrupted === job) {
        interruption = result.reason;
        run(resident.tick, { ...demand, generation: 1, kind: 'cancel', request: 'cancel' });
        // Only the carried part of the route must be retraced. An interrupted
        // approach has no cargo and the cancellation has already released it.
        if (resident.tick > pickup) {
          run(resident.tick + (resident.tick - pickup), { ...attempt, generation: 2, kind: 'return',
            request: 'return', site: 'landing' });
        }
        break;
      }
      if (resident.tick === pickup) collect();
      if (result.completed === job) {
        if (attendance && !whoCanServe(attendance, town, 'kitchen', arrival)) {
          const back = travel?.returnFromKitchen;
          if (!back || !Number.isSafeInteger(back) || back < 1) throw new Error('Missing kitchen return route');
          interruption = 'kitchen vacant';
          run(arrival, { ...demand, generation: 1, kind: 'cancel', request: 'cancel' });
          run(arrival + back, { ...attempt, generation: 2, kind: 'return', request: 'return', site: 'landing' });
        } else {
          run(resident.tick, { ...attempt, kind: 'deliver', request: 'deliver', site: 'kitchen' });
        }
        break;
      }
    }
  } else {
    run(service, { ...demand, generation: 1, kind: 'cancel', request: 'unfilled' });
  }

  const { receipt, phase } = state.jobs[0]!;
  const received = state.bins[1]!.units;
  if ((receipt?.quantity ?? 0) !== received || !['settled', 'cancelled'].includes(phase)) {
    throw new Error('Unresolved custody');
  }
  const { cooked, remaining } = receipt ? cookSupper(registry, receipt.tick, received) : { cooked: 0, remaining: 0 };
  const landing = state.bins[0]!.units;
  if (landing + remaining + cooked !== quantity
    || state.accounts.reduce((sum, account) => sum + account.bronze, 0) !== district.budgetBronze) {
    throw new Error('Unbalanced supper');
  }
  return {
    scenario, dispatch, start, service, timeline, selected: winner?.name ?? null, interruption, receipt,
    accounts: state.accounts.map(({ id, bronze }) => ({ id, bronze })),
    bids: porters.map(({ name, id, decision }) => ({ name, id, preferred: decision.resident.current?.offer.id,
      reason: decision.reason, rejected: decision.rejected })),
    landing, remaining, cooked, served: 2 + 1 + cooked,
  };
}
