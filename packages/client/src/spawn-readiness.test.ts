import { describe, expect, it } from 'vitest';
import { TOPSIDE_SPACE_ID } from '@orchard/sim';
import type { WorldChunkManifest } from '@orchard/sim/world-chunk';
import { chunkSpawnReadiness, groundSpaceOf, SPAWN_READINESS_TIMEOUT_MS, SpawnReadinessGate, type SpawnReadinessInput, type SpawnReadinessStore } from './spawn-readiness.js';

/** A 13 x 13 chunk topside manifest; `resident` and `pinned` are chunk keys. */
function store(resident: Iterable<string>, pinned: Iterable<string>): SpawnReadinessStore {
  const chunks = Array.from({ length: 169 }, (_, index) => ({ cx: index % 13, cy: Math.floor(index / 13), contentHash: `h${index}`, byteLength: 1 }));
  const present = new Set(resident), pins = new Set(pinned);
  return { manifest: { chunks } as unknown as WorldChunkManifest, isPinned: key => pins.has(key),
    peekChunk: (cx, cy) => present.has(`${cx}:${cy}`) ? {} : undefined };
}
const window = (cx: number, cy: number) => Array.from({ length: 25 }, (_, index) => `${cx - 2 + index % 5}:${cy - 2 + Math.floor(index / 5)}`);
const ring = (cx: number, cy: number) => Array.from({ length: 9 }, (_, index) => `${cx - 1 + index % 3}:${cy - 1 + Math.floor(index / 3)}`);
const on = (overrides: Partial<SpawnReadinessInput> = {}): SpawnReadinessInput =>
  ({ mode: 'on', state: 'on', store: store(ring(6, 6), window(6, 6)), spaceId: TOPSIDE_SPACE_ID, tileX: 6 * 64 + 10, tileY: 6 * 64 + 10, ...overrides });

describe('spawn readiness (static world S4f)', () => {
  it('goes through the land once, however often it is asked (BUG-285)', () => {
    const real = store(ring(6, 6), window(6, 6)); let walks = 0, asked = 0;
    const chunks = new Proxy(real.manifest.chunks as object[], { get: (target, key, self) => { if (key === 'map' || key === Symbol.iterator || key === 'some' || key === 'filter') walks += 1; return Reflect.get(target, key, self) as unknown; } });
    const counted: SpawnReadinessStore = { manifest: { chunks } as unknown as WorldChunkManifest, isPinned: real.isPinned, peekChunk: (cx, cy) => { asked += 1; return real.peekChunk(cx, cy); } };
    for (let time = 0; time < 100; time += 1) expect(chunkSpawnReadiness(on({ store: counted }))).toMatchObject({ ready: true, reason: 'resident' });
    expect(walks).toBe(1); expect(asked).toBe(900);
  });

  it('waits ("world updating") on topside without an `on` runtime, never in other spaces or without a position (S6)', () => {
    for (const mode of ['off', 'shadow', undefined] as const) {
      expect(chunkSpawnReadiness(on({ mode, store: undefined, state: 'loading' }))).toEqual({ ready: false, reason: 'world_updating', missing: 0 });
    }
    expect(chunkSpawnReadiness(on({ spaceId: 5, store: undefined }))).toMatchObject({ ready: true, reason: 'other_space' });
    expect(chunkSpawnReadiness(on({ tileX: undefined }))).toMatchObject({ ready: true, reason: 'no_position' });
  });

  it('waits, without timing out, for a homestead exterior\'s topside patch (S6)', () => {
    const waiting = on({ spaceId: 5, store: undefined, awaitingSpaceTerrain: true });
    expect(chunkSpawnReadiness(waiting)).toEqual({ ready: false, reason: 'awaiting_space_terrain', missing: 0 });
    const gate = new SpawnReadinessGate();
    gate.update(waiting, 0);
    expect(gate.update(waiting, SPAWN_READINESS_TIMEOUT_MS * 3)).toMatchObject({ ready: false, reason: 'awaiting_space_terrain' });
    expect(gate.update({ ...waiting, awaitingSpaceTerrain: false }, SPAWN_READINESS_TIMEOUT_MS * 3)).toMatchObject({ ready: true, reason: 'other_space' });
    expect(gate.update({ ...waiting, awaitingSpaceTerrain: false, awaitingSpacePictures: true }, SPAWN_READINESS_TIMEOUT_MS * 3)).toMatchObject({ ready: false, reason: 'awaiting_space_pictures' });
    expect(chunkSpawnReadiness(on({ awaitingSpacePictures: true }))).toMatchObject({ ready: true });
  });

  it('waits in `on` for a serving store while one is loading, and shows "world updating" when none will serve (S6)', () => {
    for (const state of ['idle', 'subscribing', 'loading', 'awaiting_heads']) {
      expect(chunkSpawnReadiness(on({ store: undefined, state }))).toMatchObject({ ready: false, reason: 'awaiting_store' });
    }
    for (const state of ['awaiting_publication', 'subscription_error', 'chunk_fetch_404', 'chunk_manifest_space_mismatch']) {
      expect(chunkSpawnReadiness(on({ store: undefined, state }))).toMatchObject({ ready: false, reason: 'world_updating' });
    }
  });

  it('shows "world updating", never a frozen ready, while a resident store\'s collision cannot serve (S6)', () => {
    for (const reason of ['traversal_policy_mismatch', 'incomplete: map_records:x', 'window_unavailable', 'collision_build_failed', 'shadow_missing']) {
      expect(chunkSpawnReadiness(on({ collisionBlocked: reason })), reason).toEqual({ ready: false, reason: 'world_updating', missing: 0, blockedBy: reason });
    }
    expect(chunkSpawnReadiness(on({ collisionBlocked: null }))).toMatchObject({ ready: true, reason: 'resident' });
    const gate = new SpawnReadinessGate();
    gate.update(on({ collisionBlocked: 'traversal_policy_mismatch' }), 0);
    expect(gate.update(on({ collisionBlocked: 'traversal_policy_mismatch' }), SPAWN_READINESS_TIMEOUT_MS * 3)).toMatchObject({ ready: false, reason: 'world_updating' });
  });

  it('is fed the world source\'s collision block by the game (S6)', async () => {
    const { readFileSync } = await import('node:fs');
    const main = readFileSync(new URL('./overworld-main.ts', import.meta.url), 'utf8');
    const readiness = main.slice(main.indexOf('function terrainReadiness('), main.indexOf('function currentWorldLoadingStage('));
    expect(readiness).toContain('collisionBlocked: worldSource.collisionBlocked,');
  });

  it('waits for the pinned chunks\' art packs once the ring is resident, within the timeout (S6)', () => {
    expect(chunkSpawnReadiness(on({ atlasPacksPending: true }))).toEqual({ ready: false, reason: 'awaiting_art', missing: 0 });
    expect(chunkSpawnReadiness(on({ atlasPacksPending: false }))).toMatchObject({ ready: true, reason: 'resident' });
    const gate = new SpawnReadinessGate();
    gate.update(on({ atlasPacksPending: true }), 0);
    expect(gate.update(on({ atlasPacksPending: true }), SPAWN_READINESS_TIMEOUT_MS)).toMatchObject({ ready: true, reason: 'timeout' });
  });

  it('waits for the spawn chunk and its ring, not the rest of the window', () => {
    expect(chunkSpawnReadiness(on())).toMatchObject({ ready: true, reason: 'resident' });
    const partial = ring(6, 6).filter(key => key !== '7:7');
    expect(chunkSpawnReadiness(on({ store: store(partial, window(6, 6)) }))).toEqual({ ready: false, reason: 'awaiting_chunks', missing: 1, missingKeys: ['7:7'] });
    // The outer window ring may still be loading.
    expect(chunkSpawnReadiness(on({ store: store(ring(6, 6), window(6, 6)) })).ready).toBe(true);
    // At the map corner the ring is clipped to published chunks.
    expect(chunkSpawnReadiness(on({ tileX: 5, tileY: 5, store: store(['0:0', '1:0', '0:1', '1:1'], window(2, 2)) })).ready).toBe(true);
    // A teleport: the pin still covers the old place, so the new ring cannot load yet.
    expect(chunkSpawnReadiness(on({ tileX: 64, tileY: 64 }))).toMatchObject({ ready: false, reason: 'awaiting_pin' });
  });

  it('never times out while no store serves: there is no whole map to fall back to (S6)', () => {
    const gate = new SpawnReadinessGate();
    for (const waiting of [on({ store: undefined, state: 'loading' }), on({ mode: 'off', store: undefined, state: 'off' })]) {
      expect(gate.update(waiting, 1_000).ready).toBe(false);
      expect(gate.update(waiting, 1_000 + 10 * SPAWN_READINESS_TIMEOUT_MS).ready).toBe(false);
      expect(gate.update(on(), 1_000 + 11 * SPAWN_READINESS_TIMEOUT_MS)).toMatchObject({ ready: true, reason: 'resident' });
    }
  });

  it('gives up on missing ring chunks after the timeout rather than lock a player out, and starts over once ready', () => {
    const gate = new SpawnReadinessGate();
    const waiting = on({ store: store(ring(6, 6).filter(key => key !== '7:7'), window(6, 6)) });
    expect(gate.update(waiting, 1_000).ready).toBe(false);
    expect(gate.update(waiting, 1_000 + SPAWN_READINESS_TIMEOUT_MS - 1).ready).toBe(false);
    expect(gate.update(waiting, 1_000 + SPAWN_READINESS_TIMEOUT_MS)).toMatchObject({ ready: true, reason: 'timeout' });
    expect(gate.status(1_000 + SPAWN_READINESS_TIMEOUT_MS)).toMatchObject({ reason: 'timeout', waits: 1, timeouts: 1, waitedMs: SPAWN_READINESS_TIMEOUT_MS });
    expect(gate.update(on(), 30_000)).toMatchObject({ ready: true, reason: 'resident' });
    expect(gate.update(waiting, 31_000).ready).toBe(false);
    expect(gate.status(31_500)).toMatchObject({ waits: 2, timeouts: 1, waitedMs: 500 });
  });

  it('counts failed and given-up ring chunks as resolved, so a failing chunk never re-arms the wait', () => {
    const partial = ring(6, 6).filter(key => key !== '7:7');
    const failing = store(partial, window(6, 6));
    // A chunk whose load failed reads as solid void: nothing to wait for.
    expect(chunkSpawnReadiness(on({ store: failing, resolved: new Set(['7:7']) }))).toMatchObject({ ready: true, reason: 'resident' });
    // Given up on once (the timeout), it stays resolved for that publication.
    const gate = new SpawnReadinessGate();
    expect(gate.update(on({ store: failing }), 0)).toMatchObject({ ready: false, missingKeys: ['7:7'] });
    expect(gate.update(on({ store: failing }), SPAWN_READINESS_TIMEOUT_MS)).toMatchObject({ ready: true, reason: 'timeout' });
    // Away (another space) and back: still ready at once.
    expect(gate.update(on({ store: failing, spaceId: 5 }), SPAWN_READINESS_TIMEOUT_MS + 1)).toMatchObject({ ready: true, reason: 'other_space' });
    expect(gate.update(on({ store: failing }), SPAWN_READINESS_TIMEOUT_MS + 2)).toMatchObject({ ready: true, reason: 'resident' });
    expect(gate.status(SPAWN_READINESS_TIMEOUT_MS + 2)).toMatchObject({ waits: 1, timeouts: 1 });
    // A new publication (manifest) starts over.
    const next = store(partial, window(6, 6));
    expect(gate.update(on({ store: next }), SPAWN_READINESS_TIMEOUT_MS + 3).ready).toBe(false);
  });

  it('waits until the served window holds the ring the store already has (collision and drawing come from it)', () => {
    const rect = { cx: 4, cy: 4, columns: 5, rows: 5 };
    const lagging = { rect, present: new Set(window(6, 6).filter(key => key !== '7:7')) };
    expect(chunkSpawnReadiness(on({ window: lagging }))).toMatchObject({ ready: false, reason: 'awaiting_window', missing: 1 });
    expect(chunkSpawnReadiness(on({ window: { rect, present: new Set(window(6, 6)) } }))).toMatchObject({ ready: true, reason: 'resident' });
    // A window elsewhere (before the view moves after a teleport) is not the window to check.
    expect(chunkSpawnReadiness(on({ window: { rect: { cx: 0, cy: 0, columns: 5, rows: 5 }, present: new Set() } })).ready).toBe(true);
  });

  it('asks for the ground of the island while a house, a mine or another land is still shown', () => {
    const land = { spaceId: 7, ground: true }, house = { spaceId: 9, ground: false }, island = { spaceId: TOPSIDE_SPACE_ID, ground: true };
    const published = (space: { readonly ground: boolean }) => space.ground;
    for (const shown of [house, land, island]) expect(groundSpaceOf(TOPSIDE_SPACE_ID, shown, published)).toBe(TOPSIDE_SPACE_ID);
    expect(groundSpaceOf(7, land, published)).toBe(7);
    expect([groundSpaceOf(9, house, published), groundSpaceOf(7, house, published), groundSpaceOf(undefined, island, published)]).toEqual([null, null, null]);
  });
});
