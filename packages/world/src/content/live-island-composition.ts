import { SURVIVAL_CHUNK_TILES, TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle } from '@orchard/sim';
import type { LiveIslandCollisionRuntime } from './chunk-authority-runtime.js';

type StaticIsland = Pick<LiveIslandCollisionRuntime,
  'ground' | 'water' | 'baseObstacles' | 'suppressedDecorationObstacleKeys'>;
interface StaticGroups {
  readonly base: readonly CollisionObstacle[];
  readonly authored: readonly CollisionObstacle[];
}
interface ObstacleChunkIndex {
  readonly list: readonly CollisionObstacle[];
  readonly buckets: Map<string, number[]>;
  readonly seen: Uint32Array;
  epoch: number;
}
interface MediumStaticIndex {
  readonly base: ObstacleChunkIndex;
  readonly authored: ObstacleChunkIndex;
  readonly scopes: Map<string, StaticGroups>;
}

const CHUNK_SIZE_FIXED = SURVIVAL_CHUNK_TILES * TILE_SIZE_FIXED;

function buildObstacleChunkIndex(list: readonly CollisionObstacle[]): ObstacleChunkIndex {
  const buckets = new Map<string, number[]>();
  for (let index = 0; index < list.length; index += 1) {
    const obstacle = list[index]!;
    const left = Math.floor(obstacle.left / CHUNK_SIZE_FIXED);
    const right = Math.floor(obstacle.right / CHUNK_SIZE_FIXED);
    const top = Math.floor(obstacle.top / CHUNK_SIZE_FIXED);
    const bottom = Math.floor(obstacle.bottom / CHUNK_SIZE_FIXED);
    if (left === right && top === bottom) {
      const key = `${left}:${top}`;
      const bucket = buckets.get(key);
      if (bucket === undefined) buckets.set(key, [index]);
      else bucket.push(index);
      continue;
    }
    for (let chunkY = top; chunkY <= bottom; chunkY += 1) {
      for (let chunkX = left; chunkX <= right; chunkX += 1) {
        const key = `${chunkX}:${chunkY}`;
        const bucket = buckets.get(key);
        if (bucket === undefined) buckets.set(key, [index]);
        else bucket.push(index);
      }
    }
  }
  return { list, buckets, seen: new Uint32Array(list.length), epoch: 0 };
}

function queryObstacleChunkIndex(index: ObstacleChunkIndex, scope: ReadonlySet<string>): readonly CollisionObstacle[] {
  if (index.list.length === 0 || scope.size === 0) return [];
  let epoch = (index.epoch + 1) >>> 0;
  if (epoch === 0) {
    index.seen.fill(0);
    epoch = 1;
  }
  index.epoch = epoch;
  const matched: number[] = [];
  let ordered = true;
  let last = -1;
  for (const chunkKey of scope) {
    const bucket = index.buckets.get(chunkKey);
    if (bucket === undefined) continue;
    for (let i = 0; i < bucket.length; i += 1) {
      const idx = bucket[i]!;
      if (index.seen[idx] === epoch) continue;
      index.seen[idx] = epoch;
      if (idx < last) ordered = false;
      last = idx;
      matched.push(idx);
    }
  }
  if (matched.length === 0) return [];
  if (!ordered) matched.sort((a, b) => a - b);
  const out = new Array<CollisionObstacle>(matched.length);
  for (let i = 0; i < matched.length; i += 1) out[i] = index.list[matched[i]!]!;
  return out;
}

// Only immutable publication geometry is shared. Runtime replacement (including
// rollback/reload) gets a new identity. Bound moving player scopes across both media.
const runtimeIndexes = new WeakMap<StaticIsland, { ground?: MediumStaticIndex; water?: MediumStaticIndex }>();

function mediumIndex(runtime: StaticIsland, medium: 'ground' | 'water'): MediumStaticIndex {
  let pair = runtimeIndexes.get(runtime);
  if (pair === undefined) runtimeIndexes.set(runtime, pair = {});
  let indexed = pair[medium];
  if (indexed !== undefined) return indexed;
  const suppressed = runtime.suppressedDecorationObstacleKeys[medium];
  const rawBase = runtime.baseObstacles[medium];
  const retainedBase = suppressed.size === 0
    ? rawBase
    : rawBase.filter((obstacle) => !suppressed.has(`${obstacle.left}:${obstacle.top}:${obstacle.right}:${obstacle.bottom}`));
  indexed = {
    base: buildObstacleChunkIndex(retainedBase),
    authored: buildObstacleChunkIndex(runtime[medium].obstacles ?? []),
    scopes: new Map(),
  };
  pair[medium] = indexed;
  return indexed;
}

function scopeCacheKey(scope: ReadonlySet<string>): string {
  let key = '';
  for (const chunk of scope) key = key.length === 0 ? chunk : `${key}|${chunk}`;
  return key;
}

function staticGroups(indexed: MediumStaticIndex, scope: ReadonlySet<string>): StaticGroups {
  const key = scopeCacheKey(scope);
  const hit = indexed.scopes.get(key);
  if (hit !== undefined) {
    // Refresh LRU position so hot stationary scopes survive transient movements.
    indexed.scopes.delete(key);
    indexed.scopes.set(key, hit);
    return hit;
  }
  const groups: StaticGroups = {
    base: queryObstacleChunkIndex(indexed.base, scope),
    authored: queryObstacleChunkIndex(indexed.authored, scope),
  };
  if (indexed.scopes.size >= 8) indexed.scopes.delete(indexed.scopes.keys().next().value!);
  indexed.scopes.set(key, groups);
  return groups;
}

/**
 * The topside collision composition over a live-island runtime: the runtime's channels over the
 * base, then its static base group and the base's live rows (resources, chests, placeables), all
 * filtered by the runtime's suppressed decoration keys, then the runtime's authored obstacles.
 *
 * The world module composes this over the published chunk runtime (`liveMapCollisionForSpace`);
 * the chunk materializer (Studio, static world S7b) composes it over the compiled island to author
 * and verify every publication, so both run exactly this code.
 */
export function composeLiveIslandCollision(base: CollisionMap, runtime: StaticIsland,
  medium: 'ground' | 'water', scope?: ReadonlySet<string>): CollisionMap {
  const authored = medium === 'ground' ? runtime.ground : runtime.water;
  const indexed = mediumIndex(runtime, medium);
  const groups = scope === undefined ? undefined : staticGroups(indexed, scope);
  const suppressedObstacleKeys = runtime.suppressedDecorationObstacleKeys[medium];
  // S3-final: the static base group (generated decorations) comes from the publication, ahead of the
  // live rows `base` carries (the island base itself has no obstacles), all filtered by the keys.
  const staticBase = groups?.base ?? indexed.base.list;
  const liveBase = base.obstacles;
  const authoredList = groups?.authored ?? authored.obstacles ?? [];
  let obstacles: CollisionObstacle[];
  if (liveBase === undefined || liveBase.length === 0) {
    obstacles = staticBase.length === 0 ? [...authoredList]
      : authoredList.length === 0 ? [...staticBase]
      : [...staticBase, ...authoredList];
  } else if (suppressedObstacleKeys.size === 0) {
    obstacles = [...staticBase, ...liveBase, ...authoredList];
  } else {
    obstacles = [...staticBase];
    for (let i = 0; i < liveBase.length; i += 1) {
      const obstacle = liveBase[i]!;
      if (!suppressedObstacleKeys.has(`${obstacle.left}:${obstacle.top}:${obstacle.right}:${obstacle.bottom}`)) {
        obstacles.push(obstacle);
      }
    }
    for (let i = 0; i < authoredList.length; i += 1) obstacles.push(authoredList[i]!);
  }
  return {
    ...base,
    ...authored,
    obstacles,
  };
}

/** Whether a runtime's map suppresses a generated resource (null: no runtime, nothing suppressed). */
export function runtimeSuppressesGeneratedResource(runtime: Pick<LiveIslandCollisionRuntime, 'generatedSuppressions'> | null,
  resourceId: bigint): boolean {
  return runtime?.generatedSuppressions.has(`resource-${resourceId}`) ?? false;
}
