import { snapshot } from './snapshot.js';
import { processTopologyForObject, settleProcess } from '../behaviour/handlers/processors.js';
import { runtimeObjectProcessor } from '../content/processor-authority.js';
import { contentDefinitionsHash, type ContentRegistry } from '../content/registry.js';
import { runtimeCropDefinition } from '../content/runtime.js';
import { cropGrowthAt } from '../crops.js';
import type { ItemStack } from '../item-containers.js';
import { applyDelivery, createDeliveryLedger, type DeliveryCommand, type DeliveryLedger } from './ledger.js';
import { supplyGraph, traceSupply } from './supply.js';

const meal = 'item:pantry_lunch';
const source = 'farm:lunch';
const destination = 'inn:pantry';
type Crop = 'carrot' | 'potato';
type Plot = { crop: Crop; count: number; growth: number; watered: number; updated: number };
export interface ProductionOptions {
  town: string;
  owner: string;
  employees: string[];
  /** Runtime recipe kinds already learned by each cook. */
  knowledge: Record<string, readonly string[]>;
  bronze: number;
  wage: number;
  threshold: number;
  target: number;
  capacity: number;
  seeds: Record<Crop, number>;
}

type Work = { town: string; request: string; resident: string } & (
  | { kind: 'plant'; crop: Crop; count: number }
  | { kind: 'water' | 'harvest'; crop: Crop }
  | { kind: 'seal'; quantity: number }
  | { kind: 'open' | 'cook' | 'serve' | 'restock' }
);
export type ProductionCommand = Work | Exclude<DeliveryCommand, { kind: 'offer' }>;
export interface ProductionReceipt {
  town: string;
  resident: string;
  job: string;
  tick: number;
  kind: ProductionCommand['kind'];
  changes: { bin: string; item: string; delta: number }[];
  restoreCenti: number;
}
export interface ProductionState {
  contentHash: string;
  productionHash?: string;
  policy: ProductionOptions;
  ledger: DeliveryLedger;
  plots: Plot[];
  barrel: { quantity: number; start: number } | null;
  history: { request: string; digest: string; receipt: ProductionReceipt }[];
  shortage: string | null;
}

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

function bin(state: ProductionState, id: string) {
  const row = state.ledger.bins.find(b => b.id === id);
  check(row, 'unknown production bin');
  return row;
}

export function productionStock(state: ProductionState) {
  const { town, tick, bins, jobs } = state.ledger;
  return {
    town, tick, bins: bins.map(({ id: bin, item, units, capacity }) => ({ town, tick, bin, item, units, capacity })),
    deliveries: jobs.flatMap(j => j.receipt ? [{ ...j.receipt, resident: j.receipt.worker, bin: j.destination }] : []),
    receipts: state.history.map(h => snapshot(h.receipt)),
  };
}

// One player-owned business retains title at both sites. Only the wage changes hands.
// Reassess after stock changes or an explicit review. Never count queued/returning cargo as inbound.
function replenish(state: ProductionState, request: string) {
  const { target, threshold, wage, town } = state.policy;
  const { jobs, tick } = state.ledger;
  const active = jobs.filter(j => ['offered', 'assigned', 'carrying'].includes(j.phase));
  const cover = bin(state, destination).units + active.reduce((sum, j) => sum + j.quantity, 0);
  state.shortage = null;
  if (cover > threshold || cover >= target) return;
  const held = active.filter(j => j.phase !== 'carrying').reduce((sum, j) => sum + j.quantity, 0);
  const quantity = Math.min(target - cover, bin(state, source).units - held);
  if (!quantity) {
    state.shortage = 'insufficient stock';
    return;
  }
  try {
    state.ledger = applyDelivery(state.ledger, tick, {
      town, request: 'offer/' + request, kind: 'offer', job: 'lunch/' + request,
      payer: 'inn:budget', source, destination, quantity, wage,
    }).state;
  } catch (error) {
    if (!(error instanceof Error) || !['insufficient funds', 'blocked destination'].includes(error.message)) throw error;
    state.shortage = error.message;
  }
}

const compiled = new WeakMap<ContentRegistry, ReturnType<typeof compileFarm>>();

/** Compile the farm rules once for each content. Only the JSON state crosses a save boundary. */
export function farmProduction(registry: ContentRegistry) {
  let farm = compiled.get(registry);
  if (farm === undefined) compiled.set(registry, farm = compileFarm(registry));
  return farm;
}

function compileFarm(registry: ContentRegistry) {
  const trace = traceSupply(supplyGraph(registry, { incomplete: true }), meal);
  const recipe = trace.methods.find(m => m.id === 'recipe:pantry_lunch');
  const barrel = runtimeObjectProcessor(registry, { kind: 'barrel' });
  const topology = barrel && processTopologyForObject(barrel.object);
  const process = barrel?.definitions.find(d => d.id === 'process:preserve_carrot');
  const food = registry.items.get(meal)?.food;
  check(recipe && !recipe.station && !recipe.skill && recipe.outputs[0]?.item === meal && food,
    'unsupported lunch recipe');
  check(barrel?.adapter === 'barrel' && topology && process && process.input.item === 'item:carrot'
    && process.outputs.length === 1 && trace.methods.some(m => m.id === process.id), 'missing preserving barrel');
  const { minimumBatch, maximumBatch, ticksPerUnit } = barrel.processor;
  check(minimumBatch && maximumBatch && ticksPerUnit === process.ticksPerUnit, 'invalid barrel policy');
  // Keep the dependency set aligned with the bins and methods compiled above.
  // A new ship or story should not strand an already planted crop.
  const productionHash = contentDefinitionsHash([
    barrel.object,
    ...trace.items.map(item => registry.items.get(item.id)!),
    ...trace.methods.map(method => {
      const definition = registry.definitions.get(method.id);
      check(definition, 'missing production method');
      return definition;
    }),
  ]);

  function create(policy: ProductionOptions): ProductionState {
    const { town, owner, employees, bronze, capacity, threshold, target, wage } = policy;
    check([threshold, target, wage].every(Number.isSafeInteger) && threshold >= 0 && threshold < target
      && target <= capacity && wage > 0, 'invalid restock policy');
    const bins = trace.items.map(({ id: item, disposition }) => {
      const definition = registry.items.get(item);
      check(disposition === 'ordinary' && definition && capacity <= definition.maxStack, 'unsupported stock');
      const units = item === 'item:carrot_seeds' ? policy.seeds.carrot
        : item === 'item:potato_seeds' ? policy.seeds.potato : 0;
      return { id: item === meal ? source : item, item, units, capacity, blocked: false };
    });
    bins.push({ id: destination, item: meal, units: 0, capacity, blocked: false });
    const ledger = createDeliveryLedger(town, bins, [
      { id: 'inn:budget', bronze, carryLimit: 0 },
      ...[owner, ...employees].map(id => ({ id, bronze: 0, carryLimit: capacity })),
    ]);
    return { contentHash: registry.contentHash, productionHash, policy: snapshot(policy), ledger,
      plots: [], barrel: null, history: [], shortage: null };
  }

  const apply = (input: ProductionState, tick: number, command: ProductionCommand): ProductionState => {
    const { town, request, kind } = command;
    // Older saves must first be loaded against their original registry.
    const compatible = input.productionHash === undefined
      ? input.contentHash === registry.contentHash : input.productionHash === productionHash;
    check(town === input.ledger.town && request.trim() && compatible, 'invalid context');
    const digest = JSON.stringify(command, Object.keys(command).sort());
    const prior = input.history.find(h => h.request === request);
    if (prior) {
      check(prior.digest === digest, 'request ID reused');
      return input;
    }
    const state = snapshot(input);
    state.contentHash = registry.contentHash;
    state.productionHash = productionHash;
    const { owner, employees, knowledge } = state.policy;
    const resident = 'resident' in command ? command.resident : 'worker' in command ? command.worker : owner;
    check(resident === owner || employees.includes(resident), 'unknown resident');
    const delivery = 'resident' in command ? { town, kind: 'advance' as const } : command;
    state.ledger = applyDelivery(input.ledger, tick, { ...delivery, request: 'step/' + request }).state;

    function move(id: string, delta: number) {
      const row = bin(state, id);
      check(!row.blocked, 'blocked bin');
      check(row.units + delta >= 0, 'missing ' + row.item);
      // Keep the departure slot free until settlement or physical return.
      const returning = state.ledger.jobs.reduce((n, j) => n + (j.source === id
        && (j.phase === 'carrying' || j.phase === 'returning') ? j.quantity : 0), 0);
      check(row.units + delta + returning <= row.capacity, 'full ' + id);
      row.units += delta;
    }

    if ('crop' in command) {
      const { crop } = command;
      const def = runtimeCropDefinition(registry, crop);
      check(def && trace.methods.some(m => m.id === 'crop:' + crop), 'unknown crop');
      const plot = state.plots.find(p => p.crop === crop);
      if (kind === 'plant') {
        check(!plot && Number.isSafeInteger(command.count) && command.count > 0, 'invalid planting');
        move('item:' + def.seedItemKind, -command.count);
        state.plots.push({ crop, count: command.count, growth: 0, updated: tick, watered: tick });
      } else {
        check(plot, 'empty plot');
        const growth = cropGrowthAt(def, BigInt(plot.growth), BigInt(plot.updated), BigInt(plot.watered), BigInt(tick));
        if (kind === 'water') {
          Object.assign(plot, { growth: Number(growth.growthTicks), updated: tick, watered: tick });
        } else {
          check(growth.mature, 'immature crop');
          move('item:' + def.harvestItemKind, plot.count * def.harvestQuantity);
          state.plots.splice(state.plots.indexOf(plot), 1);
        }
      }
    } else if (kind === 'seal') {
      const { quantity } = command;
      check(!state.barrel && Number.isSafeInteger(quantity) && quantity >= minimumBatch
        && quantity <= maximumBatch && quantity % process.input.count === 0, 'invalid batch');
      move(process.input.item, -quantity);
      state.barrel = { quantity, start: tick };
    } else if (kind === 'open') {
      check(state.barrel, 'empty barrel');
      const slots = Array<ItemStack | null>(topology.slotCount).fill(null);
      slots[topology.inputSlots[0]!] = { itemKind: process.input.item.slice(5), quantity: state.barrel.quantity };
      const result = settleProcess([process], 'barrel', { slots, startTick: BigInt(state.barrel.start) }, BigInt(tick),
        { topology: topology, minimumBatch: minimumBatch, maximumBatch: maximumBatch, ticksPerUnit: BigInt(ticksPerUnit) });
      const output = result.slots[topology.outputSlots[0]!];
      check(result.completed && output, 'barrel not ready');
      move('item:' + output.itemKind, output.quantity);
      state.barrel = null;
    } else if (kind === 'cook') {
      check(!recipe.knowledge || (Object.prototype.hasOwnProperty.call(knowledge, resident)
        && knowledge[resident]?.includes(recipe.id.slice(7))), 'recipe not learned');
      for (const q of recipe.inputs) move(q.item, -q.count);
      move(source, recipe.outputs[0]!.count);
    } else if (kind === 'serve') {
      move(destination, -1);
    }
    if (kind === 'cook' || kind === 'serve' || kind === 'restock') replenish(state, request);
    const changes = state.ledger.bins.flatMap(row => {
      const delta = row.units - bin(input, row.id).units;
      return delta ? [{ bin: row.id, item: row.item, delta }] : [];
    });
    const offered = state.ledger.jobs[input.ledger.jobs.length];
    const job = 'job' in command ? command.job : offered?.id ?? request;
    state.history.push({ request, digest, receipt: { town, tick, job, resident, kind, changes,
      restoreCenti: kind === 'serve' ? food.restoreCenti : 0 } });
    return state;
  };
  return { create, apply, trace };
}

// Public production entry point also serves consumers of the town supply book.
export { marketPrice, replenishOrders, spendable, type Shortage, type SupplyItem } from './economy.js';
