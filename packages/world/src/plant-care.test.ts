import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as sim from '@orchard/sim';
import { feedsPlants, plantFed, type PlantCareRow } from './plant-care.js';

const registry = sim.bootstrapContentRegistry(), rules = sim.farmStars(registry)!;
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
function load(name: string, dependencies: Record<string, unknown>) {
  const node = source.statements.find((statement) => (ts.isFunctionDeclaration(statement) && statement.name?.text === name)
    || (ts.isVariableStatement(statement) && statement.declarationList.declarations.some((one) => one.name.getText(source) === name)))!;
  const code = ts.transpileModule(`${node.getText(source).replace('export const ', 'const ')}\nreturn ${name};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(dependencies), code)(...Object.values(dependencies));
}

function farm() {
  const tree = { id: 4n, kind: 'tree_apple', spaceId: 10, chunkX: 0, chunkY: 0, tileX: 5, tileY: 5 };
  const state = { home: {} as object | null, may: true, held: { itemKind: 'compost', quantity: 2 }, tick: 100n, care: null as PlantCareRow | null };
  const tend = load('tendFruitTree', {
    ...sim, feedsPlants, plantFed, SenderError: Error, contentRegistry: () => registry, t: { u64: () => ({}) }, spacetimedb: { reducer: (_args: unknown, run: unknown) => run },
    requireFarmHands: () => ({ position: { spaceId: 10 }, authorityTick: state.tick }), homesteadForSpace: () => state.home, mutableFarmTileAuthorized: () => state.may,
    selectedInventorySlot: () => state.held, reachFarmTarget: () => {}, updateEquippedForIdentity: () => {}, recordPlayerStatistic: () => {},
    writeInventorySlot: (_ctx: unknown, row: typeof state.held) => { state.held = row; },
  });
  const ctx = { sender: 'owner', db: { world_resource: { id: { find: (id: bigint) => id === 4n ? tree : null } }, player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
    plant_care: { resourceId: { find: () => state.care, update: (row: PlantCareRow) => { state.care = row; } }, insert: (row: PlantCareRow) => { state.care = row; } } } };
  return { state, tend: (resourceId = 4n) => tend(ctx, { resourceId }) };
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

it('reads the stars of a tree from its ground, its care and the farmer', () => {
  const care = { fedAtTick: 1n, prunedYear: 1 }, tree = { id: 4n, spaceId: 10, tileX: 5, tileY: 5 };
  const label = (more: { land?: string; care?: typeof care | null; level?: number } = {}) => load('fruitLabel', {
    ...sim, contentRegistry: () => registry, landKindAt: () => more.land ?? 'meadow', cropCalendarOffset: () => 0n, magicServices: { skillLevel: () => more.level ?? 25 },
  })({ db: { plant_care: { resourceId: { find: () => more.care === undefined ? care : more.care } } } }, tree, 'apple', 'owner', 2n * BigInt(sim.AUTHORITY_TICKS_PER_DAY * sim.DAYS_PER_SEASON));
  expect(label({ care: { fedAtTick: 2n * BigInt(sim.AUTHORITY_TICKS_PER_DAY * sim.DAYS_PER_SEASON), prunedYear: 1 } })).toBe('5');
  expect(label({ care: null })).toBe('2');
  expect(label({ care: null, land: 'desert', level: 0 })).toBeUndefined();
});
