import { compareTraversalCollision, mediumTraversalCollision, resolveTraversalAbilities,
  type MediumCollisionChannels, type TraversalShadowDifference } from '../traversal.js';
import type { CollisionMap } from '../state.js';
import { runtimeNpcMount, type NpcContentReference } from './npc-runtime.js';
import type { ContentRegistry } from './registry.js';
import type { WorldRulesContentDefinition } from './world-rules-definition.js';

/** Unique semantic ownership, independent of a particular definition id. */
export function runtimeTraversalPolicy(registry: ContentRegistry): WorldRulesContentDefinition | null {
  const policies = [...registry.worldRules.values()].filter(row => row.retired !== true && row.profile === 'traversal');
  if (policies.length > 1) throw new Error('ambiguous_traversal_policy');
  return policies[0] ?? null;
}
export interface RuntimeTraversalEffect {
  readonly effectKind: string;
  readonly expiresTick: bigint;
}
export type RuntimeTraversalActor =
  | { readonly kind: 'player'; readonly mount?: NpcContentReference | null; readonly effects?: readonly RuntimeTraversalEffect[] }
  | { readonly kind: 'projectile' }
  | { readonly kind: 'placement'; readonly medium: 'ground' | 'water' }
  | { readonly kind: 'definition'; readonly definitionId: string };

/** null denotes a legacy definition that has not yet been backfilled, while an
 * explicitly empty grant set is authoritative and must never fall back. */
export function runtimeTraversalAbilities(
  registry: ContentRegistry,
  policy: WorldRulesContentDefinition,
  actor: RuntimeTraversalActor,
  tick: bigint,
): ReadonlySet<string> | null {
  if (actor.kind === 'projectile') return new Set(policy.projectileAbilities);
  if (actor.kind === 'placement') return new Set(actor.medium === 'water' ? policy.boatPlacementAbilities : policy.placementAbilities);
  if (actor.kind === 'definition') {
    const definition = registry.definitions.get(actor.definitionId);
    if (definition === undefined || definition.retired === true || !('traversalAbilities' in definition)
      || definition.traversalAbilities === undefined) return null;
    return new Set(definition.traversalAbilities);
  }
  const mount = actor.mount == null ? null : runtimeNpcMount(registry, actor.mount);
  if (actor.mount != null && (mount === null || mount.traversalAbilities === undefined || mount.replacesAbilities === undefined)) return null;
  const effects = (actor.effects ?? []).filter(effect => effect.expiresTick > tick).flatMap(effect => {
    const definition = registry.effects.get(effect.effectKind.startsWith('effect:') ? effect.effectKind : `effect:${effect.effectKind}`);
    if (definition === undefined || definition.retired === true || definition.traversalAbilities === undefined) return [];
    // bigint lifetime comparison above avoids lossy authority tick conversion.
    return [{ traversalAbilities: definition.traversalAbilities, expiresAtTick: 1 }];
  });
  return resolveTraversalAbilities({ traversalAbilities: policy.playerAbilities }, mount === null ? null : {
    traversalAbilities: mount.traversalAbilities!, replacesAbilities: mount.replacesAbilities!,
  }, effects, 0);
}

export interface RuntimeTraversalProjection {
  readonly collision: CollisionMap;
  readonly candidate: CollisionMap | null;
  readonly differences: readonly TraversalShadowDifference[];
  readonly compatibility: 'legacy_policy' | 'legacy_actor' | 'legacy_channels' | 'shadow' | 'active';
}
/** Immutable geometry and channels are cache identities; bounded ability variants
 * avoid rebuilding a whole terrain plane on each prediction frame. */
const admissionCache = new WeakMap<MediumCollisionChannels, { readonly policy: WorldRulesContentDefinition; readonly variants: Map<string, Uint8Array> }>();
const differenceCache = new WeakMap<Uint8Array, WeakMap<Uint8Array, readonly TraversalShadowDifference[]>>();
const projectionCache = new WeakMap<CollisionMap, Map<string, {
  readonly channels: MediumCollisionChannels;
  readonly policy: WorldRulesContentDefinition;
  readonly geometry: CollisionMap;
  readonly result: RuntimeTraversalProjection;
}>>();
export function runtimeTraversalProjection(
  registry: ContentRegistry,
  legacy: CollisionMap,
  channels: MediumCollisionChannels | undefined,
  actor: RuntimeTraversalActor,
  tick: bigint,
  geometry: CollisionMap = legacy,
): RuntimeTraversalProjection {
  return projectTraversal(registry, runtimeTraversalPolicy(registry), legacy, channels, actor, tick, geometry);
}

function projectTraversal(
  registry: ContentRegistry,
  policy: WorldRulesContentDefinition | null,
  legacy: CollisionMap,
  channels: MediumCollisionChannels | undefined,
  actor: RuntimeTraversalActor,
  tick: bigint,
  geometry: CollisionMap,
): RuntimeTraversalProjection {
  if (policy === null) return { collision: legacy, candidate: null, differences: [], compatibility: 'legacy_policy' };
  if (channels === undefined) return { collision: legacy, candidate: null, differences: [], compatibility: 'legacy_channels' };
  const abilities = runtimeTraversalAbilities(registry, policy, actor, tick);
  if (abilities === null) return { collision: legacy, candidate: null, differences: [], compatibility: 'legacy_actor' };
  const key = JSON.stringify([...abilities].sort());
  const cache = projectionCache.get(legacy) ?? new Map();
  projectionCache.set(legacy, cache);
  const cached = cache.get(key);
  if (cached?.channels === channels && cached.policy === policy && cached.geometry === geometry) return cached.result;
  let admissions = admissionCache.get(channels);
  if (admissions?.policy !== policy) { admissions = { policy, variants: new Map() }; admissionCache.set(channels, admissions); }
  let blocked = admissions.variants.get(key);
  if (blocked === undefined) {
    blocked = mediumTraversalCollision(geometry, channels, abilities, policy.media).blocked;
    if (admissions.variants.size >= 8) admissions.variants.delete(admissions.variants.keys().next().value!);
    admissions.variants.set(key, blocked);
  }
  const candidate: CollisionMap = { ...geometry, blocked, traversalChannels: channels,
    ...(geometry === legacy ? {} : { obstacles: [...new Set([...(geometry.obstacles ?? []), ...(legacy.obstacles ?? [])])] }),
  };
  let differences = differenceCache.get(legacy.blocked);
  if (differences === undefined) { differences = new WeakMap(); differenceCache.set(legacy.blocked, differences); }
  const byCandidate = differences, candidateBlocked = blocked;
  // compareTraversalCollision's own size check, kept eager so a mismatch still throws here.
  if (legacy.width !== candidate.width || legacy.height !== candidate.height) throw new RangeError('traversal_collision_size_mismatch');
  const result: RuntimeTraversalProjection = {
    collision: policy.mode === 'active' ? candidate : legacy,
    candidate,
    // Evidence only (shadow diagnostics): the same comparison and cache as before,
    // made on first read instead of on every collision rebuild (static world S4f).
    get differences(): readonly TraversalShadowDifference[] {
      let compared = byCandidate.get(candidateBlocked);
      if (compared === undefined) { compared = compareTraversalCollision(legacy, candidate); byCandidate.set(candidateBlocked, compared); }
      return compared;
    },
    compatibility: policy.mode,
  };
  if (cache.size >= 8) cache.delete(cache.keys().next().value!);
  cache.set(key, { channels, policy, geometry, result });
  return result;
}

function needsProjection(policy: WorldRulesContentDefinition | null, channels: MediumCollisionChannels | undefined,
  legacy: CollisionMap, geometry: CollisionMap): boolean {
  if (policy === null || channels === undefined) return false;
  // Collision-only callers never read the shadow candidate. Avoid a full
  // terrain scan on cold maps. Keep mismatched dimensions on the validating
  // path, which also handles legacy actors without authored grants.
  return policy.mode !== 'shadow' || legacy.width !== channels.width || legacy.height !== channels.height
    || geometry.width !== channels.width || geometry.height !== channels.height;
}

/** Shared entrypoint for movement, AI, placement and projectiles. */
export function runtimeActorCollision(registry: ContentRegistry, legacy: CollisionMap, actor: RuntimeTraversalActor, tick: bigint, geometry: CollisionMap = legacy): CollisionMap {
  const policy = runtimeTraversalPolicy(registry);
  const channels = geometry.traversalChannels ?? legacy.traversalChannels;
  if (!needsProjection(policy, channels, legacy, geometry)) return legacy;
  return projectTraversal(registry, policy, legacy, channels, actor, tick, geometry).collision;
}

/** One space and tick. Resolve actor grants and combine solid footprints only
 * when the requested movement plane actually consumes them. */
export function movementPlanes(registry: ContentRegistry, ground: CollisionMap, water: CollisionMap, tick: bigint) {
  if (ground.width !== water.width || ground.height !== water.height) throw new RangeError('traversal_collision_size_mismatch');
  const policy = runtimeTraversalPolicy(registry);
  let geometry: CollisionMap | undefined;
  return (medium: 'ground' | 'water', actor: () => RuntimeTraversalActor): CollisionMap => {
    const legacy = medium === 'water' ? water : ground;
    // traversalSolidGeometry inherits the ground channels, even for boats.
    const channels = ground.traversalChannels ?? legacy.traversalChannels;
    if (!needsProjection(policy, channels, legacy, ground)) return legacy;
    geometry ??= traversalSolidGeometry(ground, water);
    return projectTraversal(registry, policy, legacy, channels, actor(), tick, geometry).collision;
  };
}

/** The same for many who walk on one ground in one tick, such as the enemies of a camp. Under the rules of today their ground is
 * the plain one, so the water is only asked for when a rule reads it, and then once for all of them. */
export function groundActors(registry: ContentRegistry, ground: CollisionMap, water: () => CollisionMap, tick: bigint): (actor: () => RuntimeTraversalActor) => CollisionMap {
  const policy = runtimeTraversalPolicy(registry), channels = ground.traversalChannels;
  let geometry: CollisionMap | undefined;
  return actor => {
    if (!needsProjection(policy, channels, ground, ground)) return ground;
    geometry ??= traversalSolidGeometry(ground, water());
    return projectTraversal(registry, policy, ground, channels, actor(), tick, geometry).collision;
  };
}

const solidGeometryCache = new WeakMap<CollisionMap, WeakMap<CollisionMap, CollisionMap>>();
/** Media never erase solid footprints previously projected on either legacy plane. */
export function traversalSolidGeometry(ground: CollisionMap, water: CollisionMap): CollisionMap {
  if (ground.width !== water.width || ground.height !== water.height) throw new RangeError('traversal_collision_size_mismatch');
  if (ground === water) return ground;
  let byWater = solidGeometryCache.get(ground);
  if (byWater === undefined) { byWater = new WeakMap(); solidGeometryCache.set(ground, byWater); }
  let result = byWater.get(water);
  if (result === undefined) { result = { ...ground, obstacles: [...new Set([...(ground.obstacles ?? []), ...(water.obstacles ?? [])])] }; byWater.set(water, result); }
  return result;
}
