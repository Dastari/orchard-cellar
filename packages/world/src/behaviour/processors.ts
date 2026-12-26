import { chance, type ChanceDb } from '../chance.js';
import {
  barrelCellarBatchCapacity, wineYeastActive, wineYeastCredit,
  contentsOf,
  stationLabel,
  cleanPourPercent,
  cooperedBatch,
  COOPER_RANKS,
  pressTicks,
  statelessRoll,
  farmingBarrelTicks,
  barrelCellarCureTicks,
  estateVintageTier,
  processTopologyForObject,
  runtimeProcessorCompletionRewards,
  settleProcess,
  stationFireRules,
  stationFireView,
  runtimeItemEconomy,
  runtimeObjectProcessor,
  type FireRates,
  type HomesteadUpgradeMechanic,
  type IndustrySkillEffects,
  type CellarProcessorInterface,
  type ItemStack,
  type ProcessAdapter,
  type ProcessContentDefinition,
  type ProcessTopology,
  type ObjectContentDefinition,
  type PlayerStatisticKind,
  type SkillTrack,
  type ContentRegistry,
  type StationFireState,
  type StationFireStatus,
} from '@orchard/sim';

import type { WorldPlaceableRow, WorldReducerContext } from '../index.js';

type WorldIdentity = WorldReducerContext['sender'];

/** One occupied `placeable_container_cell` row; a missing index is an empty cell. */
interface PlaceableCellRow {
  readonly index: number;
  readonly itemKind: string;
  readonly quantity: number;
  readonly durability: number;
  readonly lit: boolean;
  readonly label?: string | undefined;
}

export interface ProcessorBehaviourDependencies {
  /** Active authority content snapshot. */
  readonly contentRegistry: (ctx: WorldReducerContext) => ContentRegistry;
  /** The placeable's occupied cells (its legacy rows are copied first, once). */
  readonly loadPlaceableCells: (
    ctx: WorldReducerContext,
    placeable: WorldPlaceableRow,
  ) => readonly PlaceableCellRow[];
  /** Stores one cell: insert or update when occupied, delete when null. */
  readonly writePlaceableCell: (
    ctx: WorldReducerContext,
    placeableId: bigint,
    index: number,
    stack: ItemStack | null,
  ) => void;
  readonly storedStack: (
    ctx: WorldReducerContext,
    itemKind: string,
    quantity: number,
    durability: number,
    lit: boolean,
    more?: { readonly label?: string },
  ) => ItemStack | null;
  /** The game year, for the label of a bottle. */
  readonly calendarYear?: (ctx: WorldReducerContext) => number;
  readonly nameOf?: (ctx: WorldReducerContext, identity: WorldIdentity) => string;
  readonly sameStoredStack: (left: ItemStack | null, right: ItemStack | null) => boolean;
  readonly storedDurability: (ctx: WorldReducerContext, itemKind: string, durability?: number) => number;
  readonly storedLit: (itemKind: string, lit?: boolean) => boolean;
  readonly maxStackForItem: (ctx: WorldReducerContext, itemKind: string) => number | null;
  readonly grantSkillExperience: (
    ctx: WorldReducerContext,
    identity: WorldIdentity,
    track: SkillTrack,
    experience: bigint,
  ) => void;
  readonly recordPlayerStatistic: (
    ctx: WorldReducerContext,
    identity: WorldIdentity,
    statisticId: PlayerStatisticKind,
    delta: bigint,
    authorityTick: bigint,
    context?: string,
  ) => void;
  readonly barrelingRank?: (ctx: WorldReducerContext, spaceId: number) => number;
  /** Industry skills on an estate, like `barrelingRank`: those of the character the owner plays. */
  readonly farmIndustry?: (ctx: WorldReducerContext, spaceId: number) => Pick<IndustrySkillEffects, 'crank'>;
  readonly industrySkills?: (ctx: WorldReducerContext, identity: WorldIdentity) => Pick<IndustrySkillEffects, 'pour'>;
  /** Who gets the experience of a machine somebody built or started. */
  readonly machineCharacter?: (ctx: WorldReducerContext, builder: WorldIdentity) => WorldIdentity;
  readonly stationFireRates?: (
    ctx: WorldReducerContext, kind: 'furnace' | 'campfire', owner: WorldIdentity | undefined,
  ) => FireRates | undefined;
  readonly homesteadUpgradeRank: (
    ctx: WorldReducerContext,
    spaceId: number,
    mechanic: HomesteadUpgradeMechanic,
  ) => number;
  /** Raised only after a positive settlement has durably written its slots and
   * processor ownership metadata. The callback must not settle the processor
   * again; processComplete is a post-settlement lifecycle notification. */
  readonly processCompleted?: (
    ctx: WorldReducerContext,
    placeable: WorldPlaceableRow,
    unitsSettled: number,
  ) => void;
}

export function processorAdapterForPlaceableBehaviour(
  registry: ContentRegistry,
  placeable: Pick<WorldPlaceableRow, 'kind' | 'definitionId'>,
): ProcessAdapter | null {
  return processorRuntimeForPlaceableBehaviour(registry, placeable)?.adapter ?? null;
}

export interface PlaceableProcessorRuntime {
  readonly object: ObjectContentDefinition;
  readonly processor: NonNullable<ObjectContentDefinition['components']['processor']>;
  readonly adapter: ProcessAdapter;
  readonly topology: ProcessTopology;
  readonly definitions: readonly ProcessContentDefinition[];
}

export function processorRuntimeForPlaceableBehaviour(
  registry: ContentRegistry,
  placeable: Pick<WorldPlaceableRow, 'kind' | 'definitionId'>,
): PlaceableProcessorRuntime | null {
  const runtime = runtimeObjectProcessor(registry, placeable);
  if (runtime === null) return null;
  const topology = processTopologyForObject(runtime.object);
  return topology === null ? null : { ...runtime, topology };
}

export function cellarInterfaceForPlaceableBehaviour(
  registry: ContentRegistry,
  placeable: WorldPlaceableRow,
): CellarProcessorInterface | null {
  const adapter = processorAdapterForPlaceableBehaviour(registry, placeable);
  if (adapter === 'press') return 'press';
  return adapter === 'fermentation' ? 'fermentation' : null;
}

type StationFireRow = NonNullable<ReturnType<WorldReducerContext['db']['station_fire']['placeableId']['find']>>;

export function stationFireState(row: StationFireRow | null): StationFireState | null {
  return row === null ? null : {
    burningKind: row.burningKind ?? null, burnTicksLeft: row.burnTicksLeft,
    workKind: row.workKind ?? null, workTicks: row.workTicks, working: row.working, anchorTick: row.anchorTick,
    speedPermille: row.speedPermille, fuelPermille: row.fuelPermille,
  };
}

export function stationFireRow(placeableId: bigint, status: StationFireStatus, fire: StationFireState): StationFireRow {
  return { ...fire, placeableId, status, burningKind: fire.burningKind ?? undefined, workKind: fire.workKind ?? undefined,
    speedPermille: fire.speedPermille ?? 1000, fuelPermille: fire.fuelPermille ?? 1000 };
}

function processDefinitionForInput(
  definitions: readonly ProcessContentDefinition[],
  adapter: ProcessAdapter,
  inputKind: string,
): ProcessContentDefinition | undefined {
  return definitions.find((definition) => definition.adapter === adapter
    && definition.input.item === `item:${inputKind}`);
}

function startTickFor(placeable: WorldPlaceableRow, adapter: ProcessAdapter): bigint | undefined {
  if (adapter === 'smelting') return placeable.smeltStartTick;
  if (adapter === 'campfire_cooking') return placeable.cookStartTick;
  if (adapter === 'barrel') return placeable.barrelSealedTick;
  return placeable.processStartTick;
}

function processorOptions(
  ctx: WorldReducerContext,
  placeable: WorldPlaceableRow,
  adapter: ProcessAdapter,
  inputKind: string | undefined,
  topology: ProcessTopology,
  component: NonNullable<ObjectContentDefinition['components']['processor']>,
  definitions: readonly ProcessContentDefinition[],
  dependencies: ProcessorBehaviourDependencies,
) {
  const maxStackForItem = (kind: string) => dependencies.maxStackForItem(ctx, kind);
  const authoredTicks = inputKind === undefined
    ? component.ticksPerUnit
    : processDefinitionForInput(definitions, adapter, inputKind)?.ticksPerUnit
      ?? component.ticksPerUnit;
  const shared = { topology, catchUpCap: component.catchUpCap, maxStackForItem,
    labelFor: (outputKind: string, used: readonly ItemStack[]) => {
      const maker = placeable.barrelSealedBy ?? placeable.processStartedBy ?? placeable.placedBy;
      return stationLabel(dependencies.contentRegistry(ctx), outputKind, used, () => ({
        ...(dependencies.calendarYear === undefined ? {} : { year: dependencies.calendarYear(ctx) }),
        ...(maker === undefined || dependencies.nameOf === undefined ? {} : { maker: dependencies.nameOf(ctx, maker) }),
      }));
    } };
  if (adapter === 'barrel') {
    const rank = dependencies.homesteadUpgradeRank(ctx, placeable.spaceId, 'barrel');
    return {
      ...shared,
      ticksPerUnit: farmingBarrelTicks(barrelCellarCureTicks(BigInt(authoredTicks), rank),
        dependencies.barrelingRank?.(ctx, placeable.spaceId) ?? 0),
      ...(component.minimumBatch === undefined ? {} : { minimumBatch: component.minimumBatch }),
      maximumBatch: cooperedBatch(barrelCellarBatchCapacity(component.maximumBatch ?? component.catchUpCap, rank), COOPER_RANKS),
    };
  }
  if (adapter === 'fermentation') {
    const definition = inputKind === undefined
      ? definitions.find((candidate) => candidate.adapter === adapter)
      : processDefinitionForInput(definitions, adapter, inputKind);
    const outputKind = definition?.outputs[0]?.item.slice('item:'.length);
    const bottleEconomy = outputKind === undefined
      ? null : runtimeItemEconomy(dependencies.contentRegistry(ctx), outputKind);
    return {
      ...shared,
      ticksPerUnit: farmingBarrelTicks(estateVintageTier(
        dependencies.homesteadUpgradeRank(ctx, placeable.spaceId, 'vintage'),
        BigInt(authoredTicks),
        bottleEconomy?.sellPriceBronze ?? 0,
      ).agingTicks, dependencies.barrelingRank?.(ctx, placeable.spaceId) ?? 0),
    };
  }
  if (adapter === 'press') {
    const rank = dependencies.farmIndustry?.(ctx, placeable.spaceId).crank ?? 0;
    return rank === 0 ? shared : { ...shared, ticksPerUnit: pressTicks(BigInt(authoredTicks), rank) };
  }
  if (adapter === 'smelting' || adapter === 'campfire_cooking') {
    const owner = fireOwner(placeable, adapter);
    const rates = dependencies.stationFireRates?.(ctx, adapter === 'smelting' ? 'furnace' : 'campfire', owner);
    const pour = adapter === 'smelting' && owner !== undefined ? dependencies.industrySkills?.(ctx, owner).pour ?? 0 : 0;
    return {
      ...shared,
      ...(rates === undefined ? {} : { rates }),
      ...(pour === 0 ? {} : { freeUnits: (definition: ProcessContentDefinition, completed: number) =>
        cleanBars(ctx.db, dependencies.contentRegistry(ctx), placeable.id, ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n, definition, completed, pour) }),
    };
  }
  return shared;
}

/** Whose skills a fire burns with: the owner's for a furnace, the cook's for a campfire. */
function fireOwner(placeable: WorldPlaceableRow, adapter: ProcessAdapter): WorldIdentity | undefined {
  return adapter === 'campfire_cooking' ? placeable.cookStartedBy ?? placeable.placedBy : placeable.processStartedBy ?? placeable.placedBy;
}

/** Clean Pour: every finished bar has its own small chance to cost no ore. */
function cleanBars(
  db: ChanceDb, registry: ContentRegistry, placeableId: bigint, tick: bigint, definition: ProcessContentDefinition, completed: number, rank: number,
): number {
  const bar = definition.outputs[0]?.item;
  if (bar === undefined || registry.items.get(bar)?.tags.includes('material.bar') !== true) return 0;
  let free = 0;
  for (let unit = 0; unit < completed; unit += 1) {
    if (statelessRoll(chance(db, [placeableId.toString(), tick.toString(), unit, 'clean_pour']), 100) < cleanPourPercent(rank)) free += 1;
  }
  return free;
}

/** The tick at which a settled furnace or campfire stops: its work, fuel or room runs out. Null when it does not work. */
export function stationFireStopTickBehaviour(
  ctx: WorldReducerContext, placeable: WorldPlaceableRow, now: bigint, dependencies: ProcessorBehaviourDependencies,
): bigint | null {
  const runtime = processorRuntimeForPlaceableBehaviour(dependencies.contentRegistry(ctx), placeable);
  const fire = stationFireState(ctx.db.station_fire.placeableId.find(placeable.id));
  if (runtime === null || fire?.working !== true) return null;
  const { adapter, topology, definitions } = runtime;
  const slots: (ItemStack | null)[] = Array.from({ length: topology.slotCount }, () => null);
  for (const row of dependencies.loadPlaceableCells(ctx, placeable)) {
    if (row.index < slots.length) slots[row.index] = dependencies.storedStack(ctx, row.itemKind, row.quantity, row.durability, row.lit, contentsOf(row));
  }
  const options = processorOptions(ctx, placeable, adapter, slots[topology.inputSlots[0]!]?.itemKind, topology,
    runtime.object.components.processor!, definitions, dependencies);
  const rules = stationFireRules(definitions, adapter, options);
  return rules === null ? null : stationFireView(rules, placeable.id,
    { slots, fire, startTick: startTickFor(placeable, adapter), lit: placeable.lit }, now).work.stopTick;
}

function writeSettledSlots(
  ctx: WorldReducerContext,
  placeableId: bigint,
  before: readonly (ItemStack | null)[],
  after: readonly (ItemStack | null)[],
  dependencies: ProcessorBehaviourDependencies,
): void {
  for (let slot = 0; slot < after.length; slot += 1) {
    const next = after[slot] ?? null;
    if (dependencies.sameStoredStack(before[slot] ?? null, next)) continue;
    dependencies.writePlaceableCell(ctx, placeableId, slot, next);
  }
}

/**
 * The sole authority settlement adapter. It projects the active content
 * registry onto migration-safe tick columns, retaining exact slot,
 * attribution, statistic and upgrade semantics while definitions take over.
 */
export function settleProcessorPlaceableBehaviour(
  ctx: WorldReducerContext,
  placeable: WorldPlaceableRow,
  dependencies: ProcessorBehaviourDependencies,
): WorldPlaceableRow {
  const registry = dependencies.contentRegistry(ctx);
  const runtime = processorRuntimeForPlaceableBehaviour(
    registry, placeable,
  );
  if (runtime === null || (runtime.adapter === 'barrel' && placeable.barrelSealedTick === undefined)) {
    return placeable;
  }
  const { adapter, topology } = runtime;
  const authorityTick = ctx.db.world_clock.id.find(0)?.authorityTick;
  if (authorityTick === undefined) return placeable;
  const definitions = runtime.definitions;
  const rowsBySlot = new Map(dependencies.loadPlaceableCells(ctx, placeable).map((row) => [row.index, row]));
  const before = Array.from({ length: topology.slotCount }, (_, slot) => {
    const row = rowsBySlot.get(slot);
    return row === undefined
      ? null
      : dependencies.storedStack(ctx, row.itemKind, row.quantity, row.durability, row.lit, contentsOf(row));
  });
  const inputKind = (adapter === 'barrel'
    ? topology.inputSlots.map(slot => before[slot]).find(stack => stack != null)
    : before[topology.inputSlots[0]!])?.itemKind;
  const fireRow = topology.fuelSlots.length === 0 ? null : ctx.db.station_fire.placeableId.find(placeable.id);
  const fireBefore = stationFireState(fireRow);
  const options = processorOptions(ctx, placeable, adapter, inputKind, topology,
    runtime.object.components.processor!, definitions, dependencies);
  // Move the clock forward once, then put the next boundary back on the real clock. This also
  // handles several bottles settling during an absence, and worlds younger than a quarter-cycle.
  const credit = adapter === 'fermentation' && wineYeastActive(placeable) && 'ticksPerUnit' in options && options.ticksPerUnit !== undefined
    ? wineYeastCredit(options.ticksPerUnit) : 0n;
  const advanced = settleProcess(definitions, adapter, {
    slots: before,
    fire: fireBefore,
    startTick: startTickFor(placeable, adapter),
    lit: placeable.lit,
  }, authorityTick + credit, options);
  const settled = credit > 0n && advanced.completed > 0 && advanced.startTick !== undefined
    ? { ...advanced, startTick: advanced.startTick - credit } : advanced;

  // A matured invalid barrel was deliberately left sealed by the legacy world
  // adapter. It must not partially write slots or clear ownership metadata.
  if (adapter === 'barrel' && settled.completedInputKind === null) return placeable;
  let completionRewards: ReturnType<typeof runtimeProcessorCompletionRewards> | undefined;
  let machineExperience = 0;
  if (settled.completed > 0) {
    const completedDefinition = settled.completedInputKind === null
      ? undefined : processDefinitionForInput(definitions, adapter, settled.completedInputKind);
    if (completedDefinition === undefined) {
      throw new Error(`settled processor input has no active definition: ${settled.completedInputKind ?? 'unknown'}`);
    }
    machineExperience = (completedDefinition.machineExperience ?? 0) * settled.completed;
    completionRewards = runtimeProcessorCompletionRewards(
      registry, runtime, completedDefinition, settled.completed,
    );
    if (completionRewards === null) {
      throw new Error(`invalid_processor_completion_rewards:${completedDefinition.id}`);
    }
  }
  writeSettledSlots(ctx, placeable.id, before, settled.slots, dependencies);
  if (settled.fire !== undefined && settled.status !== undefined) {
    const next = stationFireRow(placeable.id, settled.status, settled.fire);
    if (fireRow === null) ctx.db.station_fire.insert(next);
    else if (settled.fire !== fireBefore || settled.status !== fireRow.status) ctx.db.station_fire.placeableId.update(next);
  }

  const starter = adapter === 'campfire_cooking'
    ? placeable.cookStartedBy
    : adapter === 'barrel'
      ? placeable.barrelSealedBy ?? placeable.placedBy
      : placeable.processStartedBy ?? placeable.placedBy;
  // Nothing goes to a deleted character: the one the account plays stands in.
  const producer = starter === undefined ? undefined : dependencies.machineCharacter?.(ctx, starter) ?? starter;
  if (producer !== undefined && machineExperience > 0) {
    dependencies.grantSkillExperience(ctx, producer, 'industry', BigInt(machineExperience));
  }
  if (producer !== undefined && completionRewards !== null && completionRewards !== undefined) {
    if (completionRewards.experience !== undefined) dependencies.grantSkillExperience(
      ctx, producer, completionRewards.experience.skill,
      completionRewards.experience.amount,
    );
    for (const statistic of completionRewards.statistics) dependencies.recordPlayerStatistic(
      ctx, producer, statistic.kind, statistic.delta, authorityTick, statistic.subject,
    );
  }

  if (adapter === 'smelting') {
    if (settled.startTick !== placeable.smeltStartTick) {
      ctx.db.world_placeable.id.update({ ...placeable, smeltStartTick: settled.startTick });
    }
  } else if (adapter === 'campfire_cooking') {
    // Food waiting for fuel or for a light still belongs to whoever put it on.
    const cookStartedBy = settled.slots[topology.inputSlots[0]!] == null ? undefined : placeable.cookStartedBy;
    const cookInputKind = settled.startTick === undefined
      ? undefined : before[topology.inputSlots[0]!]?.itemKind;
    if (settled.startTick !== placeable.cookStartTick
      || cookStartedBy !== placeable.cookStartedBy
      || cookInputKind !== placeable.cookInputKind) {
      ctx.db.world_placeable.id.update({
        ...placeable,
        cookStartTick: settled.startTick,
        cookStartedBy,
        cookInputKind,
      });
    }
  } else if (adapter === 'barrel') {
    ctx.db.world_placeable.id.update({
      ...placeable,
      barrelSealedTick: undefined,
      barrelSealedBy: undefined,
    });
  } else {
    const processStartedBy = settled.startTick === undefined
      ? undefined
      : placeable.processStartedBy ?? placeable.placedBy;
    const processInputKind = settled.startTick === undefined
      ? undefined
      : settled.slots[topology.inputSlots[0]!]?.itemKind;
    if (settled.startTick !== placeable.processStartTick
      || processStartedBy !== placeable.processStartedBy
      || processInputKind !== placeable.processInputKind) {
      ctx.db.world_placeable.id.update({
        ...placeable,
        processStartTick: settled.startTick,
        processStartedBy,
        processInputKind,
      });
    }
  }
  const latest = ctx.db.world_placeable.id.find(placeable.id) ?? placeable;
  if (settled.completed > 0) {
    dependencies.processCompleted?.(ctx, latest, settled.completed);
  }
  return latest;
}
