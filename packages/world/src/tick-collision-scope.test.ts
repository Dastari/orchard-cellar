import { composeLiveIslandCollision } from './content/live-island-composition.js';
import { describe, expect, it } from 'vitest';
import { SURVIVAL_CHUNK_TILES, TILE_SIZE_FIXED, type CollisionMap } from '@orchard/sim';
import {
  TICK_COLLISION_SCOPE_RADIUS_CHUNKS,
  collisionWithinChunkScope,
  tickCollisionChunkScope,
} from './tick-collision-scope.js';
import { cellFlags } from '@orchard/sim/cell-flags';

describe('scheduled collision spatial scope', () => {
  it('covers the wildlife radius plus a one-chunk collision margin', () => {
    const scope = tickCollisionChunkScope([{ chunkX: 10, chunkY: 20 }], []);
    const diameter = TICK_COLLISION_SCOPE_RADIUS_CHUNKS * 2 + 1;
    expect(scope.size).toBe(diameter * diameter);
    expect(scope.has('6:16')).toBe(true);
    expect(scope.has('14:24')).toBe(true);
    expect(scope.has('5:20')).toBe(false);
  });

  it('unions projectile sweep neighbours without duplicate chunk probes', () => {
    const scope = tickCollisionChunkScope(
      [{ chunkX: 0, chunkY: 0 }],
      [{ chunkX: 20, chunkY: 30 }, { chunkX: 20, chunkY: 30 }],
    );
    expect(scope.has('19:29')).toBe(true);
    expect(scope.has('21:31')).toBe(true);
    expect(scope.size).toBe(81 + 9);
  });

  it('preserves signed chunk coordinates around players and projectiles', () => {
    const scope = tickCollisionChunkScope(
      [{ chunkX: -2, chunkY: -3 }],
      [{ chunkX: -20, chunkY: 4 }],
    );
    expect(scope.has('-6:-7')).toBe(true);
    expect(scope.has('2:1')).toBe(true);
    expect(scope.has('-21:3')).toBe(true);
    expect(scope.has('-19:5')).toBe(true);
  });

  it('retains obstacles crossing any selected chunk while sharing terrain arrays', () => {
    const chunkSize = SURVIVAL_CHUNK_TILES * TILE_SIZE_FIXED;
    const collision: CollisionMap = {
      width: 32,
      height: 32,
      blocked: new Uint8Array(32 * 32),
      obstacles: [
        { left: 0, top: 0, right: 10, bottom: 10 },
        { left: chunkSize - 2, top: 0, right: chunkSize + 2, bottom: 10 },
        { left: chunkSize * 3, top: 0, right: chunkSize * 3 + 10, bottom: 10 },
      ],
    };
    const scoped = collisionWithinChunkScope(collision, new Set(['1:0']));
    expect(scoped.blocked).toBe(collision.blocked);
    expect(scoped.obstacles).toEqual([collision.obstacles![1]]);
  });

  it('retains an obstacle crossing a negative chunk edge', () => {
    const chunkSize = SURVIVAL_CHUNK_TILES * TILE_SIZE_FIXED;
    const crossing = {
      left: -chunkSize - 2,
      top: -10,
      right: -chunkSize + 2,
      bottom: 10,
    };
    const collision: CollisionMap = {
      width: 1,
      height: 1,
      blocked: cellFlags([false]),
      obstacles: [crossing],
    };
    expect(collisionWithinChunkScope(collision, new Set(['-1:0'])).obstacles).toEqual([crossing]);
    expect(collisionWithinChunkScope(collision, new Set(['-2:-1'])).obstacles).toEqual([crossing]);
  });
});

it('scopes only static publication rows and preserves suppression, order, overhang and live changes', () => {
  const size = SURVIVAL_CHUNK_TILES * TILE_SIZE_FIXED;
  const box = (left: number) => ({ left, top: 0, right: left + 4, bottom: 4 });
  const terrain = { width: 1, height: 1, blocked: new Uint8Array(1) };
  const runtime = {
    ground: { ...terrain, obstacles: [box(5)] },
    water: { ...terrain, obstacles: [box(6)] },
    baseObstacles: { ground: [box(-1), box(1), box(size)], water: [] },
    suppressedDecorationObstacleKeys: { ground: new Set(['1:0:5:4']), water: new Set<string>() },
  };
  const scope = new Set(['0:0']);
  const read = (x: number, island = runtime, medium: 'ground' | 'water' = 'ground') =>
    collisionWithinChunkScope(composeLiveIslandCollision({ ...terrain, obstacles: [box(x)] }, island, medium, scope), scope).obstacles;
  expect(read(2)).toEqual([box(-1), box(2), box(5)]);
  expect(read(3)).toEqual([box(-1), box(3), box(5)]);
  expect(read(1)).toEqual([box(-1), box(5)]);
  expect(read(3, runtime, 'water')).toEqual([box(3), box(6)]);
  expect(read(3, { ...runtime, ground: { ...terrain, obstacles: [] } })).toEqual([box(-1), box(3)]);
  scope.clear();
  scope.add('1:0');
  expect(read(3)).toEqual([box(size)]);
});

it('indexed scoped composition preserves exact ordinal order and deduplicates multi-chunk overhanging obstacles', () => {
  const size = SURVIVAL_CHUNK_TILES * TILE_SIZE_FIXED;
  const terrain = { width: 1, height: 1, blocked: new Uint8Array(1) };
  const spanning = { left: size - 4, top: 0, right: size + 4, bottom: 4 };
  const authored = [
    { left: size * 2 + 1, top: 0, right: size * 2 + 5, bottom: 4 },
    spanning,
    { left: 2, top: 0, right: 6, bottom: 4 },
    { left: size + 2, top: 0, right: size + 6, bottom: 4 },
  ];
  const runtime = {
    ground: { ...terrain, obstacles: authored },
    water: { ...terrain, obstacles: [] },
    baseObstacles: { ground: [spanning, { left: 10, top: 0, right: 14, bottom: 4 }], water: [] },
    suppressedDecorationObstacleKeys: { ground: new Set<string>(), water: new Set<string>() },
  };
  // Query chunks in reverse order and include >8 distinct scopes to exercise LRU eviction and re-indexing.
  const twoChunks = new Set(['1:0', '0:0']);
  const result = composeLiveIslandCollision({ ...terrain, obstacles: [] }, runtime, 'ground', twoChunks);
  expect(result.obstacles).toEqual([
    spanning,
    { left: 10, top: 0, right: 14, bottom: 4 },
    spanning,
    { left: 2, top: 0, right: 6, bottom: 4 },
    { left: size + 2, top: 0, right: size + 6, bottom: 4 },
  ]);
  for (let i = 0; i < 12; i += 1) {
    const s = new Set([`${i}:0`]);
    const scoped = composeLiveIslandCollision({ ...terrain, obstacles: [] }, runtime, 'ground', s);
    const reference = collisionWithinChunkScope(composeLiveIslandCollision({ ...terrain, obstacles: [] }, runtime, 'ground'), s);
    expect(scoped.obstacles).toEqual(reference.obstacles);
  }
});
