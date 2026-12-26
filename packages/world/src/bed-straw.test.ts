import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as sim from '@orchard/sim';

const registry = sim.bootstrapContentRegistry();
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
function load(name: string, dependencies: Record<string, unknown>) {
  const node = source.statements.find((statement) => ts.isVariableStatement(statement) && statement.declarationList.declarations.some((one) => one.name.getText(source) === name))!;
  const code = ts.transpileModule(`${node.getText(source).replace('export const ', 'const ')}\nreturn ${name};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(dependencies), code)(...Object.values(dependencies));
}
const WINTER = BigInt(sim.AUTHORITY_TICKS_PER_DAY * sim.DAYS_PER_SEASON * 3);

function farm(cropKind = 'wheat') {
  const state = { tick: WINTER + 1_000n, home: {} as object | null, may: true, glass: false, held: { itemKind: 'bed_straw', quantity: 2 },
    crop: { id: '10:5:5', owner: 'owner', cropKind, tileX: 5, tileY: 5, spaceId: 10, plantedAtTick: WINTER - 2_000n, growthTicks: 100n, growthUpdatedAtTick: WINTER - 1_000n, composted: false, strawAtTick: 0n } };
  const cover = load('coverBed', {
    ...sim, t: { i16: () => null }, SenderError: Error, spacetimedb: { reducer: (_args: unknown, run: unknown) => run }, contentRegistry: () => registry,
    requireFarmHands: () => ({ position: { spaceId: 10 }, authorityTick: state.tick }), homesteadForSpace: () => state.home, mutableFarmTileAuthorized: () => state.may,
    worldSoilId: (space: number, x: number, y: number) => `${space}:${x}:${y}`, sameAccount: (a: string, b: string) => a === b,
    selectedInventorySlot: () => state.held, writeInventorySlot: (_ctx: unknown, row: typeof state.held) => { state.held = row; }, updateEquippedForIdentity: () => {}, reachFarmTarget: () => {},
    cropDefinitionForHomestead: (_ctx: unknown, _space: number, kind: string) => sim.runtimeCropDefinition(registry, kind), cropGreenhouseProtected: () => state.glass,
    cropAutomaticallyWatered: () => true, cropCalendarOffset: () => 0n,
  });
  const ctx = { sender: 'owner', db: { player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
    world_soil: { id: { find: (id: string) => id === state.crop.id ? { watered: true, wateredAtTick: 0n } : null } },
    world_crop: { id: { find: (id: string) => id === state.crop.id ? state.crop : null, update: (row: typeof state.crop) => { state.crop = row; } } } } };
  return { state, cover: (tileX = 5) => cover(ctx, { tileX, tileY: 5 }) };
}

describe('straw over a bed', () => {
  it('takes one from the hand and settles what grew before, so that the winter behind it stays lost', () => {
    const { state, cover } = farm(); cover();
    // A thousand ticks of autumn, and nothing of the winter.
    expect(state.crop).toMatchObject({ strawAtTick: state.tick, growthTicks: 1_100n, growthUpdatedAtTick: state.tick }); expect(state.held.quantity).toBe(1);
    expect(() => cover()).toThrow('bed_already_covered'); expect(state.held.quantity).toBe(1);
  });

  it('refuses without taking anything', () => {
    const refused = (change: (state: ReturnType<typeof farm>['state']) => void, why: string, kind?: string, tileX?: number) => {
      const { state, cover } = farm(kind); change(state); const before = state.held;
      expect(() => cover(tileX)).toThrow(why); expect(state.held).toBe(before); expect(state.crop.strawAtTick).toBe(0n);
    };
    refused(() => {}, 'crop_not_found', 'wheat', 6);
    refused((state) => { state.may = false; }, 'homestead_owner_required');
    refused((state) => { state.home = null; state.crop.owner = 'somebody'; }, 'owner_only_straw');
    refused((state) => { state.held = { itemKind: 'hay', quantity: 2 }; }, 'select_straw');
    refused((state) => { state.glass = true; }, 'crop_needs_no_straw');
    refused(() => {}, 'crop_needs_no_straw', 'garlic');
    refused((state) => { state.crop.growthTicks = 10_000_000n; }, 'crop_already_mature');
  });
});
