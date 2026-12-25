import {
  AUTHORITY_HZ,
  INPUT_REFRESH_STEPS,
  SIM_TICKS_PER_SECOND,
  TILE_SIZE_FIXED,
  createPlaceholderCollisionMap,
  movePlayer,
  movePlayerAtSpeedPermille,
  positionCollides,
  type PlayerState,
} from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import { CloudDriftIntegrator, weatherLoopPhase } from '@orchard/engine/weather-effects';
import {
  AvatarAnimationController,
  LatencyInjector,
  LocalPredictionBuffer,
  PresentationCorrection,
  npcSnapshot,
  RemoteSnapshotBuffer,
  ProjectileSnapshotBuffer,
  RenderTickClock,
  VisualTickClock,
  FrameVisualTickClock,
  inputRefreshDue,
  presentationAuthorityTick,
} from './netcode.js';
import { cellFlags } from '@orchard/sim/cell-flags';

const collision = createPlaceholderCollisionMap(20, 20);
const start: PlayerState = { position: { x: 1_000, y: 1_000 }, facing: 'down', moving: false, location: 'estate' };

describe('local prediction replay', () => {
  it('wraps its input ring and resets it on reconnect', () => {
    const history = new LocalPredictionBuffer(3);
    for (let index = 1; index <= 5; index += 1) history.recordSend(BigInt(index), 'right');
    expect(history.commandsForTest().map((entry) => entry.sequence)).toEqual([3n, 4n, 5n]);
    history.reset(5n);
    expect(history.pendingCommandCount).toBe(0);
    expect(history.clientTick).toBe(0n);
  });

  it('rebases from an acknowledged confirmed interval without position guessing', () => {
    const history = new LocalPredictionBuffer();
    history.recordSend(1n, 'right');
    let predicted = start;
    const timeline: PlayerState[] = [];
    for (let step = 0; step < 8; step += 1) {
      predicted = movePlayer(predicted, 'right', collision);
      timeline.push(predicted);
      history.recordStep('right', predicted);
    }
    history.recordSend(2n, 'right');
    const authoritative = timeline[7];
    if (authoritative === undefined) throw new Error('fixture');
    const result = history.reconcile(predicted, authoritative, 2n, collision);
    expect(result.player.position).toEqual(predicted.position);
    expect(result.replayDepth).toBe(0);
    expect(result.errorFixed).toBe(0);
  });

  it('uses a same-direction refresh as an exact confirmed movement boundary', () => {
    const history = new LocalPredictionBuffer();
    history.recordSend(1n, 'right');
    let predicted = start;
    const timeline: PlayerState[] = [];
    for (let step = 0; step < 4; step += 1) {
      predicted = movePlayer(predicted, 'right', collision);
      timeline.push(predicted);
      history.recordStep('right', predicted);
    }
    history.recordSend(2n, 'right');
    for (let step = 0; step < 4; step += 1) {
      predicted = movePlayer(predicted, 'right', collision);
      timeline.push(predicted);
      history.recordStep('right', predicted);
    }
    const authority = timeline[3];
    if (authority === undefined) throw new Error('fixture');
    const result = history.reconcile(predicted, authority, 2n, collision);
    expect(result.player.position).toEqual(predicted.position);
    expect(result.errorFixed).toBe(0);
    expect(result.replayDepth).toBe(4);
  });

  it('replays unacknowledged sprint steps at their recorded speed', () => {
    const history = new LocalPredictionBuffer();
    history.recordSend(1n, 'right', true);
    let predicted = start;
    for (let step = 0; step < 3; step += 1) {
      predicted = movePlayerAtSpeedPermille(predicted, 'right', collision, 1_250);
      history.recordStep('right', predicted, 1_250);
    }
    const result = history.reconcile(predicted, start, 1n, collision);
    expect(result.player.position).toEqual(predicted.position);
    expect(result.replayDepth).toBe(3);
  });

  it('keeps correction smoothing presentation-only and finishes within 100 ms', () => {
    const correction = new PresentationCorrection();
    correction.begin({ x: 120, y: 100 }, { x: 100, y: 100 });
    expect(correction.apply({ x: 100, y: 100 }).x).toBe(120);
    correction.advance(0.05);
    expect(correction.apply({ x: 100, y: 100 }).x).toBe(110);
    correction.advance(0.05);
    expect(correction.apply({ x: 100, y: 100 }).x).toBe(100);
  });

  it('takes as long as asked for a large correction, and a small one after it does not cut that short', () => {
    const correction = new PresentationCorrection(), at = () => correction.apply({ x: 0, y: 0 }).x;
    correction.begin({ x: 1000, y: 0 }, { x: 0, y: 0 }, .5);
    const seen = [at()];
    for (let frame = 0; frame < 5; frame += 1) {
      if (frame === 2) correction.begin({ x: 6, y: 0 }, { x: 0, y: 0 });
      correction.advance(.1); seen.push(at());
    }
    expect(seen.map(Math.round)).toEqual([1000, 800, 600, 404, 202, 0]);
  });

  it('replays unacknowledged movement against a newly arrived collision map', () => {
    const history = new LocalPredictionBuffer();
    history.recordSend(1n, 'right');
    let predicted = start;
    for (let step = 0; step < 4; step += 1) {
      predicted = movePlayer(predicted, 'right', collision);
      history.recordStep('right', predicted);
    }
    const changedCollision = {
      ...collision,
      obstacles: [{ left: 1_070, right: 1_100, top: 900, bottom: 1_050 }],
    };
    const result = history.reconcile(predicted, start, 1n, changedCollision);
    expect(result.errorFixed).toBeGreaterThan(0);
    expect(positionCollides(result.player.position, changedCollision)).toBe(false);
    expect(result.player.position).toEqual(start.position);
  });

  it('rebases a rate-rejected run fragment before replaying later steps', () => {
    const history = new LocalPredictionBuffer();
    history.recordSend(1n, 'right');
    let predicted = start;
    for (let step = 0; step < 4; step += 1) {
      predicted = movePlayer(predicted, 'right', collision);
      history.recordStep('right', predicted);
    }
    history.recordSend(2n, 'right');
    for (let step = 0; step < 4; step += 1) {
      predicted = movePlayer(predicted, 'right', collision);
      history.recordStep('right', predicted);
    }
    let authority = start;
    for (let step = 0; step < 2; step += 1) authority = movePlayer(authority, 'right', collision);
    const result = history.reconcile(predicted, authority, 2n, collision);
    expect(result.errorFixed).toBe(2 * 16);
    expect(result.player.position.x).toBe(start.position.x + 6 * 16);
  });
});

describe('remote interpolation', () => {
  it('interpolates brackets and clamps extrapolation to two ticks', () => {
    const buffer = new RemoteSnapshotBuffer();
    const base = { facing: 'right', actionKind: 'none', actionStartedTick: 0n, equippedKind: 'axe', equippedLit: true };
    buffer.push({ authorityTick: 10n, x: 100, y: 200, ...base });
    buffer.push({ authorityTick: 11n, x: 130, y: 200, ...base });
    expect(buffer.sample(10.5)?.x).toBe(115);
    expect(buffer.sample(20)?.x).toBe(190);
  });

  it('keeps an animal or a resident on the deck they walk on, between two places and at rest', () => {
    const buffer = new RemoteSnapshotBuffer(), at = (authorityTick: bigint, x: number, deck: boolean) => npcSnapshot({ authorityTick, x, y: 200, facing: 'right', deck });
    buffer.push(at(10n, 100, false)); buffer.push(at(11n, 130, true));
    expect([buffer.sample(10.5)?.deck, buffer.sample(11)?.deck, buffer.sample(20)?.deck]).toEqual([true, true, true]);
    buffer.push(at(12n, 160, false)); expect([buffer.sample(11.5)?.deck, buffer.sample(20)?.deck]).toEqual([true, undefined]);
  });

  it('collision-steps the whole extrapolated segment instead of tunnelling', () => {
    const buffer = new RemoteSnapshotBuffer();
    const base = { facing: 'right', actionKind: 'none', actionStartedTick: 0n, equippedKind: 'axe', equippedLit: true };
    buffer.push({ authorityTick: 10n, x: 10_000, y: 10_000, ...base });
    buffer.push({ authorityTick: 11n, x: 10_480, y: 10_000, ...base });
    const obstacleCollision = {
      width: 100,
      height: 100,
      blocked: cellFlags(Array.from({ length: 10_000 }, () => false)),
      obstacles: [{ left: 10_900, right: 11_000, top: 9_900, bottom: 10_100 }],
    };
    const sampled = buffer.sample(13, obstacleCollision);
    expect(sampled?.x).toBeLessThan(10_900);
    expect(sampled?.x).toBeGreaterThanOrEqual(10_480);
  });

  it('holds the exact landing spot after a teleport jump instead of extrapolating past it (BUG-211)', () => {
    const buffer = new RemoteSnapshotBuffer();
    const base = { facing: 'left', actionKind: 'none', actionStartedTick: 0n, equippedKind: 'axe', equippedLit: false };
    const startX = Math.round(86.5 * TILE_SIZE_FIXED);
    const landedX = Math.round(83.5 * TILE_SIZE_FIXED);
    const y = Math.round(10.5 * TILE_SIZE_FIXED);
    buffer.push({ authorityTick: 100n, x: startX, y, ...base });
    buffer.push({ authorityTick: 115n, x: landedX, y, ...base });
    expect(buffer.sample(110)).toMatchObject({ x: startX, y, extrapolated: false });
    expect(buffer.sample(115)).toMatchObject({ x: landedX, y, extrapolated: false });
    expect(buffer.sample(117)).toMatchObject({ x: landedX, y, extrapolated: false });
    expect(buffer.sample(200)).toMatchObject({ x: landedX, y, extrapolated: false });
  });

  it('smooths linear projectiles and holds their authoritative hit point', () => {
    const buffer = new ProjectileSnapshotBuffer();
    buffer.push({
      authorityTick: 10n, spawnedTick: 8n, x: 100, y: 200,
      velocityX: 30, velocityY: -10, state: 'flying',
    });
    expect(buffer.sample(8)).toMatchObject({ x: 40, y: 220, state: 'flying' });
    buffer.push({
      authorityTick: 11n, spawnedTick: 8n, x: 130, y: 190,
      velocityX: 30, velocityY: -10, state: 'flying',
    });
    expect(buffer.sample(10.5)).toMatchObject({ x: 115, y: 195, extrapolated: false });
    expect(buffer.sample(11.5)).toMatchObject({ x: 145, y: 185, extrapolated: true });
    buffer.push({
      authorityTick: 12n, spawnedTick: 8n, x: 150, y: 183,
      velocityX: 30, velocityY: -10, state: 'hit',
    });
    expect(buffer.sample(20)).toMatchObject({ x: 150, y: 183, state: 'hit', extrapolated: false });
  });

  it('keeps projectile presentation on world time while an idle player row is unchanged', () => {
    const stalePositionTick = 100n;
    expect(presentationAuthorityTick(145n, stalePositionTick)).toBe(145n);
    expect(presentationAuthorityTick(null, stalePositionTick)).toBe(stalePositionTick);

    const clock = new RenderTickClock();
    const buffer = new ProjectileSnapshotBuffer();
    buffer.push({
      authorityTick: 145n, spawnedTick: 145n, x: 1_000, y: 2_000,
      velocityX: 40, velocityY: 0, state: 'flying',
    });
    clock.advance(0, presentationAuthorityTick(145n, stalePositionTick));
    const moving = buffer.sample(clock.advance(
      3 / AUTHORITY_HZ,
      presentationAuthorityTick(148n, stalePositionTick),
    ));
    expect(moving?.x).toBeGreaterThan(1_000);
  });

  it('softly advances and resynchronizes render time without jumping', () => {
    const clock = new RenderTickClock();
    expect(clock.advance(0, 100n)).toBe(98.5);
    const next = clock.advance(0.05, 102n);
    expect(next).toBeGreaterThan(99.4);
    expect(next).toBeLessThan(100);
  });

  it('snaps across a background-tab discontinuity so expired actions cannot freeze', () => {
    const clock = new RenderTickClock();
    clock.advance(0, 100n);
    expect(clock.advance(1 / SIM_TICKS_PER_SECOND, 10_000n)).toBe(9_998.5);
  });

  it('keeps cosmetic presentation moving without new authority rows', () => {
    const clock = new VisualTickClock();
    const initial = clock.advance(0, 100n);
    let rendered = initial;
    for (let step = 0; step < SIM_TICKS_PER_SECOND; step += 1) {
      rendered = clock.advance(1 / SIM_TICKS_PER_SECOND, 100n);
    }
    expect(rendered).toBeGreaterThan(initial + 10);
  });

  it('resynchronizes cosmetic time after a reconnect discontinuity', () => {
    const clock = new VisualTickClock();
    clock.advance(0, 100n);
    expect(clock.advance(1 / SIM_TICKS_PER_SECOND, 10_000n)).toBe(10_000);
  });

  it('advances frame cosmetics once per render and discards background gaps', () => {
    const clock = new FrameVisualTickClock();
    expect(clock.advance(1_000, 100n)).toBe(100);
    expect(clock.advance(1_050, 101n)).toBe(101);
    expect(clock.advance(5_000, 180n)).toBe(101);
    expect(clock.advance(5_050, 181n)).toBe(102);
    clock.reset();
    expect(clock.advance(5_010, 220n)).toBe(220);
  });

  it('does not replay login clock hydration or successive reconnect observations as cosmetic motion', () => {
    const clock = new FrameVisualTickClock();
    expect(clock.advance(0, 0n)).toBe(0);
    for (let frame = 1; frame <= 20; frame += 1) {
      // A late initial head followed by buffered clock observations must not
      // relocate the phase of already visible gusts, leaves and water.
      expect(clock.advance(frame * 50, 10_000_000n + BigInt(frame * 100))).toBe(frame);
    }
    expect(clock.advance(1_050, -10_000n)).toBe(21);
  });

  it('preserves weather phase across short and long tab resumes without hidden-time debt', () => {
    const clock = new FrameVisualTickClock();
    clock.advance(0, 500n);
    expect(clock.advance(50, 501n)).toBe(501);
    clock.pause();
    expect(clock.advance(100, 502n)).toBe(501);
    expect(clock.advance(150, 503n)).toBe(502);
    clock.pause();
    expect(clock.advance(60_000, 1_700n)).toBe(502);
    for (let frame = 1; frame <= 60; frame += 1) {
      expect(clock.advance(60_000 + frame * 50, 1_700n + BigInt(frame))).toBe(502 + frame);
    }
  });

  it('continues at normal frame speed through stale observations for an entire hour', () => {
    const clock = new FrameVisualTickClock();
    clock.advance(0, 100_000_000n);
    for (let frame = 1; frame <= 72_000; frame += 1) clock.advance(frame * 50, 100_000_000n);
    expect(clock.renderTick).toBe(100_072_000);
  });

  it('keeps actual cloud displacement and gust phase continuous through resumed authority catch-up', () => {
    const clock = new FrameVisualTickClock();
    const drift = new CloudDriftIntegrator();
    const sample = (now: number, authority: bigint) => {
      const tick = clock.advance(now, authority);
      return { cloud: drift.advance(tick, 10, 1, 0), gust: weatherLoopPhase(tick / AUTHORITY_HZ, 4, 0) };
    };
    sample(0, 100n);
    const before = sample(50, 101n);
    clock.pause();
    expect(sample(60_000, 1_300n)).toEqual(before);
    const resumed = sample(60_050, 1_301n);
    expect(resumed.cloud[0] - before.cloud[0]).toBeCloseTo(0.5);
    expect(resumed.gust - before.gust).toBeCloseTo(0.05 / 4);
    const caughtUp = sample(60_100, 500_000n);
    expect(caughtUp.cloud[0] - resumed.cloud[0]).toBeCloseTo(0.5);
    expect(caughtUp.gust - resumed.gust).toBeCloseTo(0.05 / 4);
  });
});

describe('avatar animation and latency helpers', () => {
  it('refreshes held input and unacknowledged stops, but not confirmed idle', () => {
    expect(inputRefreshDue('right', false, INPUT_REFRESH_STEPS)).toBe(true);
    expect(inputRefreshDue('idle', true, INPUT_REFRESH_STEPS)).toBe(true);
    expect(inputRefreshDue('idle', false, INPUT_REFRESH_STEPS)).toBe(false);
    expect(inputRefreshDue('right', false, INPUT_REFRESH_STEPS - 1)).toBe(false);
  });

  it('retriggers a one-shot and degrades unknown kinds to fallback', () => {
    const controller = new AvatarAnimationController();
    expect(controller.update(0, 0, 'swing_axe', 10n, 10, 4, 8, 4, 10).frame).toBe(0);
    expect(controller.update(0, 0, 'swing_axe', 11n, 11, 4, 8, 4, 10).frame).toBe(0);
    expect(controller.update(0, 0, 'future_spell', 11n, 12, 4, 8, 4, 10)).toMatchObject({ fallback: true, kind: 'fallback_use' });
    expect(controller.update(0, 0, 'swing_axe', 20n, 20, 4, 8, 4, 10, false)).toMatchObject({ fallback: true, kind: 'fallback_use' });
  });

  it('resets locomotion phase when movement starts again', () => {
    const controller = new AvatarAnimationController();
    controller.update(0, 0, 'none', 0n, 0, 4, 8, 4, 10);
    controller.update(1_000, 0, 'none', 0n, 1, 4, 8, 4, 10);
    controller.update(1_000, 0, 'none', 0n, 2, 4, 8, 4, 10);
    const restarted = controller.update(1_016, 0, 'none', 0n, 3, 4, 8, 4, 10);
    expect(restarted).toMatchObject({ channel: 'locomotion', kind: 'walk', frame: 0 });
  });

  it('keeps a locomotion frame advancing underneath an upper-body action', () => {
    const controller = new AvatarAnimationController();
    controller.update(0, 0, 'ranged_weapon', 0n, 0, 6, 8, 6, 10);
    const walkingDraw = controller.update(120, 0, 'ranged_weapon', 0n, 1, 6, 8, 6, 10);
    expect(walkingDraw).toMatchObject({ channel: 'action', locomotionFrame: 1 });
  });

  it('uses deterministic bounded jitter', () => {
    expect(new LatencyInjector(150, 50, () => 0).delayMs()).toBe(100);
    expect(new LatencyInjector(150, 50, () => 1).delayMs()).toBe(200);
  });

  it('keeps jitter-compressed outgoing and incoming work strictly ordered', async () => {
    vi.useFakeTimers();
    try {
      const delays = [1, 0, 1, 0];
      const injector = new LatencyInjector(150, 50, () => delays.shift() ?? 0.5);
      const outgoing: number[] = [];
      const first = injector.outgoing(async () => { outgoing.push(1); return 1; });
      await vi.advanceTimersByTimeAsync(25);
      const second = injector.outgoing(async () => { outgoing.push(2); return 2; });
      const incoming: number[] = [];
      injector.incoming(() => incoming.push(1));
      await vi.advanceTimersByTimeAsync(25);
      injector.incoming(() => incoming.push(2));
      await vi.advanceTimersByTimeAsync(500);
      await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
      expect(outgoing).toEqual([1, 2]);
      expect(incoming).toEqual([1, 2]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('applies every table callback from one transaction in one delayed group', async () => {
    vi.useFakeTimers();
    try {
      let randomCalls = 0;
      const injector = new LatencyInjector(150, 50, () => { randomCalls += 1; return 0; });
      const applied: string[] = [];
      injector.incomingGrouped('transaction:7', () => applied.push('position'));
      injector.incomingGrouped('transaction:7', () => applied.push('resource'));
      await vi.advanceTimersByTimeAsync(99);
      expect(applied).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(applied).toEqual(['position', 'resource']);
      expect(randomCalls).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
