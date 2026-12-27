import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { sailingShip } from '@orchard/sim/sailing';
import { decodeDirection } from '../world-rules.js';
import { reachesHull } from '../decks.js';
import { executeToolSwing } from './tool-swing.js';
import { playerCellDependencies } from '../player-cells.fixture.js';
import { chance } from '../chance.js';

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
    ...sim, drillStrike: () => undefined, parseDirection: decodeDirection, executeToolSwing, SenderError: Error,
    selectedInventorySlot: production('selectedInventorySlot', { ...sim, ...playerCellDependencies }),
    TOOL_SWING_RESISTANCE: new Set(['target_not_ready']),
    quietServices: {}, coatedBlow: () => null,
    requireAuthorizedSender: vi.fn(), requireUsableTool: vi.fn(), handsOccupiedFor: () => false,
    mountedNpcFor: () => null, greatFoeBody: () => undefined, contentRegistry: () => registry,
    collisionForSpace: () => ({ obstacles: [] }), liveIslandCollisionRuntime: () => null, publishedRuntime: () => null, combatElevationAt: () => 0,
    combatSegmentObstructed: (_a: unknown, point: { y: number }) => point.y < position.y,
    validateToolVigourSpend: vi.fn(), spendToolVigour: spend, wearInventoryTool: wear,
    nextActionStartedTick: (_old: bigint, tick: bigint) => tick, recordPlayerStatistic: vi.fn(),
    applySwordMeleeLifecycle: (_ctx: unknown, target: { id: bigint }, write: boolean, contact: unknown) => {
      expect(contact).toEqual({ prepaid: true });
      if (write) { expect(slot.durability).toBe(1); hits.push(target.id); }
    },
  };
  Object.assign(dependencies, { nearestTargets: production('nearestTargets', dependencies), ENEMY_BODY_FIXED: 56, afterBlow: vi.fn() });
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
  it('spends a coating only on a contact that deals damage, never during preflight', () => {
    const f = fixture(), spent = vi.fn();
    const coatedBlow = vi.fn((_ctx: unknown, _services: unknown, _registry: unknown, _position: unknown, weapon: string, id: bigint) =>
      () => spent(weapon, id));
    const swing = production('applyToolSwingLifecycle', {
      ...f.dependencies, coatedBlow,
      applySwordMeleeLifecycle: (_ctx: unknown, target: { id: bigint }, write: boolean) => write && target.id === 2n,
    });
    swing(f.ctx, false);
    expect(coatedBlow).not.toHaveBeenCalled();
    swing(f.ctx);
    expect(coatedBlow).toHaveBeenCalledTimes(2);
    expect(spent).toHaveBeenCalledExactlyOnceWith('axe', 2n);
  });
  it('touches a great foe at the edge of its feet, once, though its middle is out of reach', () => {
    const f = fixture();
    production('applyToolSwingLifecycle', { ...f.dependencies, greatFoeBody: (_ctx: unknown, npc: { id: bigint }) => npc.id === 4n ? { wideTiles: 2, highTiles: 6 } : undefined })(f.ctx);
    expect(new Set(f.hits)).toEqual(new Set([1n, 2n, 4n])); expect(f.hits).toHaveLength(3);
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
  it('strikes the shape of a blow of the weapon kind, the nearest first, and pays for a flurry once', () => {
    const f = fixture('hunting_spear'), blows = sim.weaponBlows(registry, 'hunting_spear')!, contacts: unknown[] = [], after = vi.fn();
    const dependencies = { ...f.dependencies, combatSegmentObstructed: () => false, afterBlow: after, playerSkillRanks: () => ({}),
      applySwordMeleeLifecycle: (_ctx: unknown, target: { id: bigint }, write: boolean, contact: unknown) => { if (write) { f.hits.push(target.id); contacts.push(contact); } } };
    // The fixture finds its enemies by id too, for the distance.
    const npcs = f.ctx.db.world_npc.by_chunk.filter() as { id: bigint; x: number; y: number }[];
    const ctx = { ...f.ctx, db: { ...f.ctx.db, world_npc: { by_chunk: { filter: () => npcs }, id: { find: (id: bigint) => npcs.find(npc => npc.id === id) ?? null } }, world_combat_target: { by_chunk: { filter: () => [] }, id: { find: () => null } } } };
    const swing = production('applyToolSwingLifecycle', dependencies), from = { x: 2048, y: 2048 };
    // A straight lane: 1 and 6 stand in it, 4 behind them, 2 and 5 beside it, 3 at the back.
    swing(ctx, true, { blow: { ...blows.light, targets: undefined }, move: 'light', percent: blows.light.damage, paid: false, from });
    expect(f.hits).toEqual([1n, 4n, 6n]); expect(contacts[0]).toEqual({ prepaid: true, percent: blows.light.damage }); expect(after).toHaveBeenCalledTimes(3);
    expect(f.position()).toMatchObject({ actionKind: 'blow_light' }); expect(f.spend).toHaveBeenCalledTimes(1);
    f.hits.length = 0; f.slot.durability = 1; swing(ctx, true, { blow: { ...blows.light, targets: 1 }, move: 'light', percent: 100, paid: true, from });
    expect(f.hits).toEqual([1n]); expect(f.spend).toHaveBeenCalledTimes(1);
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
      chance_key: { id: { find: () => null } }, world_seed: { id: { find: () => ({ seed: 1 }) } },
    } };
    const damage = vi.fn();
    const apply = production('applySwordMeleeLifecycle', { ...f.dependencies, chance,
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
        isWarden: () => engine !== null && sim.rankOf({ strong: false, behavior: { engine } } as never) === 'boss' })({ db: {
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

describe('axe breaks an empty rowing boat', () => {
  const identity = (hex: string) => ({
    toHexString: () => hex,
    isEqual: (other: { toHexString(): string }) => other.toHexString() === hex,
  });

  function boatHarness(options: {
    readonly tool?: string;
    readonly boatKind?: string;
    readonly holdOwner?: string | null;
    readonly rider?: string;
    readonly shipTender?: boolean;
    readonly spaceId?: number;
    readonly homesteadOwner?: string;
    readonly bagFull?: boolean;
    readonly includeTree?: boolean;
    /** A bridge at this height over shore and water, and whether one stands on it or below. */
    readonly bridge?: { readonly height: number; readonly on: boolean };
  } = {}) {
    const actor = identity('alice');
    const spaceId = options.spaceId ?? 0;
    // Tile (8, 8) is dry shore, tile (9, 8) is open water.
    const decks = options.bridge === undefined ? undefined : sim.deckLayer([{ id: 'bridge', tileX: 8, tileY: 7, height: options.bridge.height, rows: ['..', '..', '..'], ends: [{ tileX: 8, tileY: 8, side: 'w', way: 'stairs' }] }]);
    const ground = { width: 16, height: 16, blocked: new Uint8Array(256), ...(decks === undefined ? {} : { decks }) };
    const water = { width: 16, height: 16, blocked: new Uint8Array(256).fill(1) };
    ground.blocked[8 * 16 + 9] = 1; if (decks !== undefined) ground.blocked[7 * 16 + 9] = 1;
    water.blocked[8 * 16 + 9] = 0;
    let position = {
      x: 8 * sim.TILE_SIZE_FIXED + 180,
      y: 8 * sim.TILE_SIZE_FIXED + 128,
      facing: 'right',
      spaceId,
      deck: options.bridge?.on === true,
      actionStartedTick: 1n,
    };
    const slot = { itemKind: options.tool ?? 'axe', durability: 10 };
    let boat: {
      id: bigint; kind: string; x: number; y: number; facing: string;
      spaceId: number; health: number; rider: ReturnType<typeof identity> | undefined;
      lastHitCritical: boolean; authorityTick: bigint;
    } | null = {
      id: 100n,
      kind: options.boatKind ?? 'boat',
      x: 9 * sim.TILE_SIZE_FIXED + 128,
      y: 8 * sim.TILE_SIZE_FIXED + 128,
      facing: 'right',
      spaceId,
      health: sim.BOAT_MAX_HEALTH,
      rider: options.rider === undefined ? undefined : identity(options.rider),
      lastHitCritical: false,
      authorityTick: 1n,
    };
    const hold = options.holdOwner === undefined || options.holdOwner === null
      ? null
      : { id: 1n, boatId: 100n, owner: identity(options.holdOwner) };
    const shipTender = options.shipTender === true ? { boatId: 100n, shipId: 101n, crew: actor } : null;
    const given: string[] = [];
    const overflow: Array<{ itemKind: string; quantity: number }> = [];
    const recovered: bigint[] = [];
    const treeHits: bigint[] = [];
    const spend = vi.fn();
    const wear = vi.fn();
    const deletedHelms: bigint[] = [];
    const forgottenOutings: bigint[] = [];
    const tree = options.includeTree ? { id: 77n, kind: 'pine_tree', tileX: 8, tileY: 8, spaceId, depleted: false } : null;
    const empty = { by_chunk: { filter: () => [] } };
    const ctx = {
      sender: actor,
      senderAuth: { jwt: null },
      db: {
        membership: { identity: { find: () => null } },
        player_position: { identity: { find: () => position, update: (row: typeof position) => { position = row; } } },
        player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
        world_clock: { id: { find: () => ({ authorityTick: 30n }) } },
        player_container_cell: { id: { find: () => slot } },
        world_npc: {
          by_chunk: { filter: () => (boat === null ? [] : [boat]) },
          id: {
            find: (id: bigint) => (boat !== null && boat.id === id ? boat : null),
            delete: (id: bigint) => { if (boat?.id === id) boat = null; },
          },
        },
        ship_hold: { boatId: { find: (id: bigint) => (hold !== null && hold.boatId === id ? hold : null) } },
        ship_boat: { boatId: { find: (id: bigint) => (shipTender !== null && shipTender.boatId === id ? shipTender : null) } },
        ship_helm: { boatId: { delete: (id: bigint) => { deletedHelms.push(id); } } },
        world_resource: { by_chunk: { filter: () => (tree === null ? [] : [tree]) } },
        world_chest: empty,
        world_combat_target: empty,
        world_placeable: empty,
      },
    };
    const homestead = options.homesteadOwner === undefined ? null : { spaceId, owner: identity(options.homesteadOwner) };
    const shared = { ENEMY_BODY_FIXED: 56,
      ...sim, drillStrike: () => undefined, reachesHull,
      sailingShip,
      accountOf: (who: ReturnType<typeof identity>) => who,
      parseDirection: decodeDirection,
      executeToolSwing,
      SenderError: Error,
      selectedInventorySlot: production('selectedInventorySlot', { ...sim, ...playerCellDependencies }),
      TOOL_SWING_RESISTANCE: new Set(['wrong_tool', 'target_not_ready', 'homestead_owner_required', 'space_build_disabled']),
      requireAuthorizedSender: vi.fn(),
      requireUsableTool: vi.fn(),
      handsOccupiedFor: () => false,
      mountedNpcFor: () => null, greatFoeBody: () => undefined,
      contentRegistry: () => registry,
      collisionForSpace: () => ground,
      waterCollisionForSpace: () => water,
      liveIslandCollisionRuntime: () => null, publishedRuntime: () => null,
      combatElevationAt: () => 0,
      validateToolVigourSpend: vi.fn(),
      spendToolVigour: spend,
      wearInventoryTool: wear,
      nextActionStartedTick: (_old: bigint, tick: bigint) => tick,
      recordPlayerStatistic: vi.fn(),
      updateWorldNpc: (_ctx: unknown, row: NonNullable<typeof boat>) => { boat = row; },
      recoverManifest: (_db: unknown, id: bigint) => { recovered.push(id); },
      forgetOuting: (_db: unknown, id: bigint) => { forgottenOutings.push(id); },
      insertPlayerCarriedItem: (_ctx: unknown, itemKind: string) => {
        if (options.bagFull) return false;
        given.push(itemKind);
        return true;
      },
      stashOverflow: (_ctx: unknown, _who: unknown, stack: { itemKind: string; quantity: number }) => { overflow.push(stack); },
      homesteadForSpace: () => homestead,
      activeSpaceDefinition: () => (homestead === null ? null : { generator: 'homestead' }),
      homesteadRoleFor: (_ctx: unknown, home: { owner: ReturnType<typeof identity> }, who: ReturnType<typeof identity>) => (
        home.owner.isEqual(who) ? 'owner' : null
      ),
      effectiveSpaceAdminBoolean: () => undefined,
      requireWorldModificationAuthorized: () => {
        if (homestead !== null && !homestead.owner.isEqual(actor)) throw new Error('homestead_owner_required');
      },
      applySwordMeleeLifecycle: () => { throw new Error('target_not_ready'); },
      runtimeResourceDefinition: () => ({}),
      liveMapRuntimeResourceSuppressed: () => false,
      runtimeResourceTargetVector: () => ({ x: 40, y: 0 }),
      playerInteractionOrigin: (point: unknown) => point,
      applyHarvestResourceLifecycle: (_ctx: unknown, id: bigint, write: boolean) => { if (write) treeHits.push(id); },
    };
    const applyChopBoatLifecycle = production('applyChopBoatLifecycle', shared);
    const swing = production('applyToolSwingLifecycle', { ...shared, applyChopBoatLifecycle });
    return { ctx, swing, boat: () => boat, given, overflow, recovered, deletedHelms, forgottenOutings, spend, wear, treeHits };
  }

  it.each([['own boat', 'alice'], ['unowned boat', null]] as const)('breaks an empty %s across open water in 3 axe blows and returns the boat item', (_label, holdOwner) => {
    const h = boatHarness({ holdOwner });
    h.swing(h.ctx);
    expect(h.boat()?.health).toBe(2);
    expect(h.given).toEqual([]);
    h.swing(h.ctx);
    expect(h.boat()?.health).toBe(1);
    expect(h.given).toEqual([]);
    h.swing(h.ctx);
    expect(h.boat()).toBeNull();
    expect(h.given).toEqual(['boat']);
    expect(h.recovered).toEqual([100n]);
    expect(h.deletedHelms).toEqual([100n]);
    expect(h.forgottenOutings).toEqual([100n]);
    expect(h.wear).toHaveBeenCalledTimes(3);
  });

  it.each([[2, true], [0, true], [2, false]] as const)('does not reach a boat below a bridge (height %i) from its floor, but from the shore below it (on it: %s)', (height, on) => {
    const h = boatHarness({ holdOwner: 'alice', bridge: { height, on } });
    try { h.swing(h.ctx); } catch { /* Nothing was in reach. */ }
    expect(h.boat()?.health).toBe(on ? sim.BOAT_MAX_HEALTH : 2);
  });

  it('stashes the boat item in overflow when the player bag is full', () => {
    const h = boatHarness({ holdOwner: 'alice', bagFull: true });
    h.swing(h.ctx);
    h.swing(h.ctx);
    h.swing(h.ctx);
    expect(h.boat()).toBeNull();
    expect(h.given).toEqual([]);
    expect(h.overflow).toEqual([{ itemKind: 'boat', quantity: 1 }]);
  });

  it('refuses an occupied boat with boat_occupied and leaves it untouched', () => {
    const h = boatHarness({ holdOwner: 'alice', rider: 'bob' });
    expect(() => h.swing(h.ctx)).toThrow('boat_occupied');
    expect(h.boat()?.health).toBe(sim.BOAT_MAX_HEALTH);
    expect(h.spend).not.toHaveBeenCalled();
    expect(h.wear).not.toHaveBeenCalled();
  });

  it('refuses somebody else\'s boat where building is not allowed, but lets a farm owner clear it', () => {
    const topside = boatHarness({ holdOwner: 'bob', spaceId: 0 });
    expect(() => topside.swing(topside.ctx)).toThrow('boat_of_somebody_else');
    expect(topside.boat()?.health).toBe(sim.BOAT_MAX_HEALTH);
    expect(topside.spend).not.toHaveBeenCalled();

    const ownFarm = boatHarness({ holdOwner: 'bob', spaceId: 20, homesteadOwner: 'alice' });
    ownFarm.swing(ownFarm.ctx);
    ownFarm.swing(ownFarm.ctx);
    ownFarm.swing(ownFarm.ctx);
    expect(ownFarm.boat()).toBeNull();
    expect(ownFarm.given).toEqual(['boat']);
  });

  it('refuses a ship tender and ignores sloops and non-axe swings', () => {
    const tender = boatHarness({ holdOwner: 'alice', shipTender: true });
    expect(() => tender.swing(tender.ctx)).toThrow('boat_belongs_to_ship');
    expect(tender.boat()?.health).toBe(sim.BOAT_MAX_HEALTH);

    const sloop = boatHarness({ boatKind: 'orchard_sloop', holdOwner: 'alice' });
    sloop.swing(sloop.ctx);
    expect(sloop.boat()?.health).toBe(sim.BOAT_MAX_HEALTH);

    const pick = boatHarness({ tool: 'pickaxe', holdOwner: 'alice' });
    pick.swing(pick.ctx);
    expect(pick.boat()?.health).toBe(sim.BOAT_MAX_HEALTH);
  });

  it('still chops a nearby tree when somebody else\'s boat shares the swing arc', () => {
    const h = boatHarness({ holdOwner: 'bob', includeTree: true });
    h.swing(h.ctx);
    expect(h.treeHits).toEqual([77n]);
    expect(h.boat()?.health).toBe(sim.BOAT_MAX_HEALTH);
  });
});
