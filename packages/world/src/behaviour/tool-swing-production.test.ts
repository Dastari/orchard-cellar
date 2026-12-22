import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { decodeDirection } from '../world-rules.js';
import { executeToolSwing } from './tool-swing.js';
import { playerCellDependencies } from '../player-cells.fixture.js';

const source = ts.createSourceFile('index.ts', readFileSync(new URL('../index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
function production(name: string, dependencies: Record<string, unknown>) {
  const node = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  if (!node) throw new Error(`Missing ${name}`);
  const code = ts.transpileModule(node.getText(source) + `\nreturn ${name};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return new Function(...Object.keys(dependencies), code)(...Object.values(dependencies));
}
const registry = sim.bootstrapContentRegistry();

function fixture(kind = 'axe') {
  let position = { x: 2048, y: 2048, facing: 'right', spaceId: 0, actionStartedTick: 1n };
  const slot = { itemKind: kind, durability: 1 };
  const npc = (id: bigint, dx: number, dy = 0) => ({ id, x: position.x + dx, y: position.y + dy, health: 10 });
  const npcs = [npc(1n, 180), npc(2n, 250, 180), npc(3n, -100), npc(4n, 400), npc(5n, 100, 250), npc(6n, 200, -40)];
  const empty = { by_chunk: { filter: () => [] } };
  const ctx = { sender: { toHexString: () => 'player' }, senderAuth: { jwt: null }, db: {
    membership: { identity: { find: () => null } },
    player_position: { identity: { find: () => position, update: (row: typeof position) => { position = row; } } },
    player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
    world_clock: { id: { find: () => ({ authorityTick: 20n }) } },
    player_container_cell: { id: { find: () => slot } },
    world_npc: { by_chunk: { filter: () => npcs } },
    world_resource: empty, world_chest: empty, world_combat_target: empty, world_placeable: empty,
  } };
  const hits: bigint[] = [];
  const spend = vi.fn();
  const wear = vi.fn((_ctx: unknown, _slot: unknown, count: number) => {
    expect(slot.durability).toBe(1);
    slot.durability = Math.max(0, slot.durability - count);
  });
  const dependencies = {
    ...sim, parseDirection: decodeDirection, executeToolSwing, SenderError: Error,
    selectedInventorySlot: production('selectedInventorySlot', { ...sim, ...playerCellDependencies }),
    TOOL_SWING_RESISTANCE: new Set(['target_not_ready']),
    requireAuthorizedSender: vi.fn(), requireUsableTool: vi.fn(), handsOccupiedFor: () => false,
    mountedNpcFor: () => null, contentRegistry: () => registry,
    collisionForSpace: () => ({ obstacles: [] }), liveIslandCollisionRuntime: () => null, combatElevationAt: () => 0,
    combatSegmentObstructed: (_a: unknown, point: { y: number }) => point.y < position.y,
    validateToolVigourSpend: vi.fn(), spendToolVigour: spend, wearInventoryTool: wear,
    nextActionStartedTick: (_old: bigint, tick: bigint) => tick, recordPlayerStatistic: vi.fn(),
    applySwordMeleeLifecycle: (_ctx: unknown, target: { id: bigint }, write: boolean, contact: unknown) => {
      expect(contact).toEqual({ prepaid: true });
      if (write) { expect(slot.durability).toBe(1); hits.push(target.id); }
    },
  };
  return { ctx, slot, hits, spend, wear, dependencies, position: () => position };
}

describe('production server swing discovery', () => {
  it('hits all forward contacts, excludes rear/outside/terrain-blocked contacts, and charges once before deferred wear', () => {
    const f = fixture();
    production('applyToolSwingLifecycle', f.dependencies)(f.ctx);
    expect(f.hits).toEqual([1n, 2n]);
    expect(f.spend).toHaveBeenCalledTimes(1);
    expect(f.wear).toHaveBeenCalledExactlyOnceWith(f.ctx, f.slot, 2);
    expect(f.slot.durability).toBe(0);
    expect(f.position()).toMatchObject({ facing: 'right', actionKind: 'swing_axe', actionStartedTick: 20n });
  });
  it('continues across mixed contacts when a resource resists, wearing once per landed contact', () => {
    const f = fixture();
    const resource = { id: 7n, tileX: 8, tileY: 8, spaceId: 0, depleted: false };
    const placeable = { id: 8n, kind: 'campfire', tileX: 8, tileY: 8 };
    const ctx = { ...f.ctx, db: { ...f.ctx.db,
      world_resource: { by_chunk: { filter: () => [resource] } },
      world_placeable: { by_chunk: { filter: () => [placeable] }, id: { find: () => placeable } },
    } };
    const placedHit = vi.fn();
    production('applyToolSwingLifecycle', { ...f.dependencies,
      TOOL_SWING_RESISTANCE: new Set(['wrong_tool']),
      runtimeResourceDefinition: () => ({}), liveMapRuntimeResourceSuppressed: () => false,
      runtimeResourceTargetVector: () => ({ x: 100, y: 0 }),
      playerInteractionOrigin: (point: unknown) => point,
      authoredHitsDamageable: () => ({}), genericChest: () => false,
      applyHarvestResourceLifecycle: () => { throw new Error('wrong_tool'); },
      applyHarvestPlaceableLifecycle: (_ctx: unknown, id: bigint, write: boolean) => { if (write) placedHit(id); },
    })(ctx);
    expect(f.hits).toEqual([1n, 2n]);
    expect(placedHit).toHaveBeenCalledExactlyOnceWith(8n);
    expect(f.spend).toHaveBeenCalledTimes(1);
    // Two NPCs and the campfire landed; the resisting vein adds no wear (BUG-042).
    expect(f.wear).toHaveBeenCalledExactlyOnceWith(ctx, f.slot, 3);
    expect(f.spend.mock.calls[0]?.[4]).toBe(false);
  });
  it('preflights and charges a swing that only meets a resisting vein at the whiff price (BUG-042)', () => {
    const f = fixture('pickaxe');
    const resource = { id: 7n, tileX: 8, tileY: 8, spaceId: 0, depleted: false };
    const ctx = { ...f.ctx, db: { ...f.ctx.db,
      world_npc: { by_chunk: { filter: () => [] } },
      world_resource: { by_chunk: { filter: () => [resource] } },
    } };
    const validate = vi.fn();
    production('applyToolSwingLifecycle', { ...f.dependencies, validateToolVigourSpend: validate,
      TOOL_SWING_RESISTANCE: new Set(['pickaxe_tier_too_low']),
      runtimeResourceDefinition: () => ({}), liveMapRuntimeResourceSuppressed: () => false,
      runtimeResourceTargetVector: () => ({ x: 0, y: 0 }), playerInteractionOrigin: (point: unknown) => point,
      applyHarvestResourceLifecycle: () => { throw new Error('pickaxe_tier_too_low'); },
    })(ctx);
    expect(validate).toHaveBeenCalledOnce();
    expect(validate.mock.calls[0]?.[4]).toBe(true);
    expect(f.spend).toHaveBeenCalledOnce();
    expect(f.spend.mock.calls[0]?.[4]).toBe(true);
    expect(f.wear).not.toHaveBeenCalled();
  });
  it('measures a resource contact in the frame its target vector is authored in', () => {
    // A wall or vein one tile north sits within a pick's one-tile arc. Measuring
    // the chest-height contact point from the feet added the body offset and
    // pushed every upward swing out of range.
    const f = fixture('pickaxe');
    f.position().facing = 'up';
    const resource = { id: 7n, tileX: 8, tileY: 7, spaceId: 0, depleted: false };
    const ctx = { ...f.ctx, db: { ...f.ctx.db,
      world_npc: { by_chunk: { filter: () => [] } },
      world_resource: { by_chunk: { filter: () => [resource] } },
    } };
    const mined: bigint[] = [];
    production('applyToolSwingLifecycle', { ...f.dependencies,
      runtimeResourceDefinition: () => ({}), liveMapRuntimeResourceSuppressed: () => false,
      // One tile straight up, as measured from the interaction origin.
      runtimeResourceTargetVector: () => ({ x: 0, y: -sim.TILE_SIZE_FIXED }),
      combatSegmentObstructed: () => false,
      applyHarvestResourceLifecycle: (_ctx: unknown, id: bigint, write: boolean) => { if (write) mined.push(id); },
    })(ctx);
    expect(mined).toEqual([7n]);
    expect(f.wear).toHaveBeenCalledExactlyOnceWith(ctx, f.slot, 1);
  });
  it('uses the smaller pick arc and keeps preflight free of mutations', () => {
    const f = fixture('pickaxe');
    const apply = production('applyToolSwingLifecycle', f.dependencies);
    apply(f.ctx, false);
    expect(f.hits).toEqual([]);
    expect(f.spend).not.toHaveBeenCalled();
    expect(f.wear).not.toHaveBeenCalled();
    apply(f.ctx);
    expect(f.hits).toEqual([1n]);
    expect(f.wear).toHaveBeenCalledExactlyOnceWith(f.ctx, f.slot, 1);
  });
  it.each(['axe', 'pickaxe', 'hoe', 'sword'])('allows %s damage without a melee-weapon tag in a validated swing', kind => {
    const f = fixture(kind);
    const sheep = { id: 1n, kind: 'sheep', spaceId: 0, health: 10, x: 2048, y: 2048 };
    const ctx = { ...f.ctx, db: { ...f.ctx.db,
      world_npc: { id: { find: () => sheep } },
      world_wildlife_profile: { npcId: { find: () => ({ species: 'sheep' }) } },
      rogue_enemy_profile: { npcId: { find: () => null } },
      world_seed: { id: { find: () => ({ seed: 1 }) } },
    } };
    const damage = vi.fn();
    const apply = production('applySwordMeleeLifecycle', { ...f.dependencies,
      decodeDirection,
      outdoorEnemyDamageAllowed: () => false,
      advancePlayerStats: () => ({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }),
      activePlayerModifiers: () => [], activeCharacterCombatBalance: () => ({}),
      resolveStatsWithProfile: () => ({ attributes: { str: 10 } }),
      resolveCombatDamageWithProfile: (_profile: unknown, attack: { weaponBaseCenti: number }) => ({ damageCenti: attack.weaponBaseCenti, critical: false }),
      damageHuntableWildlife: damage,
    });
    apply(ctx, { kind: 'npc', id: 1n }, true, { prepaid: true });
    expect(damage).toHaveBeenCalledTimes(1);
    expect(damage.mock.calls[0]?.[3]).toBeGreaterThan(0);
    expect(f.spend).not.toHaveBeenCalled();
    expect(f.wear).not.toHaveBeenCalled();
  });
});

describe('sword skills in the production swing', () => {
  const swordSwing = (ranks: Record<string, number>, lastSwingTick: bigint, hurts = true) => {
    const f = fixture('sword');
    const ctx = { ...f.ctx, db: { ...f.ctx.db, world_clock: { id: { find: () => ({ authorityTick: 100n }) } },
      player_stats: { identity: { find: () => ({ lastSwingTick }) } } } };
    const contacts: unknown[] = [], effects = vi.fn();
    production('applyToolSwingLifecycle', { ...f.dependencies, playerSkillRanks: () => ranks, applyOrRefreshPlayerEffect: effects,
      applySwordMeleeLifecycle: (_ctx: unknown, _target: unknown, write: boolean, contact: unknown) => {
        if (write) contacts.push(contact);
        return write && hurts;
      } })(ctx);
    return { contacts, effects };
  };
  it('marks a rested sword swing as a Power Swing only when the skill is learned', () => {
    expect(swordSwing({}, 0n).contacts[0]).toEqual({ prepaid: true });
    expect(swordSwing({ power_swing: 1 }, 70n).contacts[0]).toEqual({ prepaid: true, power: true });
    expect(swordSwing({ power_swing: 1 }, 71n).contacts[0]).toEqual({ prepaid: true });
  });
  it('adds one Blade Rhythm stack for each swing that hurts a creature', () => {
    expect(swordSwing({}, 90n).effects).not.toHaveBeenCalled();
    expect(swordSwing({ blade_dancer: 1 }, 90n, false).effects).not.toHaveBeenCalled();
    const learned = swordSwing({ blade_dancer: 1 }, 90n);
    expect(learned.contacts.length).toBeGreaterThan(1);
    expect(learned.effects).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.anything(), 'blade_rhythm', 100n);
  });
  it('spends a readied attack without letting it land, but never a boss attack or one already moving', () => {
    const interrupt = (startedTick: bigint, engine: string | null) => {
      const attack = { npcId: 1n, ...sim.commitEnemyAttack('charge', 1n, startedTick, { x: 0, y: 0 }, { x: 100, y: 0 }, 500) };
      const update = vi.fn();
      production('interruptEnemyAttack', { ...sim, contentRegistry: () => registry, attackCommitmentFromRow: (row: unknown) => row,
        runtimeHearthEnemyDefinition: () => ({ behavior: { engine } }) })({ db: {
        enemy_attack: { npcId: { find: () => attack, update } },
        outdoor_enemy_profile: { npcId: { find: () => engine === null ? null : { enemyKind: 'x' } } },
      } }, 1n, 105n);
      return update.mock.calls[0]?.[0] as sim.EnemyAttackCommitment | undefined;
    };
    expect(sim.enemyAttackPhaseAt(interrupt(100n, null)!, 106n)).toBe('recovery');
    expect(interrupt(100n, 'melee')).toBeDefined();
    expect(interrupt(100n, 'warden')).toBeUndefined();
    expect(interrupt(90n, null)).toBeUndefined();
  });
});

it('hits the right half of a two-tile workbench once per swing', () => {
  const f = fixture();
  Object.assign(f.position(), { x: 10.5 * sim.TILE_SIZE_FIXED, y: 8.5 * sim.TILE_SIZE_FIXED, facing: 'left' });
  const placeable = { id: 8n, kind: 'workbench', tileX: 8, tileY: 8 };
  const ctx = { ...f.ctx, db: { ...f.ctx.db,
    world_npc: { by_chunk: { filter: () => [] } },
    world_placeable: { by_chunk: { filter: () => [placeable] }, id: { find: () => placeable } },
  } };
  const hit = vi.fn();
  production('applyToolSwingLifecycle', { ...f.dependencies,
    authoredHitsDamageable: () => sim.runtimeObjectDamageable(registry, placeable), genericChest: () => false,
    applyHarvestPlaceableLifecycle: (_ctx: unknown, id: bigint, write: boolean) => { if (write) hit(id); },
  })(ctx);
  expect(hit).toHaveBeenCalledExactlyOnceWith(8n);
});
