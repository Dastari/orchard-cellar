/** LW-01. Offline scenario only. No connections, wall clock, or production writes. */
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  AUTHORITY_HZ, AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, dayProgressAtClockTime,
  processTopologyForObject, runtimeMaxStack, runtimeObjectProcessor, settleProcess,
  type ItemStack,
} from '@orchard/sim';

const registry = bootstrapContentRegistry();
const atHour = (hour: number) => Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY);
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function kitchen() {
  const fire = runtimeObjectProcessor(registry, { kind: 'cooking_fire' });
  if (fire?.adapter !== 'campfire_cooking') throw new Error('Missing cooking fire');
  const topology = processTopologyForObject(fire.object);
  const fish = fire.definitions.find(recipe => recipe.id === 'process:cook_fish');
  if (!topology || topology.inputSlots.length !== 1 || topology.outputSlots.length !== 1
    || fish?.input.item !== 'item:raw_fish' || fish.input.count !== 1
    || fish.outputs.length !== 1 || fish.outputs[0]?.item !== 'item:cooked_fish'
    || fish.outputs[0].count !== 1) throw new Error('Review the supper fixture against the fish recipe');
  return { fire, topology, fish };
}

const { fire, topology, fish } = kitchen();
const input = topology.inputSlots[0]!;
const output = topology.outputSlots[0]!;
const deliveryTick = atHour(14) + 20 * AUTHORITY_HZ;
const supperTick = atHour(18);

function district(id: string, cookId: string, innkeeperId: string, routeOpen: boolean) {
  // Both towns deliberately use identical local site and room IDs.
  return {
    id, routeOpen, sites: ['pier', 'store', 'kitchen'],
    rooms: { east: cookId, west: innkeeperId },
    bookings: 6, pierRaw: 3, inboundCooked: 1, pantryCooked: 2,
    budgetBronze: 500, porterBronze: 0, served: 0,
    slots: Array<ItemStack | null>(topology.slotCount).fill(null),
    startedTick: null as number | null,
  };
}

export function supperFixture(blocked = true) {
  const cook = registry.npcs.get('npc:willow_cook');
  const keeper = registry.npcs.get('npc:willow_innkeeper');
  const inn = registry.spaces.get('space:willow_inn');
  if (!inn || !cook || !keeper || cook.home.spaceId !== inn.spaceId || keeper.home.spaceId !== inn.spaceId) {
    throw new Error('Willowharbour inn roster changed');
  }
  return {
    version: 1, contentHash: registry.contentHash, hz: AUTHORITY_HZ, ticksPerDay: AUTHORITY_TICKS_PER_DAY,
    cookTicks: fish.ticksPerUnit, deliveryTick, supperTick, porterFeeBronze: 30,
    towns: [
      district('willowharbour', cook.runtimeId, keeper.runtimeId, !blocked),
      district('control', 'control-cook', 'control-keeper', true),
    ],
  };
}

type Fixture = ReturnType<typeof supperFixture>;
type Town = Fixture['towns'][number];

function settle(town: Town, tick: number) {
  const result = settleProcess(fire.definitions, fire.adapter, {
    slots: town.slots, lit: true,
    startTick: town.startedTick === null ? undefined : BigInt(town.startedTick),
  }, BigInt(tick), {
    topology, catchUpCap: fire.processor.catchUpCap,
    maxStackForItem: kind => runtimeMaxStack(registry, kind),
  });
  town.slots = [...result.slots];
  town.startedTick = result.startTick === undefined ? null : Number(result.startTick);
}

function balances(town: Town) {
  return {
    portions: town.pierRaw + town.inboundCooked + town.pantryCooked + town.served
      + town.slots.reduce((sum, stack) => sum + (stack?.quantity ?? 0), 0),
    bronze: town.budgetBronze + town.porterBronze,
  };
}

// Scripted deliveries stand in for future town jobs. Only cooking uses the game
// processor. A closed road retains goods at the pier and pays no porter.
function handoff(town: Town, fixture: Fixture) {
  const shortfall = town.bookings - town.pantryCooked - town.inboundCooked;
  town.pantryCooked += town.inboundCooked;
  town.inboundCooked = 0;
  if (!town.routeOpen || shortfall <= 0 || town.budgetBronze < fixture.porterFeeBronze) return;
  const quantity = Math.min(shortfall, town.pierRaw, runtimeMaxStack(registry, 'raw_fish') ?? 0);
  if (!quantity) return;
  town.pierRaw -= quantity;
  town.budgetBronze -= fixture.porterFeeBronze;
  town.porterBronze += fixture.porterFeeBronze;
  town.slots[input] = { itemKind: 'raw_fish', quantity };
}

function serve(town: Town) {
  town.pantryCooked += town.slots[output]?.quantity ?? 0;
  town.slots[output] = null;
  town.served = Math.min(town.bookings, town.pantryCooked);
  town.pantryCooked -= town.served;
}

function timeline(fixture: Fixture) {
  return [
    { tick: fixture.deliveryTick, action: 'handoff' },
    { tick: fixture.deliveryTick + fixture.cookTicks, action: 'inspect' },
    { tick: fixture.supperTick, action: 'serve' },
  ] as const;
}

export function startReplay(fixture: Fixture) {
  if (fixture.contentHash !== registry.contentHash || fixture.cookTicks !== fish.ticksPerUnit
    || fixture.hz !== AUTHORITY_HZ || fixture.ticksPerDay !== AUTHORITY_TICKS_PER_DAY) {
    throw new Error('Replay content or timing changed');
  }
  if (fixture.deliveryTick + fixture.cookTicks > fixture.supperTick) throw new Error('Invalid supper timeline');
  if (new Set(fixture.towns.map(town => town.id)).size !== fixture.towns.length) {
    throw new Error('Duplicate town ID');
  }
  return { fixtureHash: digest(fixture), cursor: 0, towns: structuredClone(fixture.towns) };
}
type Replay = ReturnType<typeof startReplay>;

export function advanceReplay(fixture: Fixture, state: Replay) {
  if (state.fixtureHash !== digest(fixture)) throw new Error('Fixture mismatch');
  const event = timeline(fixture)[state.cursor];
  if (!event) throw new Error('No remaining supper event');
  const towns = structuredClone(state.towns);
  for (const town of towns) {
    const initial = fixture.towns.find(seed => seed.id === town.id);
    if (!initial) throw new Error('Unknown town');
    if (event.action === 'handoff') handoff(town, fixture);
    settle(town, event.tick);
    if (event.action === 'serve') serve(town);
    const before = balances(initial);
    const after = balances(town);
    if (before.portions !== after.portions || before.bronze !== after.bronze) {
      throw new Error('Unbalanced supper ledger for ' + town.id);
    }
  }
  return { ...state, cursor: state.cursor + 1, towns };
}

export function restoreReplay(fixture: Fixture, serialized: string): Replay {
  // Tiny fixture, so verify the whole prefix against a clean run. Never accept
  // caller-provided inventory, clock or balances as the expected result.
  const saved = JSON.parse(serialized);
  if (!Number.isInteger(saved?.cursor) || saved.cursor < 0 || saved.cursor > timeline(fixture).length) {
    throw new Error('Invalid replay cursor');
  }
  let state = startReplay(fixture);
  while (state.cursor < saved.cursor) state = advanceReplay(fixture, state);
  if (digest(state) !== digest(saved)) throw new Error('Checkpoint mismatch');
  return saved;
}

export function runSupper(fixture: Fixture) {
  let state = startReplay(fixture);
  const trace = timeline(fixture).map(event => {
    state = advanceReplay(fixture, state);
    return { ...event, checkpoint: state };
  });
  const snapshot = trace[1]!.checkpoint;
  const restored = advanceReplay(fixture, restoreReplay(fixture, JSON.stringify(snapshot)));
  if (digest(restored) !== digest(state)) throw new Error('Restore diverged');
  return { fixture, trace, finalHash: digest(state) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify({
    source: 'offline bootstrap registry',
    population: [...registry.npcs.values()].filter(npc => !npc.mount && !npc.retired)
      .map(({ id, runtimeId, home, ai }) => ({ id, runtimeId, home, routine: ai.kind })),
    catalogue: { items: registry.items.size, recipes: registry.recipes.size, processes: registry.processes.size },
    open: runSupper(supperFixture(false)),
    disrupted: runSupper(supperFixture(true)),
  }, null, 2));
}
