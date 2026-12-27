import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as sim from '@orchard/sim';
import { chance, chanceNumber } from './chance.js';
import { nextActionStartedTick } from './world-rules.js';
import { playerCellDependencies } from './player-cells.fixture.js';

const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const registry = sim.bootstrapContentRegistry();
const HALF_DAY = BigInt(sim.REAL_QUARTER_TICKS) / 2n;
function load(names: string[], dependencies: Record<string, unknown>) {
  const declarations = names.map(name => source.statements.find(node =>
    (ts.isFunctionDeclaration(node) && node.name?.text === name)
    || (ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(source) === name)))!.getText(source));
  const code = ts.transpileModule(declarations.join('\n').replaceAll('export const ', 'const ') + `\nreturn {${names.join(',')}};`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(dependencies), code)(...Object.values(dependencies));
}
function fixture(fruit = 'apple', planted = false, ranks: Record<string, number> = {}) {
  const noop = () => {};
  const identity = { toHexString: () => 'owner' };
  const position = { spaceId: planted ? 10 : 0, x: 5.5 * sim.TILE_SIZE_FIXED,
    y: 6.5 * sim.TILE_SIZE_FIXED, actionStartedTick: 0n };
  const resource = { id: planted ? sim.plantedFruitTreeId(10, 5, 5) : 4n, kind: fruit.startsWith('vine_') ? fruit : `tree_${fruit}`,
    spaceId: position.spaceId, tileX: 5, tileY: 5, health: 3, depleted: false,
    growthStage: 3, regrowthProgress: 24, activationOrdinal: 0, fruitReadyAtTick: 0n };
  const switches = { authorized: true, modify: true, access: true, suppressed: false, hands: false, mounted: false, alive: true, inventoryLocked: false, protocolValid: true, label: undefined as string | undefined, calendar: 0n };
  const clock = { authorityTick: 100n }, walls = new Uint8Array(32 * 32);
  const payouts: { drops: sim.LootDrop[]; options: Record<string, unknown> }[] = [];
  const xp: bigint[] = [];
  const ctx = { sender: identity, senderAuth: { jwt: {} }, db: {
    membership: { identity: { find: () => ({}) } },
    player_position: { identity: { find: () => position, update: noop } },
    player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
    world_clock: { id: { find: () => clock } },
    chance_key: { id: { find: () => null } }, world_seed: { id: { find: () => ({ seed: 42 }) } },
    player_container_cell: { id: { find: () => ({ id: 'owner:hotbar:0', container: 'hotbar', index: 0, itemKind: 'axe', quantity: 1 }) } },
    world_resource: { id: { find: () => resource, update: (row: typeof resource) => Object.assign(resource, row) } },
  } };
  const actions = load(['MINING_DROP_RESERVATION_TICKS', 'pickOrchardFruit', 'dropHangingFruit', 'shakeFruit', 'gatherWorldResource', 'applyHarvestResourceLifecycle', 'selectedInventorySlot'], {
    ...sim, chance, chanceNumber, ...playerCellDependencies, SenderError: Error, nextActionStartedTick, openGround: (_ctx: unknown, spaceId: number) => spaceId === 0, contentRegistry: () => registry,
    t: { u64: noop }, spacetimedb: { reducer: (_schema: unknown, reducer: unknown) => reducer },
    requireAuthorizedSender: () => { if (!switches.authorized) throw new Error('unauthorized'); },
    requireWorldModificationAuthorized: () => { if (!switches.modify) throw new Error('homestead_owner_required'); },
    requirePersistentInventoryAvailable: () => {
      if (!switches.protocolValid) throw new Error('inventory_client_update_required');
      if (switches.inventoryLocked) throw new Error('descent_inventory_locked');
    },
    collisionForSpace: () => ({ width: 32, height: 32, blocked: walls, obstacles: [] }),
    homesteadForSpace: () => planted ? {} : null, mutableFarmTileAuthorized: () => switches.modify, isAuthoredHearthResourceSiteId: () => false,
    advancePlayerStats: () => ({ healthCenti: switches.alive ? 10000 : 0 }),
    requireHearthResourceHarvestAccess: () => { if (!switches.access) throw new Error('target_not_ready'); },
    liveMapGeneratedResourceSuppressed: () => switches.suppressed,
    handsOccupiedFor: () => switches.hands, mountedNpcFor: () => switches.mounted ? {} : null,
    playerSkillRanks: () => ({ green_thumb: 1, orchard_seed_saver: 3, ...ranks }),
    requireUsableTool: noop, isVitalsToolKind: () => true,
    resourceHarvestResult: () => resource.depleted ? 'depleted' : 'ok',
    validateToolVigourSpend: noop, spendToolVigour: noop, wearInventoryTool: noop,
    recordPlayerStatistic: noop, recordHearthResourceDepletion: noop,
    registeredLifecycleLoot: () => ({ drops: [{ itemKind: 'wood', quantity: 3 }, { itemKind: fruit, quantity: 2 }] }),
    grantSkillExperience: (_ctx: unknown, _sender: unknown, _track: string, amount: bigint) => xp.push(amount),
    lootAuthorityDependencies: {}, fruitLabel: () => switches.label, cropCalendarOffset: () => switches.calendar,
    applyLootDropsBehaviour: (_ctx: unknown, drops: sim.LootDrop[], options: Record<string, unknown>) => payouts.push({ drops, options }),
  });
  return { resource, position, switches, clock, payouts, xp, walls,
    drops: () => payouts.flatMap(({ drops }) => drops),
    shake: () => actions.shakeFruit(ctx, { ...position, identity }, resource, clock.authorityTick) as boolean,
    pick: () => actions.gatherWorldResource(ctx, { resourceId: resource.id }),
    fell: () => { for (let i = 0; i < 3; i++) actions.applyHarvestResourceLifecycle(ctx, resource.id); } };
}

describe('renewable orchard authority', () => {
  it('lets a vine bear in its seasons only, for hands and for shaking', () => {
    const f = fixture('vine_white', true), season = BigInt(sim.AUTHORITY_TICKS_PER_DAY * sim.DAYS_PER_SEASON);
    expect(() => f.pick()).toThrow('fruit_out_of_season'); expect(f.shake()).toBe(false); expect(f.drops()).toEqual([]);
    f.switches.calendar = 2n * season; f.pick(); expect(f.drops()[0]).toMatchObject({ itemKind: 'white_grape', quantity: 1 });
  });
  it('picks one fruit a press from all four generated and planted species without damage, and one more ripens every half day', () => {
    for (const fruit of ['apple', 'pear', 'peach', 'cherry']) for (const planted of [false, true]) {
      const f = fixture(fruit, planted);
      for (let press = 1; press <= 6; press++) {
        f.pick();
        expect(f.payouts).toHaveLength(press);
        expect(f.payouts[press - 1]!.drops[0]).toEqual({ itemKind: fruit, quantity: 1 });
        expect(f.resource).toMatchObject({ health: 3, depleted: false, growthStage: 3, regrowthProgress: 24,
          activationOrdinal: press, fruitReadyAtTick: 100n + BigInt(press) * HALF_DAY });
      }
      expect(f.xp).toEqual([2n, 2n, 2n, 2n, 2n, 2n]);
      expect(f.payouts[0]!.options).toMatchObject({ inventoryFirst: true, recordItemsObtained: true,
        spaceId: f.resource.spaceId, reservedUntilTick: 100n + 10n * BigInt(sim.AUTHORITY_HZ) });
      expect(() => f.pick()).toThrow('fruit_ripening');
      f.clock.authorityTick = 100n + HALF_DAY - 1n;
      expect(() => f.pick()).toThrow('fruit_ripening');
      f.clock.authorityTick++;
      f.pick(); expect(f.payouts).toHaveLength(7);
      expect(() => f.pick()).toThrow('fruit_ripening');
    }
  });
  it('writes the stars on the fruit and not on seeds or wood, picked, shaken or felled', () => {
    for (const how of ['pick', 'shake', 'fell'] as const) {
      const f = fixture(); f.switches.label = '3'; f[how]();
      const [fruit, rest] = [f.drops().filter(({ itemKind }) => itemKind === 'apple'), f.drops().filter(({ itemKind }) => itemKind !== 'apple')];
      expect(fruit.length, how).toBeGreaterThan(0);
      expect(fruit.every((drop) => (drop as { label?: string }).label === '3'), how).toBe(true);
      expect(rest.some((drop) => 'label' in drop), how).toBe(false);
    }
  });
  it('gives one more for every second fruit with Grafting, picked or felled', () => {
    const picked = fixture('pear', false, { grafting: 1 }); picked.pick(); picked.pick();
    expect(picked.payouts.map(({ drops }) => drops[0]!.quantity)).toEqual([1, 2]);
    const felled = fixture('pear', false, { grafting: 1 }); felled.fell();
    expect(felled.drops().filter(({ itemKind }) => itemKind === 'pear').map(({ quantity }) => quantity)).toEqual([1, 2, 1, 2, 1, 2]);
  });
  it.each([[0, 0], [1, 0.15], [3, 0.45]] as const)('doubles felled wood and starts the stump ahead at Master Forester rank %i', (rank, chance) => {
    let doubled = 0;
    for (let tick = 0; tick < 200; tick++) {
      const f = fixture('apple', false, { master_forester: rank });
      f.clock.authorityTick = BigInt(1_000 + tick); f.fell();
      const wood = f.drops().find(({ itemKind }) => itemKind === 'wood')!.quantity;
      expect([3, 6]).toContain(wood); doubled += Number(wood === 6);
      expect(f.resource).toMatchObject({ depleted: true, regrowthProgress: rank });
    }
    expect(Math.abs(doubled / 200 - chance)).toBeLessThan(0.1);
  });
  it('rejects permission, space, suppression, mount, hands, maturity and reach failures without payout or ordinal changes', () => {
    const cases: [(f: ReturnType<typeof fixture>) => void, string][] = [
      [f => { f.switches.authorized = false; }, 'unauthorized'],
      [f => { f.switches.alive = false; }, 'player_not_alive'],
      [f => { f.switches.inventoryLocked = true; }, 'descent_inventory_locked'],
      [f => { f.switches.protocolValid = false; }, 'inventory_client_update_required'],
      [f => { f.switches.modify = false; }, 'homestead_owner_required'],
      [f => { f.switches.access = false; }, 'target_not_ready'],
      [f => { f.switches.suppressed = true; }, 'target_not_ready'],
      [f => { f.resource.spaceId++; }, 'target_not_ready'],
      [f => { f.switches.mounted = true; }, 'mounted_action_forbidden'],
      [f => { f.switches.hands = true; }, 'hands_occupied'],
      [f => { f.resource.growthStage = 1; }, 'tree_immature'],
      [f => { f.resource.growthStage = 2; }, 'tree_immature'],
      [f => { f.resource.depleted = true; }, 'depleted'],
      [f => { f.position.x += 10 * sim.TILE_SIZE_FIXED; }, 'out_of_range'],
    ];
    for (const [change, error] of cases) {
      const f = fixture(); change(f);
      expect(() => f.pick()).toThrow(error); expect(f.payouts).toEqual([]);
      expect(f.resource.activationOrdinal).toBe(0); expect(f.resource.fruitReadyAtTick).toBe(0n);
    }
  });
  it('preserves the harvest through rejected dead, custody and stale-protocol retries, then pays once after recovery', () => {
    for (const [key,blocked,error] of [
      ['alive',false,'player_not_alive'],
      ['inventoryLocked',true,'descent_inventory_locked'],
      ['protocolValid',false,'inventory_client_update_required'],
    ] as const) {
      const f=fixture();
      const before={...f.resource};
      f.switches[key]=blocked;
      for(let attempt=0;attempt<2;attempt++)expect(()=>f.pick()).toThrow(error);
      expect(f.resource).toEqual(before);expect(f.payouts).toEqual([]);expect(f.xp).toEqual([]);
      f.switches[key]=!blocked;
      f.pick();
      const after={...f.resource};
      expect(f.payouts).toHaveLength(1);expect(f.xp).toEqual([2n]);
      expect(after).toMatchObject({activationOrdinal:1,fruitReadyAtTick:100n+HALF_DAY});
    }
  });
  it('rolls a seed for each picked fruit, with half the chance of a day, and a refused press costs no roll', () => {
    const f = fixture(), harvest = registry.resources.get('resource:tree_apple')!.fruitHarvest!; let seeds = 0;
    for (let ordinal = 0; ordinal < 200; ordinal++) {
      const expected = sim.fruitYield(registry, f.resource, harvest, 1, { grafting: false, orchardSeedSaver: 3 },
        chanceNumber({ chance_key: { id: { find: () => null } } }, ['fruit', f.resource.id, f.resource.activationOrdinal])).seed;
      f.pick();
      expect(f.payouts[ordinal]!.drops).toEqual([{ itemKind: 'apple', quantity: 1 }, ...(expected ? [expected] : [])]);
      if (expected) seeds++;
      expect(f.resource.activationOrdinal).toBe(ordinal + 1);
      if (ordinal % 6 === 5) { expect(() => f.pick()).toThrow('fruit_ripening'); f.clock.authorityTick = f.resource.fruitReadyAtTick; }
    }
    expect(seeds / 200).toBeGreaterThan(0.08); expect(seeds / 200).toBeLessThan(0.28);
  });
  it('lays the fruit that still hangs there on the ground when a tree is felled, each in its own place', () => {
    for (const fruit of ['apple', 'pear', 'peach', 'cherry']) {
      const f = fixture(fruit, true); f.pick(); f.pick(); f.payouts.length = 0; f.xp.length = 0;
      f.fell();
      const fallen = f.payouts.filter(({ drops }) => drops[0]!.itemKind === fruit);
      expect(fallen.map(({ drops }) => drops)).toEqual(Array.from({ length: 4 }, () => [{ itemKind: fruit, quantity: 1 }]));
      fallen.forEach(({ options }, index) => expect(options).toMatchObject(sim.fallenFruitPlace(5, 5, index)));
      expect(f.drops()).toContainEqual({ itemKind: 'wood', quantity: 3 });
      expect(f.xp).toEqual([8n]);
      expect(f.resource).toMatchObject({ health: 0, depleted: true, activationOrdinal: 6, fruitReadyAtTick: 100n + 6n * HALF_DAY });
      // Grown again before anything ripened, it has nothing to drop.
      Object.assign(f.resource, { depleted: false, health: 3, growthStage: 3, regrowthProgress: 24 });
      f.payouts.length = 0; f.fell();
      expect(f.drops()).toEqual([{ itemKind: 'wood', quantity: 3 }]);
      expect(f.resource).toMatchObject({ activationOrdinal: 7, fruitReadyAtTick: 100n + 6n * HALF_DAY });
    }
  });
  it('lets fruit roll to the foot of the tree where nobody could stand', () => {
    const f = fixture(); f.walls[6 * 32 + 6] = 1; f.fell();
    const places = f.payouts.filter(({ drops }) => drops[0]!.itemKind === 'apple').map(({ options }) => options);
    const foot = { x: 5.5 * sim.TILE_SIZE_FIXED, y: 6 * sim.TILE_SIZE_FIXED + 2 * sim.FIXED_UNITS_PER_PIXEL };
    expect(places[1]).toMatchObject(foot); expect(places[2]).toMatchObject(foot);
    expect(places[0]).toMatchObject(sim.fallenFruitPlace(5, 5, 0)); expect(places).toHaveLength(6);
  });
  it('shakes all fruit down with Thunderclap, kept for the caster first, and none from an empty tree', () => {
    const f = fixture();
    expect(f.shake()).toBe(true);
    expect(f.drops().filter(({ itemKind }) => itemKind === 'apple')).toHaveLength(6);
    expect(f.payouts[0]!.options).toMatchObject({ reservedUntilTick: 100n + 10n * BigInt(sim.AUTHORITY_HZ), ...sim.fallenFruitPlace(5, 5, 0) });
    expect(f.resource).toMatchObject({ health: 3, depleted: false, fruitReadyAtTick: 100n + 6n * HALF_DAY });
    const count = f.payouts.length;
    expect(f.shake()).toBe(false); expect(f.payouts).toHaveLength(count);
    const locked = fixture('apple', true); locked.switches.modify = false;
    expect(locked.shake()).toBe(false); expect(locked.payouts).toEqual([]);
  });
  it('preserves readiness and ordinal when relocating generated trees or reloading planted trees', () => {
    const generated = { ...fixture().resource, chunkX: 0, chunkY: 0,
      fruitReadyAtTick: 19000n, activationOrdinal: 8 };
    const planted = { ...fixture('pear', true).resource, spaceId: 0,
      chunkX: 0, chunkY: 0, fruitReadyAtTick: 20000n, activationOrdinal: 9 };
    const rows = new Map([[generated.id, generated], [planted.id, planted]]);
    const desired = { ...generated, id: Number(generated.id), tileX: 7 };
    const ctx = { db: { world_resource: { iter: () => rows.values(), id: {
      update: (row: typeof generated) => rows.set(row.id, row),
      delete: (id: bigint) => rows.delete(id),
    } }, world_resource_mining_claim: { resourceId: { delete: () => {} } } } };
    const { reconcileGeneratedSurvivalResources } = load(['reconcileGeneratedSurvivalResources', 'placedLiveIslandResources'], {
      ...sim, SenderError: Error, TOPSIDE_SPACE_ID: 0,
      contentRegistry: () => registry,
      islandFarmPlots: () => [], farmPlotOver: () => null,
      liveIslandCollisionRuntime: () => ({ staticView: { resourcePlacements: [] } }), liveIslandGeneratedResources: () => [desired],
      generatedWorldResourceRow: () => ({ ...desired, id: generated.id, fruitReadyAtTick: 0n, activationOrdinal: 0 }),
    });
    reconcileGeneratedSurvivalResources(ctx); reconcileGeneratedSurvivalResources(ctx);
    expect(rows.get(generated.id)).toMatchObject({ tileX: 7, fruitReadyAtTick: 19000n, activationOrdinal: 8 });
    expect(rows.get(planted.id)).toEqual(planted);
  });
  it('appends a no-delete migration default rather than resetting existing resources', () => {
    const text = source.getFullText();
    const schema = text.slice(text.indexOf('const world_resource = table('), text.indexOf('const hearth_resource_installation'));
    expect(schema.indexOf('fruitReadyAtTick: t.u64().default(0n)')).toBeGreaterThan(schema.indexOf('definitionId:'));
  });
});
