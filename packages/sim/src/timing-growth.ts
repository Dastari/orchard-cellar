import type { CalendarLead } from './calendar-pace.js';
import { cropGrowingTimeBetween, cropGrowthAt, CROP_STAGE_COUNT, realTicksUntilMoonlit, type CropDefinition, type WinterCover } from './crops.js';
import { treeRegrowthProgressAtSweep, treeGrowthStageForProgress, TREE_REGROWTH_PROGRESS_MAX,
  TREE_REGROWTH_SWEEP_TICKS } from './tree-regrowth.js';
import { fruitRipenTicks, nextFruitTick, orchardFruitStatus, type FruitHarvest, type OrchardHarvestResource } from './orchard-harvest.js';
import { statefulTimingMilestones, type StatefulComponentSet, type StatefulLifecycle,
  type GrowthEnvironment } from './content/stateful-components.js';
import type { TimingProjection } from './timing.js';

export interface CropTimingSource {
  readonly kind: 'crop'; readonly definition: CropDefinition;
  readonly storedGrowthTicks: bigint; readonly growthUpdatedAtTick: bigint;
  readonly wateredAtTick: bigint; readonly watered: boolean;
  readonly automaticallyWatered: boolean; readonly calendarOffsetTicks: CalendarLead;
  readonly greenhouseProtected: WinterCover;
}
export interface TreeTimingSource {
  readonly kind: 'tree'; readonly progress: number; readonly depleted: boolean;
  readonly health: number; readonly raining: boolean; readonly phaseSeed: number;
}
export interface FruitTimingSource {
  readonly kind: 'fruit'; readonly resource: OrchardHarvestResource; readonly harvest: FruitHarvest; readonly calendarOffset?: CalendarLead;
}
export interface StatefulTimingSource {
  readonly kind: 'stateful'; readonly components: StatefulComponentSet;
  readonly lifecycle?: StatefulLifecycle;
  /** Authority observation after historical environment settlement. */
  readonly checkpoint?: { readonly authorityTick: bigint; readonly caughtUp: boolean };
  /** Environment must belong to the lifecycle's already-settled epoch. */
  readonly environment?: GrowthEnvironment;
}
export type GrowthTimingSource = CropTimingSource | TreeTimingSource | FruitTimingSource | StatefulTimingSource;

function cropAt(source: CropTimingSource, tick: bigint) {
  return cropGrowthAt(source.definition, source.storedGrowthTicks, source.growthUpdatedAtTick,
    source.wateredAtTick, tick, source.watered, source.automaticallyWatered,
    source.calendarOffsetTicks, source.greenhouseProtected);
}

/** Real ticks until so much has grown under straw. Winter counts half, and when spring comes it goes on at full speed. */
function realTicksUnderStraw(lead: CalendarLead, now: bigint, ticks: bigint): bigint {
  let early = ticks, late = ticks * 2n + 8n;
  while (early < late) {
    const middle = (early + late) / 2n;
    if (cropGrowingTimeBetween(lead, now, now + middle, 'straw') >= ticks) late = middle; else early = middle + 1n;
  }
  return late;
}

export function projectGrowthTiming(source: GrowthTimingSource, now: bigint): TimingProjection {
  if (source.kind === 'crop') {
    const growth = cropAt(source, now);
    const paused = !growth.inSeason || !growth.watered || growth.asleep;
    // A night crop needs as much moonlight as it has growth left, so its clock runs through the days between.
    const wait = (ticks: bigint) => (source.definition.grows === 'night' ? realTicksUntilMoonlit(source.calendarOffsetTicks, now, ticks) * (growth.slowed ? 2n : 1n)
      : growth.slowed ? realTicksUnderStraw(source.calendarOffsetTicks, now, ticks) : ticks);
    const remaining = wait(growth.remainingTicks), finish = now + remaining;
    // A remaining active-growth budget is an ETA only if existing water and
    // seasonal conditions cover it. Future rain/player watering is not assumed.
    const exact = growth.mature || (!paused && cropAt(source, finish).mature);
    const threshold = (source.definition.growthTicks * BigInt(growth.stage + 1)
      + BigInt(CROP_STAGE_COUNT - 1)) / BigInt(CROP_STAGE_COUNT);
    const stageTick = now + wait(threshold > growth.growthTicks ? threshold - growth.growthTicks : 0n);
    const stageCovered = !paused && cropAt(source, stageTick).growthTicks >= threshold;
    return { status: growth.mature ? 'ready' : paused ? 'paused' : 'running',
      reason: growth.mature ? 'harvest' : !growth.inSeason ? 'dormant' : !growth.watered ? 'dry' : growth.asleep ? 'daylight' : 'active-growth',
      stage: growth.stage, progress: growth.progress, remainingActiveTicks: remaining,
      nextTransitionTick: growth.mature || !stageCovered ? null : stageTick,
      confidence: exact ? 'exact' : 'estimated' };
  }
  if (source.kind === 'tree') {
    const current = source.depleted && source.health === 0 && source.progress >= TREE_REGROWTH_PROGRESS_MAX
      ? 0 : Math.max(0, Math.min(TREE_REGROWTH_PROGRESS_MAX, source.progress));
    if (current >= TREE_REGROWTH_PROGRESS_MAX) return { status: 'ready', reason: 'fully-grown', stage: 2,
      progress: 1, remainingActiveTicks: 0n, nextTransitionTick: null, confidence: 'exact' };
    const sweep = BigInt(TREE_REGROWTH_SWEEP_TICKS);
    let progress = current, tick = (now / sweep + 1n) * sweep, next: bigint | null = null;
    const stage = treeGrowthStageForProgress(current);
    // Legacy authority writes at global sweeps. At most 24 calls to its exact
    // increment helper for a hovered tree; never extrapolate a per-frame sweep.
    for (let step = 0; step < TREE_REGROWTH_PROGRESS_MAX; step++, tick += sweep) {
      progress = treeRegrowthProgressAtSweep(progress, tick, source.raining, source.phaseSeed);
      if (next === null && treeGrowthStageForProgress(progress) !== stage) next = tick;
      if (progress >= TREE_REGROWTH_PROGRESS_MAX) break;
    }
    return { status: 'running', reason: 'regrowing', stage: stage === null ? null : stage - 1, progress: current / TREE_REGROWTH_PROGRESS_MAX,
      remainingActiveTicks: tick - now, nextTransitionTick: next, confidence: 'estimated' };
  }
  if (source.kind === 'fruit') {
    // Fruit ripens one by one: the timing is that of the next one, also while others hang there.
    const status = orchardFruitStatus(source.resource, source.harvest, now, source.calendarOffset);
    const grows = status === 'ok' || status === 'fruit_ripening';
    const next = grows ? nextFruitTick(source.resource, source.harvest, now, source.calendarOffset) : null;
    const ready = grows && next === null;
    return { status: ready ? 'ready' : grows ? 'running' : 'blocked',
      reason: ready ? 'harvest' : grows ? 'ripening' : status,
      stage: Math.max(0, source.resource.growthStage - 1),
      progress: ready ? 1 : next === null ? 0
        : Math.max(0, Math.min(1, 1 - Number(next - now) / Number(fruitRipenTicks(source.harvest)))),
      remainingActiveTicks: ready ? 0n : next === null ? null : next - now,
      nextTransitionTick: next,
      confidence: 'exact' };
  }
  if (source.lifecycle === undefined) return { status: 'blocked', reason: 'anchor-unavailable', stage: null,
    progress: 0, remainingActiveTicks: null, nextTransitionTick: null, confidence: 'estimated' };
  if (source.checkpoint === undefined) return { status: 'blocked', reason: 'checkpoint-unavailable', stage: null,
    progress: 0, remainingActiveTicks: null, nextTransitionTick: null, confidence: 'estimated' };
  if (!source.checkpoint.caughtUp || source.checkpoint.authorityTick > now) return {
    status: 'awaiting-settlement', reason: 'catch-up-pending', stage: null, progress: 0,
    remainingActiveTicks: null, nextTransitionTick: null, confidence: 'estimated' };
  const milestones = statefulTimingMilestones(source.components, source.lifecycle, { nowTick: now,
    ...(source.environment === undefined ? {} : { environment: source.environment }) });
  const { settled, paused, growthFinish, nextTransitionTick } = milestones;
  const maximum = source.components.growth?.maxProgress;
  const ready = maximum !== undefined && settled.growthProgress >= maximum;
  const pending = settled.fired.length > 0 || settled.truncated;
  return { status: pending ? 'awaiting-settlement' : ready ? 'ready' : paused ? 'paused'
    : growthFinish !== null || nextTransitionTick !== null ? 'running' : 'idle',
    reason: pending ? 'transition-pending' : ready ? 'fully-grown' : paused ? 'growth-paused' : maximum !== undefined ? 'active-growth' : null,
    stage: settled.growthStage, progress: maximum === undefined ? 0 : settled.growthProgress / maximum,
    remainingActiveTicks: growthFinish === null ? nextTransitionTick === null ? null : nextTransitionTick - now
      : growthFinish > now ? growthFinish - now : 0n,
    nextTransitionTick, confidence: pending || source.checkpoint.authorityTick < now || source.components.growth?.modifiers !== undefined ? 'estimated' : 'exact' };
}
