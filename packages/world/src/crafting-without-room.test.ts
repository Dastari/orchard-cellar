import { describe, expect, it, vi } from 'vitest';
import type { RecipeDefinition } from '@orchard/sim';
import { runtimeMaxStack } from '@orchard/sim';
import { alice, registry, storageWorld, type Stack } from './storage-world.fixture.js';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

/** Making something while the hot bar, the backpack and a pouch are full: a piece without room is not made, and then
 * nothing at all has changed. The real reducers run here, and every stack anybody has is counted before and after. */
const most = (itemKind: string) => runtimeMaxStack(registry, itemKind)!, full = (itemKind: string): Stack => ({ itemKind, quantity: most(itemKind) });
const HOTBAR = 10, BACKPACK = 8;
/** Alice with a full quiver in the backpack, stones in every other place but `free` ones, and `laid` in the nine places. */
function packed(laid: readonly Stack[], instead: Readonly<Record<number, Stack | null>> = {}) {
  const w = storageWorld();
  for (let index = 0; index < HOTBAR; index += 1) w.give(alice, 'hotbar', index, full('stone'));
  w.give(alice, 'backpack', 0, w.filled('quiver_hunter', 900n, [full('arrow')]));
  for (let index = 1; index < BACKPACK; index += 1) { const stack = instead[index] === undefined ? full('stone') : instead[index]; if (stack) w.give(alice, 'backpack', index, stack); }
  laid.forEach((stack, index) => w.give(alice, 'crafting', index, stack));
  return w;
}
const recipe = (inputs: Readonly<Record<string, number>>, itemKind: string, quantity = 1): RecipeDefinition =>
  ({ ...registry.compiled.recipes['planks']!, kind: 'shapeless', inputs, output: { itemKind, quantity } }) as RecipeDefinition;
const PACK = recipe({ arrow: 3 }, 'backpack');
/** Runs it, expects the refusal, and that not one row was touched on the way: without a transaction it would hold too. */
function refused(w: ReturnType<typeof packed>, name: string, ...input: unknown[]) {
  const before = w.goods(); w.log.done = 0;
  expect(() => w.call(alice, name, ...input)).toThrow('recipe_output_blocked');
  expect([w.goods(), w.faults(), w.log.done]).toEqual([before, [], 0]);
}

describe('making from the bag without room', () => {
  it('makes nothing and takes nothing, neither from the pouch nor from the nine places', () => {
    expect(most('backpack')).toBe(1);
    const w = packed([{ itemKind: 'arrow', quantity: 6 }]);
    refused(w, 'makeFromBag', registry, PACK, 1); refused(w, 'makeFromBag', registry, PACK, 5);
  });

  it('makes as many as there is room for, and takes the goods of those only', () => {
    const w = packed([{ itemKind: 'arrow', quantity: 6 }], { 3: null, 5: null }), before = w.count();
    w.call(alice, 'makeFromBag', registry, PACK, 5);
    expect([w.count(), w.faults()]).toEqual([Object.fromEntries(Object.entries({ ...before, arrow: before['arrow']! - 6, backpack: 2 }).sort()), []]);
    refused(w, 'makeFromBag', registry, PACK, 1);
  });

  it('puts the piece where its last goods lay', () => {
    const w = packed([], { 4: { itemKind: 'arrow', quantity: 3 } }), before = w.count();
    w.call(alice, 'makeFromBag', registry, PACK, 1);
    expect([w.count(), w.faults()]).toEqual([Object.fromEntries(Object.entries({ ...before, arrow: before['arrow']! - 3, backpack: 1 }).sort()), []]);
  });

  it('does not make a part of a piece that comes four at a time', () => {
    refused(packed([], { 4: { itemKind: 'plank', quantity: most('plank') - 2 } }), 'makeFromBag', registry, recipe({ arrow: 3 }, 'plank', 4), 1);
  });
});

describe('making from the nine places without room', () => {
  const WOOD = [{ itemKind: 'wood', quantity: 5 }];
  it('makes nothing and takes nothing when everything is asked for at once', () => {
    refused(packed(WOOD), 'craftInventoryRecipe', { recipeId: 'planks', craftAll: true });
    refused(packed(WOOD, { 4: { itemKind: 'plank', quantity: most('plank') - 2 } }), 'craftInventoryRecipe', { recipeId: 'planks', craftAll: true });
  });

  it('stops at the last whole piece that finds room', () => {
    const w = packed(WOOD, { 4: { itemKind: 'plank', quantity: most('plank') - 6 } }), before = w.count();
    w.call(alice, 'craftInventoryRecipe', { recipeId: 'planks', craftAll: true });
    expect([w.count(), w.faults()]).toEqual([{ ...before, plank: before['plank']! + 4, wood: 4 }, []]);
  });

  it('gives a single piece into the hand, and none into a hand that holds something else', () => {
    const w = packed(WOOD), before = w.count();
    w.call(alice, 'craftInventoryRecipe', { recipeId: 'planks', craftAll: false }); w.call(alice, 'craftInventoryRecipe', { recipeId: 'planks', craftAll: false });
    expect(w.count()).toEqual(Object.fromEntries(Object.entries({ ...before, plank: 8, wood: 3 }).sort()));
    const busy = packed(WOOD); busy.hold(alice, { itemKind: 'stick', quantity: 1 });
    refused(busy, 'craftInventoryRecipe', { recipeId: 'planks', craftAll: false });
  });

  it('keeps what finds no room when the window closes', () => {
    const w = packed([...WOOD, { itemKind: 'arrow', quantity: 6 }]), before = w.count();
    w.call(alice, 'closeCrafting');
    expect([w.count(), w.faults()]).toEqual([before, []]);
    expect([...w.db.inventory_overflow.all()].map(({ itemKind, quantity }) => [itemKind, quantity])).toEqual([['wood', 5], ['arrow', 6]]);
  });
});
