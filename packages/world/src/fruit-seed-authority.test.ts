import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { missingPosts } from '@orchard/sim/vines';
import * as sim from '@orchard/sim';
import { chance, chanceNumber } from './chance.js';
import { createBehaviourEffectWriter, rejectingBehaviourEffectAdapters, applyBehaviourEffects, type BehaviourEffectWriter } from './behaviour/applier.js';
import { tilePlacementResult, nextActionStartedTick } from './world-rules.js';
import { playerCellDependencies } from './player-cells.fixture.js';

const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const registry = sim.bootstrapContentRegistry();
function compile(names: string[], deps: Record<string, unknown>) {
  const code = ts.transpileModule(names.map(name => {
    const node = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
    if (!node) throw new Error(name);
    return node.getText(source);
  }).join('\n') + `\nreturn { ${names.join(', ')} };`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), code)(...Object.values(deps));
}
function fixture(fruit = 'apple', spaceId = 10) {
  const identity = { toHexString: () => 'owner' };
  let slot = { id: 'owner:hotbar:0', container: 'hotbar', index: 0, itemKind: fruit.endsWith('_cutting') ? fruit : `${fruit}_seed`, quantity: 2, durability: 0, lit: true };
  const position = { identity, spaceId, x: 50.5 * sim.TILE_SIZE_FIXED, y: 52 * sim.TILE_SIZE_FIXED };
  const bag: Record<string, number> = { wood: 2, nails: 1 };
  const switches = { authorized: true, occupied: false, mounted: false, hands: false, soil: true, crop: false };
  const resources = new Map<bigint, { id: bigint; kind: string; spaceId: number; growthStage: number; regrowthProgress: number }>();
  const writes: string[] = [];
  const collision = { width: 128, height: 128, blocked: new Uint8Array(128 * 128) } satisfies sim.CollisionMap;
  const ctx = { sender: identity, db: {
    player_position: { identity: { find: () => position } },
    player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
    player_container_cell: { id: { find: () => slot } },
    world_clock: { id: { find: () => ({ authorityTick: 100n }) } },
    world_soil: { id: { find: () => switches.soil ? {} : null, delete: () => { writes.push('soil'); switches.soil = false; } } },
    world_crop: { id: { find: () => switches.crop ? {} : null } },
    world_resource: { id: { find: (id: bigint) => resources.get(id) ?? null }, insert: (row: typeof resources extends Map<bigint, infer R> ? R : never) => { resources.set(row.id, row); writes.push('tree'); } },
  } };
  const actions = compile(['worldBehaviourEffectWriter', 'validateFruitSeedPlacement', 'generatedWorldResourceRow', 'mutableFarmTileAuthorized', 'selectedInventorySlot'], {
    ...sim, ...playerCellDependencies, SenderError: Error, createBehaviourEffectWriter, rejectingBehaviourEffectAdapters, tilePlacementResult,
    ANVIL_REPAIR_COST_BRONZE: 5, TOPSIDE_SPACE_ID: 0,
    missingPosts, hasContents: () => false, carriedCellsInSlotOrder: () => Object.entries(bag).map(([itemKind, quantity]) => ({ itemKind, quantity })),
    removePlayerCarriedItem: (_ctx: unknown, kind: string, count: number) => { bag[kind]! -= count; },
    contentRegistry: () => registry, worldSoilId: () => 'soil',
    activeWildlifeFeedReservedAt: () => !switches.authorized,
    openGround: () => true, homesteadForSpace: () => ({ spaceId: 10 }),
    homesteadRoleFor: () => switches.authorized ? 'worker' : null,
    instanceForSpace: () => null,
    activeSpaceDefinition: () => ({ sizeTiles: 128 }),
    requireFarmLand: () => {}, farmPlotAt: () => false, campSoil: () => undefined, campSoilAllowed: () => true, requireWorldModificationAuthorized: () => { if (!switches.authorized) throw new Error('unauthorized'); },
    collisionForSpace: () => collision, tileOverlapsAnyPlayer: () => switches.occupied,
    mountedNpcFor: () => switches.mounted ? {} : null, handsOccupiedFor: () => switches.hands,
    grantSkillExperience: () => writes.push('xp'), updateEquippedForIdentity: () => {},
    writeInventorySlot: (_ctx: unknown, next: typeof slot) => { slot = next; writes.push('inventory'); },
  });
  return { bag, switches, resources, writes, collision, position, get slot() { return slot; },
    plant: (effects: readonly sim.Effect[] = [{ plantSeed: { spaceId: String(spaceId), x: 50, y: 50 } }, { consumeSelected: 1 }]) => {
      const writer: BehaviourEffectWriter = actions.worldBehaviourEffectWriter(ctx, undefined, true);
      applyBehaviourEffects(effects, writer);
    } };
}

it('plants matching saplings on grass or tilled soil in both overworld and homestead spaces', () => {
  for (const fruit of ['apple', 'pear', 'cherry', 'peach']) for (const space of [0, 10]) for (const soil of [false, true]) {
    const f = fixture(fruit, space); f.switches.soil = soil; f.plant();
    expect([...f.resources.values()]).toMatchObject([{ kind: `tree_${fruit}`, spaceId: space, growthStage: 1, health: 1, regrowthProgress: sim.TREE_REGROWTH_SMALL_PROGRESS }]);
    expect(f.slot.quantity).toBe(1); expect(f.switches.soil).toBe(false);
    expect(f.writes).toEqual(['tree', ...(soil ? ['soil'] : []), 'xp', 'inventory']);
  }
});
it('plants a vine with its posts and wire, and not without them', () => {
  const f = fixture('red_vine_cutting', 10); f.plant();
  expect([...f.resources.values()]).toMatchObject([{ kind: 'vine_red', growthStage: 1 }]); expect(f.bag).toEqual({ wood: 0, nails: 0 }); expect(f.slot.quantity).toBe(1);
  const poor = fixture('red_vine_cutting', 10); poor.bag['nails'] = 0;
  expect(() => poor.plant()).toThrow('vine_posts_missing'); expect(poor.writes).toEqual([]); expect(poor.bag['wood']).toBe(2);
});
it('rejects crops, visitors, riding, occupied hands, collision and incomplete batches without writes', () => {
  for (const [change, error] of [
    [{ crop: true }, 'crop_occupies_tile'],
    [{ authorized: false }, 'homestead_owner_required'], [{ mounted: true }, 'mounted_action_forbidden'],
    [{ hands: true }, 'hands_occupied'], [{ occupied: true }, 'tile_blocked'],
  ] as const) {
    const f = fixture(); Object.assign(f.switches, change);
    expect(() => f.plant()).toThrow(error); expect(f.writes).toEqual([]); expect(f.slot.quantity).toBe(2);
  }
  const cropSeed = fixture('strawberry'); cropSeed.slot.itemKind = 'strawberry_seeds'; cropSeed.switches.soil = false;
  expect(() => cropSeed.plant()).toThrow('not_tilled'); expect(cropSeed.writes).toEqual([]);
  const blocked = fixture(); blocked.collision.blocked[50 * 128 + 50] = 1;
  expect(() => blocked.plant()).toThrow('tile_blocked'); expect(blocked.writes).toEqual([]);
  for (const effects of [
    [{ plantSeed: { x: 50, y: 50 } }],
    [{ plantSeed: { x: 50, y: 50 } }, { consumeSelected: 2 }],
    [{ plantSeed: { spaceId: '11', x: 50, y: 50 } }, { consumeSelected: 1 }],
    [{ plantSeed: { x: 100, y: 100 } }, { consumeSelected: 1 }],
  ] satisfies sim.Effect[][]) {
    const f = fixture(); expect(() => f.plant(effects)).toThrow(); expect(f.writes).toEqual([]);
  }
});
it('refuses a second tree on the same tile even if its collision or soil changes', () => {
  const f = fixture(); f.plant(); f.switches.soil = true; f.writes.length = 0;
  expect(() => f.plant()).toThrow('tile_blocked'); expect(f.slot.quantity).toBe(1); expect(f.writes).toEqual([]);
});
it('preserves planted outdoor trees during generated resource reconciliation', () => {
  const id = sim.plantedFruitTreeId(0, 4, 4);
  const removed: bigint[] = [];
  const ctx = { db: { world_resource: { iter: () => [{ id, spaceId: 0 }, { id: 42n, spaceId: 0 }], id: { delete: (value: bigint) => removed.push(value) } },
    world_resource_mining_claim: { resourceId: { delete: () => {} } } } };
  const reconcile = (runtime: unknown) => compile(['reconcileGeneratedSurvivalResources', 'placedLiveIslandResources'], { ...sim, SenderError: Error,
    TOPSIDE_SPACE_ID: 0, contentRegistry: () => registry,
    islandFarmPlots: () => [], farmPlotOver: () => null, liveIslandCollisionRuntime: () => runtime, liveIslandGeneratedResources: () => [],
  }).reconcileGeneratedSurvivalResources(ctx);
  // Static world S3-final: an unservable island never reconciles (it would delete every generated row).
  reconcile(null);
  expect(removed).toEqual([]);
  reconcile({ staticView: { resourcePlacements: [] }, generatedResources: () => [] });
  expect(removed).toEqual([42n]);
});

it('pays ripe fruit and a seed roll when a fruit tree is felled, then wood only while it ripens', () => {
  const noop = () => {};
  const identity = { toHexString: () => 'owner' };
  let resource = { id: 4n, kind: 'tree_apple', spaceId: 10, tileX: 5, tileY: 5,
    health: 3, depleted: false, growthStage: 3, regrowthProgress: 24, activationOrdinal: 0,
    fruitReadyAtTick: 0n };
  const ranks = { green_thumb: 1, orchard_seed_saver: 3 };
  const payouts: sim.LootDrop[][] = [];
  const position = { spaceId: 10, x: 5.5 * sim.TILE_SIZE_FIXED, y: 7 * sim.TILE_SIZE_FIXED, actionStartedTick: 0n };
  const ctx = { sender: identity, senderAuth: { jwt: {} }, db: {
    membership: { identity: { find: () => ({}) } },
    player_position: { identity: { find: () => position, update: noop } },
    player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
    world_clock: { id: { find: () => ({ authorityTick: 100n }) } },
    chance_key: { id: { find: () => null } }, world_seed: { id: { find: () => ({ seed: 42 }) } },
    player_container_cell: { id: { find: () => ({ id: 'owner:hotbar:0', container: 'hotbar', index: 0, itemKind: 'axe', quantity: 1 }) } },
    world_resource: { id: { find: () => resource, update: (row: typeof resource) => { resource = row; } } },
  } };
  const primary = [{ itemKind: 'wood', quantity: 3 }, { itemKind: 'apple', quantity: 2 }];
  const actions = compile(['applyHarvestResourceLifecycle', 'dropHangingFruit', 'selectedInventorySlot'], { ...sim, chance, chanceNumber, ...playerCellDependencies, SenderError: Error,
    openGround: (_ctx: unknown, spaceId: number) => spaceId === 0, contentRegistry: () => registry, nextActionStartedTick, requireAuthorizedSender: noop, handsOccupiedFor: () => false,
    mountedNpcFor: () => null, requireWorldModificationAuthorized: noop, requireHearthResourceHarvestAccess: noop,
    liveMapGeneratedResourceSuppressed: () => false, requireUsableTool: noop, isVitalsToolKind: () => true,
    resourceHarvestResult: () => resource.depleted ? 'depleted' : 'ok',
    validateToolVigourSpend: noop, spendToolVigour: noop, wearInventoryTool: noop,
    cropCalendarOffset: () => 0n,
    recordPlayerStatistic: noop, recordHearthResourceDepletion: noop, playerSkillRanks: () => ranks,
    grantSkillExperience: noop, lootAuthorityDependencies: {}, fruitLabel: noop,
    collisionForSpace: () => ({ width: 32, height: 32, blocked: new Uint8Array(1024) }),
    registeredLifecycleLoot: () => ({ drops: resource.growthStage === 3 ? primary : [{ itemKind: 'stick', quantity: 1 }] }),
    applyLootDropsBehaviour: (_ctx: unknown, drops: sim.LootDrop[]) => payouts.push(drops),
  });
  actions.applyHarvestResourceLifecycle(ctx, 4n, false);
  expect(resource.health).toBe(3); expect(payouts).toEqual([]);
  let seeds = 0;
  const harvest = registry.resources.get('resource:tree_apple')!.fruitHarvest!, full = 100n + 3n * BigInt(sim.REAL_QUARTER_TICKS);
  for (let felled = 0; felled < 50; felled++) {
    resource = { ...resource, health: 3, depleted: false, growthStage: 3, fruitReadyAtTick: 0n };
    const expected = sim.fruitYield(registry, resource, harvest, 6, { grafting: false, orchardSeedSaver: 3 }, chanceNumber(ctx.db, ['fruit', resource.id, resource.activationOrdinal])).seed;
    payouts.length = 0;
    actions.applyHarvestResourceLifecycle(ctx, 4n);
    actions.applyHarvestResourceLifecycle(ctx, 4n);
    expect(payouts).toEqual([]);
    actions.applyHarvestResourceLifecycle(ctx, 4n);
    expect(resource.activationOrdinal).toBe((felled + 1) * 6);
    expect(resource.fruitReadyAtTick).toBe(full);
    expect(payouts).toEqual([...Array.from({ length: 6 }, () => [{ itemKind: 'apple', quantity: 1 }]),
      ...(expected ? [[expected]] : []), [{ itemKind: 'wood', quantity: 3 }]]);
    seeds += expected?.quantity ?? 0;
    expect(() => actions.applyHarvestResourceLifecycle(ctx, 4n)).toThrow('resource_depleted');
  }
  // Six fruit are three days' worth, each with a chance of 35 in 100.
  expect(seeds / 150).toBeGreaterThan(0.2);
  expect(seeds / 150).toBeLessThan(0.5);
  const deadline = resource.fruitReadyAtTick;
  resource = { ...resource, health: 3, depleted: false, growthStage: 3 };
  actions.applyHarvestResourceLifecycle(ctx, 4n);
  actions.applyHarvestResourceLifecycle(ctx, 4n);
  actions.applyHarvestResourceLifecycle(ctx, 4n);
  expect(payouts[payouts.length - 1]).toEqual([{ itemKind: 'wood', quantity: 3 }]);
  expect(resource.fruitReadyAtTick).toBe(deadline);
  resource = { ...resource, health: 1, depleted: false, growthStage: 1 };
  actions.applyHarvestResourceLifecycle(ctx, 4n);
  expect(payouts[payouts.length - 1]).toEqual([{ itemKind: 'stick', quantity: 1 }]);
});
