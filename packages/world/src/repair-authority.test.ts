import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as sim from '@orchard/sim';
import { applyBehaviourEffects, createBehaviourEffectWriter, rejectingBehaviourEffectAdapters } from './behaviour/applier.js';
import { playerCellDependencies } from './player-cells.fixture.js';

const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const text = (name: string) => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source);
const javascript = ts.transpileModule(`${text('authoredReferenceSlug')}\n${text('selectedInventorySlot')}\n${text('worldBehaviourEffectWriter')}\nreturn worldBehaviourEffectWriter;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const registry = sim.bootstrapContentRegistry();
const batch: sim.Effect[] = [{ repairSelected: true }, { statistic: { kind: 'tools_repaired', subject: 'silver_pickaxe' } }];

/** Somebody at an anvil with a silver pick (1,500 blows, three bars and two sticks) and what lies in the bag. */
function fixture(durability: number, bag: readonly (readonly [string, number])[]) {
  const cell = (container: string, index: number, itemKind: string, quantity: number, left = 0) =>
    ({ id: `owner:${container}:${index}`, container, index, itemKind, quantity, durability: left, lit: true });
  const cells = new Map([cell('hotbar', 0, 'silver_pickaxe', 1, durability), ...bag.map(([kind, count], index) => cell('backpack', index, kind, count))].map(row => [row.id, row]));
  const statistics: { kind: string; amount: bigint }[] = [];
  let writes = 0;
  const put = (_ctx: unknown, row: ReturnType<typeof cell>) => { cells.set(row.id, row); writes += 1; };
  const ctx = { sender: { toHexString: () => 'owner' }, db: {
    player_position: { identity: { find: () => ({ x: 0, y: 0, spaceId: 0 }) } },
    player_survival: { identity: { find: () => ({ selectedSlot: 0 }) } },
    player_wallet: { identity: { find: () => ({ balanceBronze: 0n }) } },
    player_container_cell: { id: { find: (id: string) => cells.get(id) ?? null } },
    world_placeable: { id: { find: () => ({ id: 9n, kind: 'anvil' }) } },
    world_clock: { id: { find: () => ({ authorityTick: 10n }) } },
  } };
  const anvil = { id: 9n, kind: 'anvil' };
  const dependencies = { ...sim, ...playerCellDependencies, SenderError: Error, createBehaviourEffectWriter, rejectingBehaviourEffectAdapters,
    U64_MAX: (1n << 64n) - 1n, contentRegistry: () => registry, hasContents: () => false,
    hotbarAndBackpackCells: () => [...cells.values()], putInventoryCell: put, writeInventorySlot: put, updateEquippedForIdentity: () => {},
    placeableObjectDefinition: () => ({ components: { identity: { tags: ['station.anvil'] } } }), placeableAtFacingTile: () => anvil,
    recordPlayerStatistic: (_ctx: unknown, _identity: unknown, kind: string, amount: bigint) => { statistics.push({ kind, amount }); writes += 1; },
  };
  const writer = new Function(...Object.keys(dependencies), javascript)(...Object.values(dependencies));
  return { statistics, writes: () => writes, left: () => cells.get('owner:hotbar:0')!.durability,
    bag: () => Object.fromEntries([...cells.values()].filter(row => row.container === 'backpack' && row.quantity > 0).map(row => [row.itemKind, row.quantity])),
    apply: (effects = batch) => applyBehaviourEffects(effects, writer(ctx, { kind: 'placeable', ref: { entityType: 'object', id: '9', definitionId: 'object:anvil' } }, true)) };
}

describe('a repair at the anvil', () => {
  it('takes the worn share of the materials, no money, and makes the tool whole', () => {
    const f = fixture(750, [['silver_bar', 5], ['stick', 5]]); f.apply();
    expect(f.left()).toBe(1500); expect(f.bag()).toEqual({ silver_bar: 3, stick: 4 });
    expect(f.statistics).toEqual([{ kind: 'durability_restored', amount: 750n }, { kind: 'tools_repaired', amount: 1n }]);
  });
  it('takes everything for a broken tool, from more than one slot', () => {
    const f = fixture(0, [['silver_bar', 1], ['stick', 2], ['silver_bar', 2]]); f.apply();
    expect(f.left()).toBe(1500); expect(f.bag()).toEqual({});
  });
  it('changes nothing when one material is short or the tool is whole', () => {
    const short = fixture(0, [['silver_bar', 3], ['stick', 1]]);
    expect(() => short.apply()).toThrow('anvil_material_missing'); expect(short.writes()).toBe(0);
    const whole = fixture(1500, [['silver_bar', 3], ['stick', 2]]);
    expect(() => whole.apply()).toThrow('tool_not_damaged'); expect(whole.writes()).toBe(0);
  });
  it('refuses a script that takes something of its own besides', () => {
    const f = fixture(750, [['silver_bar', 5], ['stick', 5]]);
    expect(() => f.apply([{ consumeItem: { kind: 'stick', count: 1 } }, ...batch])).toThrow('behaviour_repair_batch_incomplete'); expect(f.writes()).toBe(0);
  });
});
