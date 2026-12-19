import { describe, expect, it } from 'vitest';
import { RULE_MEDIA } from '../rule-catalogue.js';
import { compareTraversalCollision } from '../traversal.js';
import { bootstrapContentRows } from './bootstrap-registry.js';
import { parseContentDefinition } from './definitions.js';
import { buildContentRegistry } from './registry.js';
import { movementPlanes, runtimeActorCollision, runtimeTraversalAbilities, runtimeTraversalPolicy, runtimeTraversalProjection, traversalSolidGeometry } from './runtime-traversal.js';
import { contentDefinitionRowsHash } from './payload-hash.js';
import { definitionSlug } from './definition-id.js';
import { parseWorldRulesDefinition } from './world-rules-definition.js';
import { cellFlags } from '../cell-flags.js';

const rawPolicy = (mode = 'shadow') => ({
  id: 'world_rules:test_policy', kind: 'world_rules', schemaVersion: 1, profile: 'traversal', mode,
  playerAbilities: ['walk'], placementAbilities: ['walk'], boatPlacementAbilities: ['boat'], projectileAbilities: ['projectile'],
  media: Object.fromEntries(RULE_MEDIA.map(medium => [medium, {
    requiresAny: medium === 'land' ? [['walk'], ['projectile']] : medium === 'void' ? [] : [['boat'], ['projectile']], hazards: [],
  }])),
});
const policyRow = (mode = 'shadow') => ({ id: 'world_rules:test_policy', kind: 'world_rules', json: rawPolicy(mode) });
const legacy = { width: 2, height: 1, blocked: cellFlags([true, false]) };
const channels = { width: 2, height: 1, medium: [0, 1], solidBlocked: [0, 0] };

describe('runtime authored traversal', () => {
  it('leaves legacy and shadow actors, effects and obstacle lists unread for both planes', () => {
    const ground = { ...legacy, traversalChannels: channels, get obstacles(): never { throw Error('obstacles'); } };
    const water = { ...legacy, blocked: cellFlags([false, true]) };
    const unread = (): never => { throw Error('actor'); };
    for (const rows of [[], [policyRow()]]) {
      const movement = movementPlanes(buildContentRegistry(rows).registry, ground, water, 0n);
      expect(movement('ground', unread)).toBe(ground);
      expect(movement('water', unread)).toBe(water);
    }
    const active = movementPlanes(buildContentRegistry([policyRow('active')]).registry, legacy, water, 0n);
    expect(active('water', unread)).toBe(water);
  });

  it('preserves active collision, actor changes, obstacle unions and size errors', () => {
    const registry = buildContentRegistry([policyRow('active')]).registry;
    const wall = { left: 1, top: 2, right: 3, bottom: 4 };
    const ground = { ...legacy, traversalChannels: channels, obstacles: [wall] };
    const water = { ...legacy, obstacles: [{ ...wall, right: 5 }] };
    const movement = movementPlanes(registry, ground, water, 1n);
    const active = movement('water', () => ({ kind: 'player' }));
    expect(active.blocked).toEqual(cellFlags([false, true]));
    expect(active.obstacles).toEqual([wall, ...water.obstacles]);
    const geometry = traversalSolidGeometry(ground, water);
    for (const medium of ['ground', 'water'] as const) {
      for (const actor of [{ kind: 'player' }, { kind: 'definition', definitionId: 'npc:missing' }] as const) {
        const expected = runtimeActorCollision(registry, medium === 'ground' ? ground : water, actor, 1n, geometry);
        expect(movement(medium, () => actor)).toBe(expected);
      }
    }
    const shadow = buildContentRegistry([policyRow()]).registry;
    expect(() => movementPlanes(shadow, ground, { ...water, width: 4 }, 1n)).toThrow('traversal_collision_size_mismatch');
    const malformed = movementPlanes(shadow, { ...ground, traversalChannels: { ...channels, width: 3 } }, water, 1n);
    expect(() => malformed('water', () => ({ kind: 'player' }))).toThrow();
  });

  it('parses policy, rejects invalid inputs and rebuilds a valid registry', () => {
    const row = rawPolicy();
    expect(parseContentDefinition('world_rules', row)).toEqual(row);
    expect(definitionSlug(row.id)).toBe('test_policy');
    expect(contentDefinitionRowsHash([policyRow()])).toMatch(/^[a-f0-9]{8}$/u);
    expect(parseWorldRulesDefinition(JSON.stringify(row))).toEqual(row);
    expect(buildContentRegistry([...bootstrapContentRows().filter(row => row.kind !== 'world_rules'), policyRow()]).report.valid).toBe(true);
    for (const invalid of [null, '{', { ...row, id: 'bad' }, { ...row, kind: 'effect' },
      { ...row, schemaVersion: 2 }, { ...row, mode: 'maybe' }, { ...row, profile: 'weather' },
      { ...row, retired: 3 }, { ...row, replacement: 'npc:one' }, { ...row, extra: 1 }]) {
      expect(() => parseWorldRulesDefinition(invalid)).toThrow();
    }
    expect(parseWorldRulesDefinition({ ...row, retired: true, replacement: 'world_rules:next' }))
      .toMatchObject({ retired: true, replacement: 'world_rules:next' });
  });

  it('rejects multiple semantic policy owners at publication and runtime', () => {
    const duplicate = { ...rawPolicy(), id: 'world_rules:second' };
    const built = buildContentRegistry([policyRow(), { id: duplicate.id, kind: duplicate.kind, json: duplicate }]);
    expect(built.report.errors).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'invalid_world_definition', path: 'profile' })]));
    expect(() => runtimeTraversalPolicy(built.registry)).toThrow('ambiguous_traversal_policy');
  });

  it('keeps absent policy and missing actor grants in explicit compatibility mode', () => {
    const empty = buildContentRegistry([]).registry;
    expect(runtimeTraversalProjection(empty, legacy, channels, { kind: 'player' }, 0n))
      .toMatchObject({ collision: legacy, candidate: null, compatibility: 'legacy_policy' });
    const registry = buildContentRegistry([policyRow()]).registry;
    expect(runtimeTraversalProjection(registry, legacy, channels, { kind: 'definition', definitionId: 'npc:missing' }, 0n))
      .toMatchObject({ collision: legacy, candidate: null, compatibility: 'legacy_actor' });
    expect(runtimeTraversalAbilities(registry, runtimeTraversalPolicy(registry)!, {
      kind: 'player', mount: { kind: 'boat', definitionId: 'npc:missing' },
    }, 0n)).toBeNull();
  });

  it('returns legacy movement in shadow, exposes differences and reuses immutable projections', () => {
    const registry = buildContentRegistry([policyRow()]).registry;
    const result = runtimeTraversalProjection(registry, legacy, channels, { kind: 'player' }, 0n);
    expect(result.collision).toBe(legacy);
    expect(result.candidate?.blocked).toEqual(cellFlags([false, true]));
    expect(result.differences).toHaveLength(2);
    expect(runtimeTraversalProjection(registry, legacy, channels, { kind: 'player' }, 1n)).toBe(result);
    const active = buildContentRegistry([policyRow('active')]).registry;
    const switched = runtimeTraversalProjection(active, legacy, channels, { kind: 'player' }, 1n);
    expect(switched.compatibility).toBe('active');
    expect(switched.collision).toBe(switched.candidate);
    expect(runtimeTraversalProjection(active, legacy, channels, { kind: 'projectile' }, 0n).collision.blocked)
      .toEqual(cellFlags([false, false]));
  });

  it('skips terrain reads for shadow movement and keeps diagnostics, size checks and active masks', () => {
    let reads = 0;
    const observed = { ...channels, get medium() { reads++; return channels.medium; } };
    const map = { ...legacy, traversalChannels: observed };
    const registry = buildContentRegistry([policyRow()]).registry;
    const actor = { kind: 'player' } as const;
    expect(runtimeActorCollision(registry, map, actor, 0n)).toBe(map);
    expect(reads).toBe(0);
    expect(runtimeTraversalProjection(registry, map, observed, actor, 0n).differences).toHaveLength(2);
    expect(reads).toBeGreaterThan(0);
    expect(() => runtimeActorCollision(registry, { ...map, width: 3 }, actor, 0n, map))
      .toThrow('traversal_collision_size_mismatch');
    const active = buildContentRegistry([policyRow('active')]).registry;
    expect(runtimeActorCollision(active, map, actor, 0n).blocked).toEqual(cellFlags([false, true]));
  });

  it('compares shadow differences on first read, with the same result and cache (static world S4f)', () => {
    const registry = buildContentRegistry([policyRow()]).registry;
    const map = { width: 2, height: 1, blocked: cellFlags([true, false]) };
    const result = runtimeTraversalProjection(registry, map, channels, { kind: 'player' }, 0n);
    const expected = compareTraversalCollision(map, result.candidate!);
    expect(result.differences).toEqual(expected);
    // Memoised: the same array on every read and for another projection over the same planes.
    expect(result.differences).toBe(result.differences);
    const again = runtimeTraversalProjection(registry, { ...map }, channels, { kind: 'player' }, 0n);
    expect(again).not.toBe(result);
    expect(again.differences).toBe(result.differences);
    // Enumerable, so structural comparisons still see it.
    expect(Object.keys(result)).toEqual(['collision', 'candidate', 'differences', 'compatibility']);
    // A size mismatch between legacy and geometry still throws at projection time.
    expect(() => runtimeTraversalProjection(registry, map, { width: 3, height: 1, medium: [0, 1, 0], solidBlocked: [0, 0, 0] },
      { kind: 'player' }, 0n, { width: 3, height: 1, blocked: cellFlags([true, false, true]) })).toThrow('traversal_collision_size_mismatch');
  });

  it('combines explicitly authored mount and effect grants using bigint expiry', () => {
    const rows = bootstrapContentRows().filter(row => row.kind !== 'world_rules');
    const npcRows = rows.filter(row => row.kind === 'npc').map(row => ({ row, raw: typeof row.json === 'string' ? JSON.parse(row.json) as Record<string, unknown> : row.json as Record<string, unknown> }));
    const boat = npcRows.find(({ raw }) => (raw.mount as { adapter?: string } | undefined)?.adapter === 'boat')!;
    const effect = rows.find(row => row.kind === 'effect')!;
    const effectRaw = typeof effect.json === 'string' ? JSON.parse(effect.json) as object : effect.json as object;
    const edited = rows.map(row => row.id === boat.row.id ? { ...row, json: { ...boat.raw, traversalAbilities: [], mount: {
      ...boat.raw.mount as object, traversalAbilities: ['boat'], replacesAbilities: ['walk'],
    } } } : row.id === effect.id ? { ...row, json: { ...effectRaw, traversalAbilities: ['toxin_immune'] } } : row);
    const registry = buildContentRegistry([...edited, policyRow()]).registry;
    const policy = runtimeTraversalPolicy(registry)!;
    const tick = BigInt(Number.MAX_SAFE_INTEGER) + 10n;
    const actor = { kind: 'player' as const, mount: { kind: 'boat', definitionId: boat.row.id }, effects: [
      { effectKind: effect.id.slice('effect:'.length), expiresTick: tick + 1n },
    ] };
    expect([...runtimeTraversalAbilities(registry, policy, actor, tick)!]).toEqual(['boat', 'toxin_immune']);
    expect([...runtimeTraversalAbilities(registry, policy, actor, tick + 1n)!]).toEqual(['boat']);
    expect([...runtimeTraversalAbilities(registry, policy, { kind: 'definition', definitionId: boat.row.id }, tick)!]).toEqual([]);
  });
});
