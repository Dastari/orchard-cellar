import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { leadsTo, type BalanceContentDefinition, type ContentRegistry } from '@orchard/sim';
import { alice, registry, storageWorld } from './storage-world.fixture.js';
import * as book from './known-recipes.js';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

/** Discovery by hand (wiki: Decisions/Craft-D7), through the real reducers. */
const always = (first: number, later: number): ContentRegistry => ({ ...registry, balances: new Map([...registry.balances,
  ...([['first', first], ['later', later]] as const).map(([when, value]) => { const id = `balance:trade_discovery_${when}_per_mille` as const; return [id, { ...registry.balances.get(id)!, value } as BalanceContentDefinition] as const; })]) });
const WOOD = { itemKind: 'plank', quantity: 40 }, STICK = { itemKind: 'stick', quantity: 40 };
/** Alice with the goods of a wooden pickaxe laid out several times over. */
function atTheGrid(content: ContentRegistry) {
  const w = storageWorld({ content });
  for (const index of [0, 1, 2]) w.give(alice, 'crafting', index, WOOD);
  for (const index of [4, 7]) w.give(alice, 'crafting', index, STICK);
  return { ...w, make: () => w.call(alice, 'makeFromBag', content, registry.compiled.recipes['pickaxe']!, 1) };
}
const learned = (w: Pick<ReturnType<typeof storageWorld>, 'db'>) => w.db.player_known_recipe.all().map(({ recipeId, sourceKind }) => [recipeId, sourceKind]);

describe('discovery by hand', () => {
  it('still makes the piece if a returned recipe already has a record but is missing from the book', () => {
    const hidden = vi.spyOn(book, 'recipeBookShows').mockReturnValue(false);
    try {
      const w = atTheGrid(always(1000, 0)), known = w.db.player_known_recipe;
      for (const recipeId of leadsTo(registry, 'pickaxe')) known.insert({
        id: `${alice.toHexString()}:${recipeId}`, identity: alice, recipeId, learnedAtTick: 1n, sourceKind: 'book',
      });
      const before = known.all();
      w.call(alice, 'craftInventoryRecipe', { recipeId: 'pickaxe', craftAll: false });
      expect(hidden).toHaveBeenCalled();
      expect(w.db.inventory_cursor.all()).toMatchObject([{ itemKind: 'pickaxe', quantity: 1 }]);
      expect(known.all()).toEqual(before);
    } finally { hidden.mockRestore(); }
  });
  it('teaches something of the same family for a piece taken from the nine places, and says how it was learned', () => {
    const w = atTheGrid(always(1000, 0)); w.call(alice, 'craftInventoryRecipe', { recipeId: 'pickaxe', craftAll: false });
    const [[id, how], ...more] = learned(w) as [[string, string]];
    expect(more).toEqual([]); expect(leadsTo(registry, 'pickaxe')).toContain(id); expect(how).toBe('discovery');
  });
  it('teaches for a press of Make too', () => {
    const w = atTheGrid(always(1000, 0)); w.make();
    expect(learned(w)).toHaveLength(1);
  });
  it('takes a whole stack at one press as one try', () => {
    const w = atTheGrid(always(1000, 1000)); w.call(alice, 'craftInventoryRecipe', { recipeId: 'pickaxe', craftAll: true });
    expect(w.count()['pickaxe']).toBeGreaterThan(1); expect(learned(w)).toHaveLength(1);
  });
  it('has another chance for the first piece of a kind than for later ones', () => {
    const w = atTheGrid(always(0, 1000)); w.make(); expect(learned(w)).toEqual([]);
    w.statistics['items_crafted:pickaxe'] = 1n; w.make(); expect(learned(w)).toHaveLength(1);
  });
  it('never teaches what one knows, and stops when nothing is left', () => {
    const w = atTheGrid(always(1000, 1000)), all = leadsTo(registry, 'pickaxe');
    for (let turn = 0; turn < all.length + 3; turn += 1) { w.statistics['crafting_actions:'] = BigInt(turn); w.make(); }
    expect(learned(w).map(([id]) => id).sort()).toEqual([...all].sort());
  });
  it('teaches nothing for a piece that was refused', () => {
    const w = atTheGrid(always(1000, 1000)); w.hold(alice, { itemKind: 'stone', quantity: 1 });
    expect(() => w.call(alice, 'craftInventoryRecipe', { recipeId: 'pickaxe', craftAll: false })).toThrow('recipe_output_blocked'); expect(learned(w)).toEqual([]);
  });
  it('is asked only by the presses of a hand: not by a bench that works while one waits, and by no machine', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(source.match(/\bdiscover\(/gu)).toHaveLength(1); expect(source.match(/\brecordMadeByHand\(/gu)).toHaveLength(3);
    expect(source).toContain('credit: (ctx, recipe, pieces, quantity) => { recordCrafted(');
  });
});
