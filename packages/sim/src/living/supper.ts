import { processTopologyForObject, settleProcess } from '../behaviour/handlers/processors.js';
import { runtimeObjectProcessor } from '../content/processor-authority.js';
import type { ContentRegistry } from '../content/registry.js';
import { runtimeMaxStack } from '../content/runtime.js';
import type { ItemStack } from '../item-containers.js';
import { AUTHORITY_HZ } from '../net-timing.js';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../time.js';
import { createResident, stepResident, type Opportunity } from './intentions.js';
import { applyDelivery, createDeliveryLedger, type DeliveryCommand } from './ledger.js';
import { validateTownPlan, type TownPlan } from './towns.js';

export type SupperScenario = 'normal' | 'tired' | 'blocked' | 'interrupted';

const atHour = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);
const start = atHour(14);
const service = atHour(18);
const journey = 20 * AUTHORITY_HZ;

// Project the receiving bin through the shared cooking fire. Keep the delivery
// snapshot separate from the supper snapshot so neither can be spent twice.
function cook(registry: ContentRegistry, tick: number, quantity: number) {
  const fire = runtimeObjectProcessor(registry, { kind: 'cooking_fire' });
  const topology = fire && processTopologyForObject(fire.object);
  if (fire?.adapter !== 'campfire_cooking' || !topology || topology.inputSlots.length !== 1
    || topology.outputSlots.length !== 1) throw new Error('Unexpected supper kitchen');
  const slots = Array<ItemStack | null>(topology.slotCount).fill(null);
  slots[topology.inputSlots[0]!] = { itemKind: 'raw_fish', quantity };
  const result = settleProcess(fire.definitions, fire.adapter,
    { slots, lit: true, startTick: BigInt(tick) }, BigInt(service), {
      topology, catchUpCap: fire.processor.catchUpCap,
      maxStackForItem: item => runtimeMaxStack(registry, item),
    });
  const output = result.slots[topology.outputSlots[0]!];
  return { cooked: output?.itemKind === 'cooked_fish' ? output.quantity : 0,
    remaining: result.slots[topology.inputSlots[0]!]?.quantity ?? 0 };
}

/** Offline comparison with the LW-01 fixture. Both potential porters start at
 * the landing. Walking time is fixed until exterior navigation is available. */
export function rehearseSupper(registry: ContentRegistry, plan: TownPlan, scenario: SupperScenario) {
  validateTownPlan(registry, plan);
  const town = 'willowharbour';
  const district = plan.towns.find(t => t.id === town);
  if (!district || !['landing', 'kitchen'].every(id => district.sites.some(s => s.id === id))) {
    throw new Error('Missing supper sites');
  }

  const job = 'supper-fish';
  const quantity = 3;
  const wage = 30;
  const porters = ['willow_resident_orchard', 'willow_resident_farmer'].map((role, priority) => {
    const actor = registry.npcs.get('npc:' + role);
    if (!actor || actor.retired || actor.mount) throw new Error('Missing porter ' + role);
    const tired = scenario === 'tired' && priority === 0;
    const state = { ...createResident(Number(actor.runtimeId), { energy: tired ? 100 : 800 }), tick: start - 1 };
    const offers: Opportunity[] = [
      { id: job, activity: 'service', durationTicks: journey, wages: wage, fit: priority === 0 ? 90 : 60,
        ...(scenario === 'blocked' && { blocked: 'road closed' }) },
      { id: 'bed', activity: 'sleep', durationTicks: 6000 },
    ];
    const decision = stepResident(state, { day: 0, offers });
    return { id: actor.runtimeId, name: actor.displayName, decision, offers };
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
  const run = (tick: number, command: DeliveryCommand) => {
    state = applyDelivery(state, tick, command).state;
  };
  const demand = { town, job };
  run(start, { ...demand, kind: 'offer', request: 'offer', payer: 'inn',
    source: 'landing', destination: 'kitchen', quantity, wage });

  let interruption: string | null = null;
  if (winner) {
    const attempt = { ...demand, worker: winner.id, generation: 1 };
    run(start, { ...attempt, kind: 'claim', request: 'claim', expires: start + journey + 1 });
    run(start, { ...attempt, kind: 'pickup', request: 'pickup', site: 'landing' });
    let resident = winner.decision.resident;
    while (resident.tick < start + journey) {
      const exhausted = scenario === 'interrupted' && resident.tick + 1 === start + journey / 2;
      const result = stepResident(resident, { day: 0, offers: resident.tick + 1 === start + journey ? [] : winner.offers,
        ...(exhausted && { events: { energy: -800 } }) });
      resident = result.resident;
      if (result.interrupted === job) {
        interruption = result.reason;
        run(resident.tick, { ...demand, generation: 1, kind: 'cancel', request: 'cancel' });
        // Retrace the elapsed part of the trip before releasing the carried lot.
        run(resident.tick + (resident.tick - start), { ...attempt, generation: 2, kind: 'return',
          request: 'return', site: 'landing' });
        break;
      }
      if (result.completed === job) {
        run(resident.tick, { ...attempt, kind: 'deliver', request: 'deliver', site: 'kitchen' });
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
  const { cooked, remaining } = receipt ? cook(registry, receipt.tick, received) : { cooked: 0, remaining: 0 };
  const landing = state.bins[0]!.units;
  if (landing + remaining + cooked !== quantity
    || state.accounts.reduce((sum, account) => sum + account.bronze, 0) !== district.budgetBronze) {
    throw new Error('Unbalanced supper');
  }
  return {
    scenario, start, service, selected: winner?.name ?? null, interruption, receipt,
    accounts: state.accounts.map(({ id, bronze }) => ({ id, bronze })),
    bids: porters.map(({ name, id, decision }) => ({ name, id, preferred: decision.resident.current?.offer.id,
      reason: decision.reason, rejected: decision.rejected })),
    landing, remaining, cooked, served: 2 + 1 + cooked,
  };
}
