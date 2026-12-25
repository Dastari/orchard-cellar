import { describe, expect, it } from 'vitest';
import {
  AUTHORITY_TICK_MS,
  BOW_MAX_PROJECTILE_FLIGHT_TICKS,
  FIXED_UNITS_PER_PIXEL,
  SIM_TICKS_PER_SECOND,
  bowChargedRangePixels,
  bowProjectileOrigin,
  bowShotForTarget,
  encodedBowTargetAim,
  normalizedBowAim,
  type CollisionMap,
} from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { rotatedShot } from '@orchard/sim/combat-skills';
import { specialVolley } from '@orchard/sim/weapon-kinds';
import { visibleWorldBounds } from '@orchard/engine/camera';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { enqueueGameplayProjectiles } from './gameplay-painter-projectiles.js';
import { LocalProjectileTracker, type LocalProjectileHitEvent, type ServerProjectileRowLike } from './local-projectile-flight.js';
import { ProjectileSnapshotBuffer, RenderTickClock, type SampledProjectile } from './net/netcode.js';

const emptyCollision: CollisionMap = {
  width: 64,
  height: 64,
  blocked: new Uint8Array(64 * 64),
};

interface SimulatedFrameSample {
  readonly nowMs: number;
  readonly count: number;
  readonly x: number;
  readonly y: number;
  readonly along: number;
  readonly hit: boolean;
}

function makeServerRow(overrides: Partial<ServerProjectileRowLike> & Pick<ServerProjectileRowLike, 'id' | 'x' | 'y' | 'velocityX' | 'velocityY' | 'spawnedTick' | 'expiresTick' | 'state'>): ServerProjectileRowLike {
  return {
    owner: { toHexString: () => 'local' },
    hitKind: '',
    hitId: '',
    spaceId: 0,
    ammunitionItemKind: 'arrow',
    ...overrides,
  };
}

describe('local projectile flight smoothness (BUG-221)', () => {
  it.each([0, 80, 200])(
    'plays a shot frame by frame with %dms delay and uneven arrival without going backwards, stalling, doubling, or missing a frame',
    (delayMs) => {
      const registry = bootstrapContentRegistry();
      const originPlayer = { x: 100 * FIXED_UNITS_PER_PIXEL, y: 120 * FIXED_UNITS_PER_PIXEL };
      const range = bowChargedRangePixels(600);
      const encoded = encodedBowTargetAim(160, 0, range)!;
      const aim = normalizedBowAim(encoded.x, encoded.y)!;
      const shot = bowShotForTarget(encoded.x, encoded.y, range)!;
      const origin = bowProjectileOrigin(originPlayer, aim, false);

      // Slight origin drift on server (e.g. player moved a pixel during RTT) to test soft blending too.
      const serverOrigin = { x: origin.x + 12, y: origin.y - 16 };
      const hitTargetX = serverOrigin.x + shot.velocityX * shot.lifetimeTicks;
      const hitTargetY = serverOrigin.y + shot.velocityY * shot.lifetimeTicks;

      const clock = new RenderTickClock();
      clock.advance(0, 100n);
      const buffers = new Map<bigint, ProjectileSnapshotBuffer>();
      const display = new Map<bigint, SampledProjectile>();
      const flightTicks = new Map<bigint, number>();
      const hitProgress = new Map<bigint, number>();
      const localProjectiles = new LocalProjectileTracker();
      const hitSounds: Array<{ nowMs: number; event: LocalProjectileHitEvent }> = [];

      localProjectiles.start({
        token: 1,
        ammunitionItemKind: 'arrow',
        origin,
        velocity: { x: shot.velocityX, y: shot.velocityY },
        lifetimeTicks: shot.lifetimeTicks,
        startedAtMs: 0,
        mounted: false,
        ownerProjectileIdsAtRelease: new Set(),
        releasedAtAuthorityTick: 100n,
      });

      const serverSpawnTick = 100 + Math.round((delayMs / 2) / AUTHORITY_TICK_MS);
      const packets: Array<{ deliverAtMs: number; authorityTick: bigint; x: number; y: number; state: string }> = [];
      for (let k = 0; k <= shot.lifetimeTicks; k += 1) {
        // Uneven packet arrival: alternate late bursts and early packets.
        const jitter = k % 3 === 1 ? 35 : k % 3 === 2 ? -15 : 0;
        const serverEmitMs = (serverSpawnTick - 100 + k) * AUTHORITY_TICK_MS;
        packets.push({
          deliverAtMs: Math.max(0, serverEmitMs + delayMs / 2 + jitter),
          authorityTick: BigInt(serverSpawnTick + k),
          x: serverOrigin.x + shot.velocityX * k,
          y: serverOrigin.y + shot.velocityY * k,
          state: k === shot.lifetimeTicks ? 'hit' : 'flying',
        });
      }
      packets.sort((a, b) => a.deliverAtMs - b.deliverAtMs || Number(a.authorityTick - b.authorityTick));

      const activeRows = new Map<bigint, ServerProjectileRowLike>();
      const frameStepMs = 1000 / SIM_TICKS_PER_SECOND;
      const endMs = Math.max(
        shot.lifetimeTicks * AUTHORITY_TICK_MS + delayMs + 250,
        (packets.at(-1)?.deliverAtMs ?? 0) + 150,
      );
      const samples: SimulatedFrameSample[] = [];
      let packetIdx = 0;

      for (let nowMs = 0; nowMs <= endMs; nowMs += frameStepMs) {
        const worldTick = 100n + BigInt(Math.floor(nowMs / AUTHORITY_TICK_MS));
        while (packetIdx < packets.length && packets[packetIdx]!.deliverAtMs <= nowMs) {
          const pkt = packets[packetIdx]!;
          packetIdx += 1;
          const row = makeServerRow({
            id: 42n,
            x: pkt.x,
            y: pkt.y,
            velocityX: shot.velocityX,
            velocityY: shot.velocityY,
            spawnedTick: BigInt(serverSpawnTick),
            expiresTick: BigInt(serverSpawnTick + shot.lifetimeTicks + (pkt.state === 'hit' ? 600 : 1)),
            state: pkt.state,
            hitKind: pkt.state === 'hit' ? 'combat_target' : '',
            hitId: pkt.state === 'hit' ? '1' : '',
          });
          activeRows.set(42n, row);
          localProjectiles.observeServerRow(row, pkt.authorityTick, nowMs, false);
          const buf = buffers.get(42n) ?? new ProjectileSnapshotBuffer();
          const ft = flightTicks.get(42n) ?? (row.state === 'flying'
            ? Math.max(1, Number(row.expiresTick - row.spawnedTick) - 1)
            : BOW_MAX_PROJECTILE_FLIGHT_TICKS);
          flightTicks.set(42n, ft);
          buf.push({
            authorityTick: pkt.authorityTick,
            spawnedTick: row.spawnedTick,
            x: row.x,
            y: row.y,
            velocityX: row.velocityX,
            velocityY: row.velocityY,
            state: row.state,
          });
          buffers.set(42n, buf);
        }

        const renderTick = clock.advance(frameStepMs / 1000, worldTick);
        for (const [id, buf] of buffers) {
          const s = buf.sample(renderTick);
          if (s !== null) display.set(id, s);
        }

        const queued: Array<{ x: number; y: number; item: WorldDepthItem }> = [];
        enqueueGameplayProjectiles({
          visible: visibleWorldBounds(0, 0, 800, 600, 1, 64),
          enqueueWorldDepth: (x: number, y: number, item: WorldDepthItem) => { queued.push({ x, y, item }); },
          context: {}, art: {}, cameraX: 0, cameraY: 0, scale: 1,
          debugEntitiesHidden: false,
          snapshot: {
            identityHex: 'local',
            content: { registry },
            projectiles: activeRows.values(),
            combatTargets: new Map([[1n, { y: hitTargetY }]]),
            npcs: [],
          },
          projectileDisplay: display,
          projectileFlightTicks: flightTicks,
          projectileHitProgress: hitProgress,
          renderTickClock: clock,
          localProjectiles,
          localProjectileNowMs: nowMs,
          onLocalProjectileHit: (event: LocalProjectileHitEvent) => { hitSounds.push({ nowMs, event }); },
          projectileCollision: emptyCollision,
        } as unknown as Parameters<typeof enqueueGameplayProjectiles>[0]);

        // Exactly one arrow in every single frame (no double, no missing frame).
        expect(queued).toHaveLength(1);
        const pos = queued[0]!;
        const visuals = localProjectiles.sampleAll(nowMs, activeRows.values(), emptyCollision);
        expect(visuals).toHaveLength(1);
        const along = (pos.x - origin.x / FIXED_UNITS_PER_PIXEL) * aim.x
          + (pos.y - origin.y / FIXED_UNITS_PER_PIXEL) * aim.y;
        samples.push({ nowMs, count: queued.length, x: pos.x, y: pos.y, along, hit: visuals[0]!.hit });
      }

      // Never goes backwards in any frame; strictly advances in every flying frame.
      let reachedLanding = false;
      for (let i = 1; i < samples.length; i += 1) {
        const prev = samples[i - 1]!;
        const curr = samples[i]!;
        expect(curr.along).toBeGreaterThanOrEqual(prev.along - 1e-6);
        if (!prev.hit && !curr.hit) {
          const atFinalRange = Math.abs(curr.along - (hitTargetX - origin.x) / FIXED_UNITS_PER_PIXEL) < 1;
          if (!atFinalRange && !reachedLanding) {
            expect(curr.along).toBeGreaterThan(prev.along + 1e-4);
          } else {
            reachedLanding = true;
          }
        }
      }

      // Hit sound and stuck arrow arrive together once the drawn arrow gets there, not before.
      expect(hitSounds).toHaveLength(1);
      const firstHitFrame = samples.find((s) => s.hit);
      expect(firstHitFrame).toBeDefined();
      expect(hitSounds[0]!.nowMs).toBe(firstHitFrame!.nowMs);
      expect(Math.hypot(
        firstHitFrame!.x - hitTargetX / FIXED_UNITS_PER_PIXEL,
        firstHitFrame!.y - hitTargetY / FIXED_UNITS_PER_PIXEL,
      )).toBeLessThan(2);
    },
  );

  it('handles mounted bow, sling stones, and several shots in quick succession without overwriting or doubling', () => {
    const registry = bootstrapContentRegistry();
    const tracker = new LocalProjectileTracker();
    const range = bowChargedRangePixels(500);
    const encoded = encodedBowTargetAim(120, -60, range)!;
    const shot = bowShotForTarget(encoded.x, encoded.y, range)!;
    const origin = { x: 2_000, y: 3_000 };

    // Fire 3 rapid shots: bow, mounted bow, and sling stone, before any server row arrives.
    tracker.start({
      token: 1, ammunitionItemKind: 'arrow', origin,
      velocity: { x: shot.velocityX, y: shot.velocityY }, lifetimeTicks: shot.lifetimeTicks,
      startedAtMs: 0, mounted: false, ownerProjectileIdsAtRelease: new Set(), releasedAtAuthorityTick: 50n,
    });
    tracker.start({
      token: 2, ammunitionItemKind: 'arrow', origin,
      velocity: { x: shot.velocityX, y: shot.velocityY }, lifetimeTicks: shot.lifetimeTicks,
      startedAtMs: 120, mounted: true, ownerProjectileIdsAtRelease: new Set(), releasedAtAuthorityTick: 52n,
    });
    tracker.start({
      token: 3, ammunitionItemKind: 'stone', origin,
      velocity: { x: shot.velocityX, y: shot.velocityY }, lifetimeTicks: shot.lifetimeTicks,
      startedAtMs: 240, mounted: false, ownerProjectileIdsAtRelease: new Set(), releasedAtAuthorityTick: 54n,
    });

    const serverRows = new Map<bigint, ServerProjectileRowLike>();
    // Confirm them under 150ms delay.
    const row1 = makeServerRow({
      id: 101n, x: origin.x, y: origin.y, velocityX: shot.velocityX, velocityY: shot.velocityY,
      spawnedTick: 51n, expiresTick: BigInt(51 + shot.lifetimeTicks + 1), state: 'flying', ammunitionItemKind: 'arrow',
    });
    const row2 = makeServerRow({
      id: 102n, x: origin.x, y: origin.y, velocityX: shot.velocityX, velocityY: shot.velocityY,
      spawnedTick: 53n, expiresTick: BigInt(53 + shot.lifetimeTicks + 1), state: 'flying', ammunitionItemKind: 'arrow',
    });
    const row3 = makeServerRow({
      id: 103n, x: origin.x, y: origin.y, velocityX: shot.velocityX, velocityY: shot.velocityY,
      spawnedTick: 55n, expiresTick: BigInt(55 + shot.lifetimeTicks + 1), state: 'flying', ammunitionItemKind: 'stone',
    });

    serverRows.set(101n, row1);
    tracker.observeServerRow(row1, 51n, 150, false);
    serverRows.set(102n, row2);
    tracker.observeServerRow(row2, 53n, 270, true);
    serverRows.set(103n, row3);
    tracker.observeServerRow(row3, 55n, 390, false);

    const queued: WorldDepthItem[] = [];
    enqueueGameplayProjectiles({
      visible: visibleWorldBounds(0, 0, 800, 600, 1, 64),
      enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => { queued.push(item); },
      context: {}, art: {}, cameraX: 0, cameraY: 0, scale: 1,
      debugEntitiesHidden: false,
      snapshot: {
        identityHex: 'local',
        content: { registry },
        projectiles: serverRows.values(),
        combatTargets: new Map(),
        npcs: [],
      },
      projectileDisplay: new Map(),
      projectileFlightTicks: new Map(),
      projectileHitProgress: new Map(),
      renderTickClock: new RenderTickClock(),
      localProjectiles: tracker,
      localProjectileNowMs: 410,
      projectileCollision: emptyCollision,
    } as unknown as Parameters<typeof enqueueGameplayProjectiles>[0]);

    // Exactly 3 distinct visuals (no overwrite, no duplicate server+local draw).
    expect(queued).toHaveLength(3);
    const visuals = tracker.sampleAll(410, serverRows.values(), emptyCollision);
    expect(visuals.map((v) => v.projectileId)).toEqual([101n, 102n, 103n]);
    expect(visuals.map((v) => v.mounted)).toEqual([false, true, false]);
    expect(visuals.map((v) => v.ammunitionItemKind)).toEqual(['arrow', 'arrow', 'stone']);
  });

  it('ends calmly when refused by the world or when an unexpected earlier hit arrives', () => {
    const tracker = new LocalProjectileTracker();
    const hits: LocalProjectileHitEvent[] = [];
    tracker.start({
      token: 1, ammunitionItemKind: 'arrow', origin: { x: 1_000, y: 1_000 },
      velocity: { x: 100, y: 0 }, lifetimeTicks: 10, startedAtMs: 0, mounted: false,
      ownerProjectileIdsAtRelease: new Set(), releasedAtAuthorityTick: 10n,
    });
    expect(tracker.sampleAll(50, [], emptyCollision, (e) => hits.push(e))).toHaveLength(1);
    tracker.reject(1);
    expect(tracker.sampleAll(70, [], emptyCollision, (e) => hits.push(e))).toHaveLength(0);
    expect(hits).toHaveLength(0);

    // Unexpected hit behind where the drawn arrow has already flown: settles calmly without jumping back.
    tracker.start({
      token: 2, ammunitionItemKind: 'arrow', origin: { x: 1_000, y: 1_000 },
      velocity: { x: 100, y: 0 }, lifetimeTicks: 10, startedAtMs: 100, mounted: false,
      ownerProjectileIdsAtRelease: new Set(), releasedAtAuthorityTick: 12n,
    });
    const mid = tracker.sampleAll(300, [], emptyCollision, (e) => hits.push(e))[0]!;
    expect(mid.x).toBe(1_400);
    const earlyHit = makeServerRow({
      id: 77n, x: 1_150, y: 1_000, velocityX: 100, velocityY: 0,
      spawnedTick: 12n, expiresTick: 20n, state: 'hit', hitKind: 'terrain', hitId: '1:1',
    });
    tracker.observeServerRow(earlyHit, 14n, 300, false);
    const after = tracker.sampleAll(316, [earlyHit], emptyCollision, (e) => hits.push(e))[0]!;
    expect(after.hit).toBe(true);
    expect(after.x).toBeGreaterThanOrEqual(mid.x);
    expect(hits).toHaveLength(1);
    tracker.deleteServerProjectile(77n);
    expect(tracker.sampleAll(332, [], emptyCollision)).toHaveLength(0);
  });

  it('sends the three arrows of a fan off together, and none of them appears twice when the world answers', () => {
    const draw = bootstrapContentRegistry().weaponKinds.get('weapon_kind:short_bow')!.draw!, arrows = specialVolley(draw.special, 9).arrows, tracker = new LocalProjectileTracker();
    const ways = arrows.map(({ angleDegrees }) => rotatedShot(100, 0, angleDegrees)); expect(ways).toHaveLength(3);
    ways.forEach((velocity, part) => { tracker.start({ token: 5, part, ammunitionItemKind: 'arrow', origin: { x: 1_000, y: 1_000 }, velocity, lifetimeTicks: 10, startedAtMs: 0, mounted: false, ownerProjectileIdsAtRelease: new Set(), releasedAtAuthorityTick: 10n }); });
    const early = tracker.sampleAll(50, [], emptyCollision); expect(early).toHaveLength(3); expect(new Set(early.map(({ tie }) => tie)).size).toBe(3);
    // The rows may come in any order; each finds the arrow that flies its way.
    const rows = ways.map(({ x, y }, index) => makeServerRow({ id: BigInt(50 + index), x: 1_000, y: 1_000, velocityX: x, velocityY: y, spawnedTick: 12n, expiresTick: 23n, state: 'flying' })).reverse();
    for (const row of rows) tracker.observeServerRow(row, 12n, 120, false);
    const bound = tracker.sampleAll(130, rows, emptyCollision); expect(bound).toHaveLength(3);
    for (const { projectileId, tie } of bound) expect(tie).toBe(`projectile:local:5${projectileId === 50n ? '' : `:${Number(projectileId) - 50}`}`);
    // A shot the world refuses takes the whole fan with it.
    ways.forEach((velocity, part) => { tracker.start({ token: 6, part, ammunitionItemKind: 'arrow', origin: { x: 1_000, y: 1_000 }, velocity, lifetimeTicks: 10, startedAtMs: 200, mounted: false, ownerProjectileIdsAtRelease: new Set([50n, 51n, 52n]), releasedAtAuthorityTick: 14n }); });
    expect(tracker.activeCount).toBe(6); tracker.reject(6); expect(tracker.activeCount).toBe(3);
  });

  it('keeps other players projectiles on the delayed RenderTickClock unchanged', () => {
    const registry = bootstrapContentRegistry();
    const tracker = new LocalProjectileTracker();
    const clock = new RenderTickClock();
    clock.advance(0, 100n);
    const buf = new ProjectileSnapshotBuffer();
    const remoteRow = makeServerRow({
      id: 999n,
      owner: { toHexString: () => 'other-player' },
      x: 2_000, y: 2_000,
      velocityX: 80, velocityY: 0,
      spawnedTick: 100n, expiresTick: 111n, state: 'flying',
    });
    buf.push({
      authorityTick: 100n, spawnedTick: 100n,
      x: 2_000, y: 2_000, velocityX: 80, velocityY: 0, state: 'flying',
    });
    const display = new Map<bigint, SampledProjectile>([[999n, buf.sample(clock.renderTick)!]]);
    const queued: Array<{ x: number; y: number; item: WorldDepthItem }> = [];
    // Just south of a lamp the side turned to the viewer is black. Something as small as a shot takes the light of its place.
    const faces = new Set<string | undefined>();
    enqueueGameplayProjectiles({
      visible: visibleWorldBounds(0, 0, 800, 600, 1, 64),
      enqueueWorldDepth: (x: number, y: number, item: WorldDepthItem, _sampleY?: number, face?: string) => { queued.push({ x, y, item }); faces.add(face); },
      context: {}, art: {}, cameraX: 0, cameraY: 0, scale: 1,
      debugEntitiesHidden: false,
      snapshot: {
        identityHex: 'local',
        content: { registry },
        projectiles: [remoteRow],
        combatTargets: new Map(),
        npcs: [],
      },
      projectileDisplay: display,
      projectileFlightTicks: new Map([[999n, 10]]),
      projectileHitProgress: new Map(),
      renderTickClock: clock,
      localProjectiles: tracker,
      localProjectileNowMs: 100,
      projectileCollision: emptyCollision,
    } as unknown as Parameters<typeof enqueueGameplayProjectiles>[0]);
    expect([...faces]).toEqual(['omni']);

    expect(queued).toHaveLength(1);
    expect(queued[0]!.item.tie).toBe('projectile:999');
    expect(queued[0]!.x).toBe(2_000 / FIXED_UNITS_PER_PIXEL);
  });
});
