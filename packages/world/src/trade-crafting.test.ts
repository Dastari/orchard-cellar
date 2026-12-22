import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, type CarriedContainers, type ItemStack } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));
import { creditCrafted, makePieces } from './trade-crafting.js';

const registry = bootstrapContentRegistry(), sword = registry.compiled.recipes['arming_sword']!, each = BigInt(sword.experience!);
const smith = new Identity(7n);
const carried = (...goods: readonly ItemStack[]): CarriedContainers => ({
  hotbar: { id: 'hotbar', capacity: 10, slots: Array.from({ length: 10 }, () => null) },
  backpack: { id: 'backpack', capacity: 8, slots: Array.from({ length: 8 }, (_, index) => goods[index] ?? null) },
});
const swords = ({ hotbar, backpack }: CarriedContainers) => [...hotbar.slots, ...backpack.slots].filter((stack) => stack?.itemKind === 'arming_sword').length;

/** The one row the module keeps, and the experience it hands out. */
function world(machineKinds?: string[]) {
  type Row = { identity: Identity; machineKinds: string[]; boostTick: bigint | undefined };
  let row: Row | null = machineKinds === undefined ? null : { identity: smith, machineKinds, boostTick: 5n };
  const save = (next: Row) => { row = next; };
  const earned: bigint[] = [];
  const ctx = { db: { player_industry: { identity: { find: () => row, update: save }, insert: save } } } as unknown as WorldReducerContext;
  const deps = { grantSkillExperience: (_ctx: WorldReducerContext, _identity: unknown, track: string, amount: bigint) => { expect(track).toBe('explorer'); earned.push(amount); } };
  return { earned, get row() { return row; }, credit: (recipe = sword, pieces = 1) => creditCrafted(deps, ctx, smith, recipe, pieces) };
}

describe('making pieces at a trade bench', () => {
  const goods = () => carried({ itemKind: 'iron_bar', quantity: 7 }, { itemKind: 'leather', quantity: 9 }, { itemKind: 'stick', quantity: 9 });
  it('makes as many as asked, and stops when the goods run out', () => {
    expect(makePieces(registry, goods(), sword, 1).pieces).toBe(1);
    const made = makePieces(registry, goods(), sword, 99);
    expect(made.pieces).toBe(2);
    expect(swords(made.containers)).toBe(2);
  });
  it('refuses when not even one can be made, and a silly number', () => {
    expect(() => makePieces(registry, carried(), sword, 1)).toThrow('recipe_inputs_missing');
    expect(() => makePieces(registry, goods(), sword, 0)).toThrow('invalid_quantity');
    expect(() => makePieces(registry, goods(), sword, 100)).toThrow('invalid_quantity');
  });
});

describe('Journeyman experience', () => {
  it('counts a first piece five times, once', () => {
    const w = world();
    w.credit(); w.credit(); w.credit(sword, 2);
    expect(w.earned).toEqual([each * 5n, each, each * 2n]);
    expect(w.row?.machineKinds).toEqual(['made:arming_sword']);
  });
  it('leaves the record of first machines and the boost alone', () => {
    const w = world(['press']);
    w.credit();
    expect(w.row).toMatchObject({ machineKinds: ['press', 'made:arming_sword'], boostTick: 5n });
  });
  it('gives nothing for a recipe without experience', () => {
    const w = world();
    w.credit(registry.compiled.recipes['chest']!);
    expect(w.earned).toEqual([]); expect(w.row).toBeNull();
  });
});
