import { expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, recipesShownByTrades } from '@orchard/sim';
import { KnownRecipesMemo, type KnownRecipesSource } from './known-recipes.js';

const registry = bootstrapContentRegistry(), learned = [{ recipeId: 'backpack' }, { recipeId: 'leather_cap' }], nothing: readonly string[] = [];
const source = (changes: Partial<KnownRecipesSource> = {}): KnownRecipesSource => ({ registry, identity: 'a1', ready: true, knownRecipes: learned, record: nothing, ...changes });

it('shows what was learned and the ordinary recipes of a trade once it is begun, each one once', () => {
  const memo = new KnownRecipesMemo(vi.fn());
  expect(memo.read(source()).ids).toEqual(['backpack', 'leather_cap']);
  const begun = memo.read(source({ record: ['made:backpack'] }));
  expect(new Set(begun.ids)).toEqual(new Set(['backpack', 'leather_cap', ...recipesShownByTrades(registry, new Set(['backpack']))]));
  expect(begun.ids).toHaveLength(new Set(begun.ids).size); expect(begun.made.has('backpack')).toBe(true);
});

it('is worked out again only when something changed', () => {
  const memo = new KnownRecipesMemo(vi.fn()), record = ['made:backpack'], first = memo.read(source({ record }));
  expect(memo.read(source({ record }))).toBe(first);
  expect(memo.read(source({ record: ['made:backpack', 'made:string'] }))).not.toBe(first);
});

it('tells once when a trade begins, and never what was so before one came in', () => {
  const tell = vi.fn(), memo = new KnownRecipesMemo(tell), record = ['made:backpack'];
  memo.read(source({ ready: false })); memo.read(source({ record }));
  expect(tell).not.toHaveBeenCalled();
  const more = recipesShownByTrades(registry, new Set(['string'])).length;
  memo.read(source({ record: [...record, 'made:string'] }));
  expect(tell.mock.calls).toEqual([[`Tailoring: your recipe book shows ${more} more recipes`]]);
  memo.read(source({ record: [...record, 'made:string', 'made:linen_tunic'] }));
  memo.read(source({ identity: 'b2', record: ['made:chest'] }));
  expect(tell).toHaveBeenCalledOnce();
});
