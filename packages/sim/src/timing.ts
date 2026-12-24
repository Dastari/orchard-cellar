import { projectGrowthTiming, type GrowthTimingSource } from './timing-growth.js';
export type { CropTimingSource, TreeTimingSource, FruitTimingSource, StatefulTimingSource } from './timing-growth.js';
import { processProgressAt, processRemainingTicksAt, settleProcess, stationFireRules,
  type ProcessAdapter, type ProcessSettlementOptions, type ProcessSettlementState,
} from './behaviour/handlers/processors.js';
import { stationFireView } from './station-fire.js';
import type { ProcessContentDefinition } from './content/definitions.js';

export type TimingStatus = 'idle' | 'running' | 'paused' | 'blocked' | 'ready' | 'awaiting-settlement';
export interface TimingProjection {
  readonly status: TimingStatus;
  readonly reason: string | null;
  readonly stage: number | null;
  readonly progress: number;
  readonly remainingActiveTicks: bigint | null;
  readonly nextTransitionTick: bigint | null;
  readonly confidence: 'exact' | 'estimated';
  /** Burn time left in the piece on the fire; only for an open station that burns fuel. */
  readonly fuel?: { readonly leftTicks: number; readonly burning: boolean; /** The reader has no watch or clock. */ readonly untimed?: true };
}

export interface ProcessTimingSource {
  readonly kind: 'process';
  readonly definitions: readonly ProcessContentDefinition[];
  readonly adapter: ProcessAdapter;
  readonly durationTicks: bigint;
  readonly startTick: bigint | undefined;
  /** Public fire state remains known even when private slots are closed. */
  readonly lit?: boolean;
  /** Missing slots mean public hover cannot prove input/fuel/output custody. */
  readonly state?: ProcessSettlementState;
  readonly options: ProcessSettlementOptions;
}

function inactiveReason(source: ProcessTimingSource): string {
  const state = source.state!;
  if (source.adapter === 'campfire_cooking' && state.lit !== true) return 'fire-out';
  if (source.adapter === 'barrel' && source.startTick === undefined) return 'unsealed';
  const input = source.options.topology.inputSlots.map(slot => state.slots[slot]).find(Boolean);
  const recipe = source.definitions.find(def => def.input.item === `item:${input?.itemKind}`);
  if (!input || !recipe || input.quantity < recipe.input.count) return 'needs-input';
  return source.adapter === 'barrel' ? 'invalid-batch' : 'output-full';
}

/** A furnace or campfire with known contents: one calculation gives the work, the fuel and the reason it waits. */
function projectFireTiming(source: ProcessTimingSource, authorityTick: bigint): TimingProjection | null {
  const state = source.state!;
  const rules = stationFireRules(source.definitions.map(definition => (
    definition.ticksPerUnit === Number(source.durationTicks) ? definition
      : { ...definition, ticksPerUnit: Number(source.durationTicks) }
  )), source.adapter, source.options);
  if (rules === null) return null;
  const lit = source.adapter === 'smelting' || state.lit === true;
  const fire = { slots: state.slots, startTick: state.startTick, fire: state.fire ?? null, lit };
  const view = stationFireView(rules, 0n, fire, authorityTick);
  const completed = settleProcess(source.definitions, source.adapter, state, authorityTick, source.options).completed > 0;
  const shown = view.recipe === null || view.recipe.unitTicks <= 0 ? 0 : view.work.doneTicks / view.recipe.unitTicks;
  const fuel = { leftTicks: view.burning?.leftTicks ?? 0, burning: view.status === 'working' };
  const base = { fuel, stage: null, remainingActiveTicks: null, nextTransitionTick: null, confidence: 'exact' } as const;
  if (view.status === 'working') {
    const running = { fuel, stage: null, progress: shown,
      remainingActiveTicks: BigInt(view.recipe!.unitTicks - view.work.doneTicks),
      nextTransitionTick: view.work.endTick ?? view.work.stopTick } as const;
    if (completed) return { ...running, status: 'awaiting-settlement', reason: 'collect-to-confirm', confidence: 'estimated' };
    if (source.startTick === undefined) return { ...running, status: 'awaiting-settlement', reason: 'start-pending',
      remainingActiveTicks: null, nextTransitionTick: null, confidence: 'estimated' };
    return { ...running, status: 'running', reason: null, confidence: 'exact' };
  }
  if (completed) return { ...base, status: 'awaiting-settlement', reason: 'collect-to-confirm', confidence: 'estimated', progress: 1,
    remainingActiveTicks: 0n };
  if (view.status === 'no_fuel') return { ...base, status: 'blocked', reason: 'no-fuel', progress: shown };
  const ready = view.output !== null && view.output.quantity > 0
    && source.definitions.some(def => def.outputs.some(output => output.item === `item:${view.output!.itemKind}`));
  if (ready) return { ...base, status: 'ready', reason: null, progress: 1 };
  if (view.status === 'unlit') return { ...base, status: 'blocked', reason: 'fire-out', progress: shown };
  if (view.status === 'output_full') return { ...base, status: 'blocked', reason: 'output-full', progress: shown };
  return { ...base, status: 'idle', reason: 'needs-input', progress: 0 };
}

/** Read-only projection; settlement remains the sole producer of output.
 * The same settlement function determines catch-up and next-unit progress.
 * Public anchors never imply confirmed output or reveal private slots. */
export function projectTiming(source: ProcessTimingSource | GrowthTimingSource, authorityTick: bigint): TimingProjection {
  if (source.kind !== 'process') return projectGrowthTiming(source, authorityTick);
  if (source.state === undefined && source.adapter === 'campfire_cooking' && source.lit === false) {
    return { status: 'blocked', reason: 'fire-out', stage: null, progress: 0,
      remainingActiveTicks: null, nextTransitionTick: null, confidence: 'exact' };
  }
  let startTick = source.startTick;
  let status: TimingStatus = startTick === undefined ? 'idle' : 'running';
  let reason: string | null = source.state === undefined ? 'contents-unknown' : null;
  let confidence: TimingProjection['confidence'] = source.state === undefined ? 'estimated' : 'exact';
  if (source.durationTicks <= 0n) return { status: 'blocked', reason: 'invalid-duration', stage: null,
    progress: 0, remainingActiveTicks: null, nextTransitionTick: null, confidence: 'estimated' };
  if (source.state !== undefined) {
    const fire = projectFireTiming(source, authorityTick);
    if (fire !== null) return fire;
    const settled = settleProcess(source.definitions, source.adapter, source.state, authorityTick, source.options);
    const confirmedOutput = source.options.topology.outputSlots.some(slot => {
      const stack = source.state!.slots[slot];
      return stack !== null && stack !== undefined && stack.quantity > 0
        && source.definitions.some(def => def.outputs.some(output => output.item === `item:${stack.itemKind}`));
    });
    if (settled.completed > 0) {
      status = 'awaiting-settlement'; reason = 'collect-to-confirm'; confidence = 'estimated';
      // Preserve complete progress for the final unit, otherwise show the
      // next unit exactly as settlement will, without claiming its output.
      startTick = settled.startTick ?? source.startTick;
    } else if (source.adapter === 'barrel' && startTick !== undefined
      && authorityTick >= startTick + source.durationTicks) {
      status = 'blocked'; reason = 'invalid-batch'; startTick = undefined;
    } else if (settled.startTick === undefined) {
      reason = inactiveReason(source);
      status = confirmedOutput ? 'ready' : reason === 'needs-input' || reason === 'unsealed' ? 'idle' : 'blocked';
      if (confirmedOutput) reason = null;
      startTick = undefined;
    } else if (source.startTick === undefined) {
      status = 'awaiting-settlement'; reason = 'start-pending'; confidence = 'estimated';
      startTick = undefined;
    }
  }
  const remaining = processRemainingTicksAt(startTick, authorityTick, source.durationTicks);
  if (source.state === undefined && remaining === 0n) {
    status = 'awaiting-settlement'; reason = 'collect-to-confirm';
  }
  return { status, reason, stage: null,
    progress: status === 'ready' ? 1 : processProgressAt(startTick, authorityTick, source.durationTicks),
    remainingActiveTicks: remaining,
    nextTransitionTick: startTick === undefined || remaining === 0n ? null : startTick + source.durationTicks,
    confidence };
}
