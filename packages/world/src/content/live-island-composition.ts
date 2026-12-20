import { collisionObstacleTouchesChunkScope } from '../tick-collision-scope.js';
import type { CollisionMap, CollisionObstacle } from '@orchard/sim';
import type { LiveIslandCollisionRuntime } from './chunk-authority-runtime.js';

type StaticIsland = Pick<LiveIslandCollisionRuntime,
  'ground' | 'water' | 'baseObstacles' | 'suppressedDecorationObstacleKeys'>;
interface StaticGroups {
  readonly base: readonly CollisionObstacle[];
  readonly authored: readonly CollisionObstacle[];
}

// Only immutable publication geometry is shared. Runtime replacement (including
// rollback/reload) gets a new identity. Bound moving player scopes across both media.
const scopes = new WeakMap<StaticIsland, Map<string, StaticGroups>>();
function staticGroups(runtime: StaticIsland, medium: 'ground' | 'water', scope: ReadonlySet<string>): StaticGroups {
  let entries = scopes.get(runtime);
  if (!entries) scopes.set(runtime, entries = new Map());
  const key = JSON.stringify([medium, ...scope]);
  const hit = entries.get(key);
  if (hit) return hit;
  const touches = (obstacle: CollisionObstacle) => collisionObstacleTouchesChunkScope(obstacle, scope);
  const groups = {
    base: runtime.baseObstacles[medium].filter(touches),
    authored: (runtime[medium].obstacles ?? []).filter(touches),
  };
  if (entries.size >= 8) entries.delete(entries.keys().next().value!);
  entries.set(key, groups);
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
  const groups = scope === undefined ? undefined : staticGroups(runtime, medium, scope);
  const suppressedObstacleKeys = runtime.suppressedDecorationObstacleKeys[medium];
  // S3-final: the static base group (generated decorations) comes from the publication, ahead of the
  // live rows `base` carries (the island base itself has no obstacles), all filtered by the keys.
  const retainedBaseObstacles = [...(groups?.base ?? runtime.baseObstacles[medium]), ...(base.obstacles ?? [])].filter((obstacle) => !suppressedObstacleKeys.has(
    `${obstacle.left}:${obstacle.top}:${obstacle.right}:${obstacle.bottom}`,
  ));
  return {
    ...base,
    ...authored,
    obstacles: [...retainedBaseObstacles, ...(groups?.authored ?? authored.obstacles ?? [])],
  };
}

/** Whether a runtime's map suppresses a generated resource (null: no runtime, nothing suppressed). */
export function runtimeSuppressesGeneratedResource(runtime: Pick<LiveIslandCollisionRuntime, 'generatedSuppressions'> | null,
  resourceId: bigint): boolean {
  return runtime?.generatedSuppressions.has(`resource-${resourceId}`) ?? false;
}
