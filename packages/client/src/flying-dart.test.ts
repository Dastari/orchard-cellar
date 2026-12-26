import { bootstrapContentRegistry } from '@orchard/sim';
import { visibleWorldBounds } from '@orchard/engine/camera';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { expect, it } from 'vitest';
import { enqueueGameplayProjectiles } from './gameplay-painter-projectiles.js';
import { LocalProjectileTracker } from './local-projectile-flight.js';


const T = 256, TICK = 50, FLIGHT = 5, registry = bootstrapContentRegistry(), open = { width: 64, height: 64, blocked: new Uint8Array(64 * 64) };

/** One anonymous row suffices for every frame, including on the shooter's screen. */
it.each(['dart_sleep', 'dart_poison', 'dart_plain'])('draws %s from the mouth to the target only during its flight', item => {
  const tracker = new LocalProjectileTracker(), drawn: number[] = [];
  const dart = { id: 1n, item, spaceId: 0, fromX: 5 * T, fromY: 10 * T, x: 10 * T, y: 10 * T, deck: false, thrownTick: 100n, landsTick: 105n };
  let x: number;
  const context = { save: () => 0, restore: () => 0, translate: (at: number) => { x = at; }, scale: () => 0, rotate: () => 0, getTransform: () => ({}), setTransform: () => 0, fillRect: () => 0, fillStyle: '', globalCompositeOperation: 'source-over', globalAlpha: 1 };
  for (let ms = -16; ms < (FLIGHT + 2) * TICK; ms += 16) {
    const queued: WorldDepthItem[] = [];
    enqueueGameplayProjectiles({ visible: visibleWorldBounds(0, 0, 800, 600, 1, 64), enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => { queued.push(item); }, context, art: {}, cameraX: 0, cameraY: 0, scale: 1, debugEntitiesHidden: false,
      snapshot: { identityHex: 'me', content: { registry }, projectiles: [], combatTargets: new Map(), npcs: [] }, darts: [dart], projectileDisplay: new Map(), projectileFlightTicks: new Map(), projectileHitProgress: new Map(),
      renderTickClock: { renderTick: 100 + ms / TICK }, localProjectiles: tracker, localProjectileNowMs: ms, projectileCollision: open } as unknown as Parameters<typeof enqueueGameplayProjectiles>[0]);
    expect(queued.length).toBe(ms >= 0 && ms <= FLIGHT * TICK ? 1 : 0);
    for (const entry of queued) { x = NaN; entry.draw(); drawn.push(x); }
  }
  const at = drawn;
  expect(at.length).toBeGreaterThan(15); expect(at.every(Number.isFinite)).toBe(true);
  expect(at[0]!).toBeLessThan(5 * 16 + 4); expect(at.at(-1)!).toBeGreaterThan(9.5 * 16); expect(at.at(-1)!).toBeLessThanOrEqual(11 * 16);
  for (const [nth, x] of at.entries()) if (nth > 0) { expect(x).toBeGreaterThanOrEqual(at[nth - 1]!); expect(x - at[nth - 1]!).toBeLessThan(12); }
});
