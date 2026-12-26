import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as sim from '@orchard/sim';
import { calendarAt } from '@orchard/sim/calendar-pace';
import { standsInTub, treadFruit, treadingMash, vineOnSlope } from '@orchard/sim/vines';
import { cutsPlants, feedsPlants, plantFed, plantPruned, type PlantCareRow } from './plant-care.js';

const registry = sim.bootstrapContentRegistry(), rules = sim.farmStars(registry)!;
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
function load(name: string, dependencies: Record<string, unknown>) {
  const node = source.statements.find((statement) => (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
    || (ts.isVariableStatement(statement) && statement.declarationList.declarations.some((one) => one.name.getText(source) === name)))!;
  const code = ts.transpileModule(`${node.getText(source).replace('export const ', 'const ')}\nreturn ${name};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(dependencies), code)(...Object.values(dependencies));
}

const SEASON = BigInt(sim.AUTHORITY_TICKS_PER_DAY * sim.DAYS_PER_SEASON);
function farm(kind = 'tree_apple') {
  const tree = { id: 4n, kind, spaceId: 10, chunkX: 0, chunkY: 0, tileX: 5, tileY: 5, growthStage: 3, depleted: false }, given: string[] = [], worn: string[] = [];
  const state = { home: {} as object | null, may: true, held: { itemKind: 'compost', quantity: 2 }, tick: 100n, care: null as PlantCareRow | null };
  const tend = load('tendFruitTree', {
    ...sim, feedsPlants, plantFed, cutsPlants, plantPruned, cropCalendarTick: () => state.tick, grantSkillExperience: () => {},
    wearInventoryTool: (_ctx: unknown, row: typeof state.held) => { worn.push(row.itemKind); }, giveFarmProduce: (_ctx: unknown, _position: unknown, _tick: bigint, item: string) => { given.push(item); }, SenderError: Error, contentRegistry: () => registry, t: { u64: () => ({}) }, spacetimedb: { reducer: (_args: unknown, run: unknown) => run },
    requireFarmHands: () => ({ position: { spaceId: 10 }, authorityTick: state.tick }), homesteadForSpace: () => state.home, mutableFarmTileAuthorized: () => state.may,
    selectedInventorySlot: () => state.held, reachFarmTarget: () => {}, updateEquippedForIdentity: () => {}, recordPlayerStatistic: () => {},
    writeInventorySlot: (_ctx: unknown, row: typeof state.held) => { state.held = row; },
  });
  const ctx = { sender: 'owner', db: { world_resource: { id: { find: (id: bigint) => id === 4n ? tree : null } }, player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
    plant_care: { resourceId: { find: () => state.care, update: (row: PlantCareRow) => { state.care = row; } }, insert: (row: PlantCareRow) => { state.care = row; } } } };
  return { state, tree, given, worn, tend: (resourceId = 4n) => tend(ctx, { resourceId }) };
}

describe('care for a fruit tree', () => {
  it('uses one compost, lasts a year, and then the tree can be fed again', () => {
    const { state, tend } = farm(); tend();
    expect(state.care).toMatchObject({ resourceId: 4n, spaceId: 10, fedAtTick: 100n, prunedYear: 0 }); expect(state.held.quantity).toBe(1);
    state.tick = 100n + BigInt(rules.treeFoodTicks) - 1n;
    expect(() => tend()).toThrow('plant_already_fed'); expect(state.held.quantity).toBe(1);
    state.tick += 1n; state.care = { ...state.care!, prunedYear: 2 }; tend();
    expect(state.care).toMatchObject({ fedAtTick: state.tick, prunedYear: 2 }); expect(state.held).toMatchObject({ quantity: 0, itemKind: 'empty' });
  });

  it('is for the trees of a farm, by people who may work there, with compost in the hand', () => {
    const wild = farm(); wild.state.home = null; expect(() => wild.tend()).toThrow('plant_care_on_farms_only');
    const guest = farm(); guest.state.may = false; expect(() => guest.tend()).toThrow('homestead_owner_required');
    const empty = farm(); empty.state.held = { itemKind: 'axe', quantity: 1 }; expect(() => empty.tend()).toThrow('select_compost');
    expect(() => farm().tend(5n)).toThrow('target_not_ready');
    for (const { state } of [wild, guest, empty]) expect(state.care).toBeNull();
  });
});

describe('pruning', () => {
  it('cuts a vine in its rest, once a year, and gives a cutting of it', () => {
    const { state, tend, given, worn } = farm('vine_white'); state.held = { itemKind: 'pruning_shears', quantity: 1 }; state.tick = 3n * SEASON;
    tend(); expect(state.care).toMatchObject({ prunedYear: 1, fedAtTick: 0n }); expect(given).toEqual(['white_vine_cutting']); expect(worn).toEqual(['pruning_shears']);
    expect(state.held.quantity).toBe(1);
    expect(() => tend()).toThrow('plant_already_pruned'); expect(given).toHaveLength(1);
    state.tick = 7n * SEASON; tend(); expect(state.care).toMatchObject({ prunedYear: 2 });
  });
  it('refuses while grapes hang there or the plant is young, and gives a stick from a tree', () => {
    const bearing = farm('vine_red'); bearing.state.held = { itemKind: 'pruning_shears', quantity: 1 }; bearing.state.tick = SEASON;
    expect(() => bearing.tend()).toThrow('plant_not_resting');
    const young = farm('vine_red'); young.state.held = { itemKind: 'pruning_shears', quantity: 1 }; young.tree.growthStage = 2;
    expect(() => young.tend()).toThrow('plant_not_grown'); expect(young.state.care).toBeNull(); expect(young.worn).toEqual([]);
    const apple = farm(); apple.state.held = { itemKind: 'pruning_shears', quantity: 1 }; apple.state.tick = 3n * SEASON; apple.tend(); expect(apple.given).toEqual(['stick']);
  });
});

describe('treading grapes', () => {
  function tubs() {
    const middle = 5.5 * sim.TILE_SIZE_FIXED, position = { spaceId: 10, x: middle, y: middle, actionStartedTick: 0n, actionKind: 'idle' };
    const state = { held: { itemKind: 'golden_grape', quantity: 4, label: '5' as string | undefined }, tick: 1_000n, vigour: 1_000, position, may: true,
      tub: { id: 7n, kind: 'treading_tub', definitionId: 'object:treading_tub', spaceId: 10, tileX: 5, tileY: 5, stateJson: '{}' } as Record<string, unknown>, goods: [] as unknown[] };
    const run = load('treadGrapes', {
      ...sim, standsInTub, treadFruit, treadingMash, SenderError: Error, contentRegistry: () => registry, t: { u64: () => ({}) }, spacetimedb: { reducer: (_args: unknown, body: unknown) => body },
      requireFarmHands: () => ({ position: state.position, authorityTick: state.tick }), authoredPlaceableDefinition: (_ctx: unknown, row: { definitionId: string }) => registry.objects.get(row.definitionId),
      requireWorldModificationAuthorized: () => { if (!state.may) throw new Error('homestead_owner_required'); }, requirePersistentInventoryAvailable: () => {}, selectedInventorySlot: () => state.held,
      advancePlayerStats: () => ({ vigourCenti: state.vigour }), writeInventorySlot: (_ctx: unknown, row: typeof state.held) => { state.held = row; }, updateEquippedForIdentity: () => {},
      applyLootDropsBehaviour: (_ctx: unknown, goods: unknown[]) => { state.goods.push(...goods); }, MINING_DROP_RESERVATION_TICKS: 0n, lootAuthorityDependencies: {},
      nextActionStartedTick: () => state.tick, recordPlayerStatistic: () => {}, grantSkillExperience: () => {},
    });
    const ctx = { sender: 'owner', db: { world_placeable: { id: { find: (id: bigint) => id === 7n ? state.tub : null, update: (row: Record<string, unknown>) => { state.tub = row; } } },
      player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } }, player_stats: { identity: { update: (row: { vigourCenti: number }) => { state.vigour = row.vigourCenti; } } },
      player_position: { identity: { update: (row: typeof position) => { state.position = row; } } } } };
    return { state, tread: () => run(ctx, { tubId: 7n }) };
  }
  it('makes must with every star, costs vigour, and rests between two treads', () => {
    const { state, tread } = tubs(); tread();
    expect(state.held).toMatchObject({ itemKind: 'golden_grape', quantity: 1 }); expect(state.goods).toEqual([{ itemKind: 'golden_grape_must', quantity: 3, label: '5' }, { itemKind: 'pomace', quantity: 3 }]);
    expect(state.vigour).toBeLessThan(1_000); expect(state.position.actionKind).toBe('jump'); expect(state.tub).toMatchObject({ processStartTick: 1_000n, stateJson: '{"mash":"golden_grape"}' });
    expect(() => tread()).toThrow('tread_too_fast');
    state.tick += 100n; tread(); expect(state.held).toMatchObject({ itemKind: 'empty', quantity: 0 });
  });
  it('wants feet in the tub, fruit in the hand, strength, and leave to work there', () => {
    for (const [change, error] of [[(state: ReturnType<typeof tubs>['state']) => { state.position = { ...state.position, x: 9 * sim.TILE_SIZE_FIXED }; }, 'step_into_the_tub'],
      [(state) => { state.held = { itemKind: 'axe', quantity: 1, label: undefined }; }, 'select_fruit_to_tread'], [(state) => { state.vigour = 10; }, 'not_enough_vigour'],
      [(state) => { state.may = false; }, 'homestead_owner_required'], [(state) => { state.position = { ...state.position, spaceId: 3 }; }, 'target_not_ready']] as const satisfies readonly (readonly [(state: ReturnType<typeof tubs>['state']) => void, string])[]) {
      const { state, tread } = tubs(); change(state); expect(tread, error).toThrow(error); expect(state.goods).toEqual([]);
    }
  });
});

it('reads the stars of a tree from its ground, its care and the farmer', () => {
  const care = { fedAtTick: 1n, prunedYear: 1 }, tree = { id: 4n, spaceId: 10, tileX: 5, tileY: 5 };
  const label = (more: { land?: string; care?: typeof care | null; level?: number } = {}) => {
    const world = {
    ...sim, vineOnSlope, landLevels: () => () => 1, contentRegistry: () => registry, landKindAt: () => more.land ?? 'meadow', cropCalendarOffset: () => 0n, calendarAt, magicServices: { skillLevel: () => more.level ?? 25 },
    };
    return load('fruitLabel', { ...world, fruitStars: load('fruitStars', world) })({ db: { plant_care: { resourceId: { find: () => more.care === undefined ? care : more.care } } } }, tree, 'apple', 'owner', 2n * BigInt(sim.AUTHORITY_TICKS_PER_DAY * sim.DAYS_PER_SEASON));
  };
  expect(label({ care: { fedAtTick: 2n * BigInt(sim.AUTHORITY_TICKS_PER_DAY * sim.DAYS_PER_SEASON), prunedYear: 1 } })).toBe('5');
  expect(label({ care: null })).toBe('2');
  expect(label({ care: null, land: 'desert', level: 0 })).toBeUndefined();
});
