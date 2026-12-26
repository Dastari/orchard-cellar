import { describe, expect, it } from 'vitest';
import { projectTiming, type CropTimingSource } from './timing.js';
import { CROP_DEFINITIONS, cropGrowthAt } from './crops.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeCropDefinition } from './content/runtime.js';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON } from './time.js';
import { TREE_REGROWTH_SWEEP_TICKS, treeRegrowthProgressAtSweep } from './tree-regrowth.js';
import { anchorStatefulGrowth, createStatefulLifecycle, settleStatefulTransitions, type StatefulComponentSet } from './content/stateful-components.js';

const crop: CropTimingSource = { kind: 'crop', definition: { ...CROP_DEFINITIONS[0]!, growthTicks: 1_200n, wateringTicks: 2_000n },
  storedGrowthTicks: 0n, growthUpdatedAtTick: 100n, wateredAtTick: 100n, watered: true,
  automaticallyWatered: false, calendarOffsetTicks: 0n, greenhouseProtected: false };

describe('shared growth projection', () => {
  it('matches crop authority exactly at stage and finish boundaries across reconnects', () => {
    for (const now of [100n, 120n, 399n, 400n, 1_299n, 1_300n]) {
      const authority = cropGrowthAt(crop.definition, 0n, 100n, 100n, now, true);
      const timing = projectTiming(crop, now);
      expect(timing).toMatchObject({ progress: authority.progress, stage: authority.stage,
        remainingActiveTicks: authority.remainingTicks, status: authority.mature ? 'ready' : 'running', confidence: 'exact' });
    }
    expect(projectTiming(crop, 120n).nextTransitionTick).toBe(400n);
    expect(projectTiming(crop, 120n).remainingActiveTicks).toBe(1_180n);
  });
  it('does not present dry or dormant active-growth budgets as deadlines', () => {
    expect(projectTiming({ ...crop, watered: false }, 120n)).toMatchObject({ status: 'paused', reason: 'dry', nextTransitionTick: null });
    const winter = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON * 3);
    expect(projectTiming({ ...crop, calendarOffsetTicks: winter }, 120n)).toMatchObject({ status: 'paused', reason: 'dormant', progress: 0, nextTransitionTick: null });
    expect(projectTiming({ ...crop, calendarOffsetTicks: winter, greenhouseProtected: true }, 120n)).toMatchObject({ status: 'running', confidence: 'exact', progress: 1 / 60 });
    // Under straw it takes twice as long, unless spring comes first.
    const straw = projectTiming({ ...crop, calendarOffsetTicks: winter, automaticallyWatered: true, greenhouseProtected: 'straw' }, 120n);
    expect(straw).toMatchObject({ status: 'running', reason: 'active-growth', confidence: 'exact' });
    expect(Math.abs(Number(straw.remainingActiveTicks) - 2 * 1_190)).toBeLessThan(3);
    const spring = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON * 4) - 1_120n;
    expect(Number(projectTiming({ ...crop, calendarOffsetTicks: spring, automaticallyWatered: true, greenhouseProtected: 'straw' }, 120n).remainingActiveTicks)).toBeLessThan(2 * 1_190 - 400);
    expect(projectTiming({ ...crop, definition: { ...crop.definition, wateringTicks: 50n } }, 120n)).toMatchObject({ status: 'running', confidence: 'estimated', nextTransitionTick: null, remainingActiveTicks: 1_180n });
    expect(projectTiming({ ...crop, definition: { ...crop.definition, wateringTicks: 50n } }, 150n)).toMatchObject({ status: 'paused', reason: 'dry' });
  });
  it('keeps winter-crossing and future watering conditional', () => {
    const winter = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON * 3);
    expect(projectTiming({ ...crop, calendarOffsetTicks: winter - 200n }, 120n)).toMatchObject({ confidence: 'estimated', nextTransitionTick: null });
    const resumed = { ...crop, storedGrowthTicks: 20n, growthUpdatedAtTick: 1_000n, wateredAtTick: 1_000n };
    expect(projectTiming(resumed, 1_020n).remainingActiveTicks).toBe(1_160n);
  });
  it.each([false, true])('matches the existing global tree sweep under rain=%s', raining => {
    const sweep = BigInt(TREE_REGROWTH_SWEEP_TICKS), now = sweep * 7n + 1n;
    const source = { kind: 'tree' as const, progress: 3, depleted: true, health: 0, raining, phaseSeed: 17 };
    const timing = projectTiming(source, now);
    let progress = source.progress, tick = sweep * 8n;
    for (; progress < 24; tick += sweep) progress = treeRegrowthProgressAtSweep(progress, tick, raining, 17);
    expect(timing.remainingActiveTicks).toBe(tick - sweep - now);
    expect(timing.confidence).toBe('estimated');
    expect(projectTiming({ ...source, progress: 24 }, now).progress).toBe(0);
    expect(projectTiming({ ...source, progress: 24, depleted: false, health: 3 }, now).status).toBe('ready');
  });
  it('uses authoritative fruit deadlines and refuses immature-tree ETAs', () => {
    const source = { kind: 'fruit' as const, harvest: { item: 'item:apple' as const, quantity: 1, cooldownTicks: 1_200 },
      resource: { kind: 'apple_tree', tileX: 0, tileY: 0, depleted: false, health: 3, growthStage: 3, fruitReadyAtTick: 1_300n } };
    expect(projectTiming(source, 120n)).toMatchObject({ status: 'running', reason: 'ripening', remainingActiveTicks: 1_180n, nextTransitionTick: 1_300n });
    expect(projectTiming(source, 1_300n)).toMatchObject({ status: 'ready', reason: 'harvest' });
    // Two of them ripen in that time: the timing is that of the next one.
    expect(projectTiming({ ...source, harvest: { ...source.harvest, quantity: 2 } }, 400n)).toMatchObject({ status: 'running', nextTransitionTick: 700n, progress: 0.5 });
    expect(projectTiming({ ...source, resource: { ...source.resource, growthStage: 1 } }, 120n)).toMatchObject({ status: 'blocked', remainingActiveTicks: null });
  });
  it('counts the days between for a crop that grows only at night', () => {
    const definition = runtimeCropDefinition(bootstrapContentRegistry(), 'moonwort')!;
    const source: CropTimingSource = { kind: 'crop', definition, storedGrowthTicks: 0n, growthUpdatedAtTick: 0n, wateredAtTick: 0n, watered: true,
      automaticallyWatered: true, calendarOffsetTicks: 0n, greenhouseProtected: false };
    // Night growth window opens at 21:00 (tick 34,500 on the 46-min day); moonwort takes 6,000 real ticks (5 min).
    expect(projectTiming(source, 1_000n)).toMatchObject({ status: 'paused', reason: 'daylight', remainingActiveTicks: 39_500n });
    expect(projectTiming(source, 35_250n)).toMatchObject({ status: 'running', reason: 'active-growth', remainingActiveTicks: 5_250n, nextTransitionTick: 36_000n, confidence: 'exact' });
  });
  it('preserves runtime fractional credit in a supplied settled timing checkpoint', () => {
    const components: StatefulComponentSet = { growth: { maxProgress: 5, sweepTicks: 10,
      stageThresholds: [0, 5], modifiers: { rainBps: 2500 } } };
    const lifecycle = anchorStatefulGrowth(components, createStatefulLifecycle(components, 0n), 30n, { raining: true });
    expect(lifecycle).toMatchObject({ growthProgress: 3, growthRemainderBps: 7500 });
    const timing = projectTiming({ kind: 'stateful', components, lifecycle,
      checkpoint: { authorityTick: 30n, caughtUp: true }, environment: { raining: true } }, 30n);
    expect(timing).toMatchObject({ remainingActiveTicks: 10n, nextTransitionTick: 40n, confidence: 'estimated' });
    expect(settleStatefulTransitions(components, lifecycle, { nowTick: 39n, environment: { raining: true } }).growthProgress).toBe(3);
    expect(settleStatefulTransitions(components, lifecycle, { nowTick: 40n, environment: { raining: true } }).growthProgress).toBe(5);
    expect(lifecycle).toMatchObject({ growthProgress: 3, growthRemainderBps: 7500 });
  });
  it('shares generic transition mathematics and never invents private anchors', () => {
    const components: StatefulComponentSet = { states: { ripe: { type: 'bool', default: false }, dry: { type: 'bool', default: false } },
      growth: { maxProgress: 10, sweepTicks: 20, stageThresholds: [0, 5, 10], pausedWhen: [{ dry: true }] },
      transitions: [{ id: 'ripen', from: { ripe: false }, to: { ripe: true }, after: { growthProgress: 10 } }] };
    const lifecycle = createStatefulLifecycle(components, 100n);
    expect(projectTiming({ kind: 'stateful', components }, 120n)).toMatchObject({ status: 'blocked', reason: 'anchor-unavailable' });
    expect(projectTiming({ kind: 'stateful', components, lifecycle, checkpoint: { authorityTick: 120n, caughtUp: true } }, 120n)).toMatchObject({ progress: .1, remainingActiveTicks: 180n, nextTransitionTick: 200n });
    expect(projectTiming({ kind: 'stateful', components, lifecycle }, 120n))
      .toMatchObject({ status: 'blocked', reason: 'checkpoint-unavailable', nextTransitionTick: null });
    expect(projectTiming({ kind: 'stateful', components, lifecycle, checkpoint: { authorityTick: 120n, caughtUp: false } }, 120n))
      .toMatchObject({ status: 'awaiting-settlement', reason: 'catch-up-pending', remainingActiveTicks: null });
    expect(projectTiming({ kind: 'stateful', components, lifecycle, checkpoint: { authorityTick: 121n, caughtUp: true } }, 120n))
      .toMatchObject({ status: 'awaiting-settlement', remainingActiveTicks: null });
    expect(projectTiming({ kind: 'stateful', components, lifecycle, checkpoint: { authorityTick: 100n, caughtUp: true } }, 120n).confidence).toBe('estimated');
    const settled = settleStatefulTransitions(components, lifecycle, { nowTick: 300n });
    expect(settled.fired[0]?.atTick).toBe(300n);
    expect(projectTiming({ kind: 'stateful', components, lifecycle, checkpoint: { authorityTick: 300n, caughtUp: true } }, 300n).status).toBe('awaiting-settlement');
    expect(projectTiming({ kind: 'stateful', components, lifecycle: settled.state, checkpoint: { authorityTick: 300n, caughtUp: true } }, 300n).status).toBe('ready');
    expect(projectTiming({ kind: 'stateful', components, lifecycle: createStatefulLifecycle(components, 100n, { dry: true }), checkpoint: { authorityTick: 120n, caughtUp: true } }, 120n))
      .toMatchObject({ status: 'paused', nextTransitionTick: null, remainingActiveTicks: null });
  });
});
