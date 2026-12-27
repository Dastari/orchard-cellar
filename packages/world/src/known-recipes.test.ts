import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { recipeBookShows } from './known-recipes.js';

const registry = bootstrapContentRegistry(), identity = { toHexString: () => 'a1' };
const shows = (recipeId: string, machineKinds: readonly string[] | null, learned: readonly string[] = []) => recipeBookShows({
  player_known_recipe: { id: { find: (id: string) => learned.some((each) => `a1:${each}` === id) ? {} : null } },
  player_industry: { identity: { find: () => machineKinds === null ? null : { machineKinds } } },
} as never, identity as never, registry, recipeId);

it('shows the ordinary recipes of a trade after its first piece, and what was learned in any case', () => {
  expect(shows('leather_cap', null)).toBe(false);
  expect(shows('leather_cap', ['crusher'])).toBe(false);
  expect(shows('leather_cap', ['made:backpack'])).toBe(true);
  expect(shows('linen_tunic', ['made:backpack'])).toBe(false);
  expect(shows('linen_tunic', null, ['linen_tunic'])).toBe(true);
});

it('keeps fine goods and plans hidden, however much somebody has made', () => {
  const all = [...registry.recipes.values()].map(({ output }) => `made:${output.item.slice('item:'.length)}`);
  expect(shows('raven_hood', all)).toBe(false);
  expect(shows('hearth_common_sword', all)).toBe(false);
  expect(shows('no_such_recipe', all)).toBe(false);
});

it('is asked before goods are laid on the grid', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), start = source.indexOf('export const fillCraftingRecipe');
  const reducer = source.slice(start, source.indexOf('\n);', start));
  expect(reducer).toContain('const registry = makerRegistry(ctx)');
  expect(reducer.indexOf('if (!recipeBookShows(ctx.db, ctx.sender, registry, recipeId))')).toBeGreaterThan(0);
  expect(reducer.indexOf('recipeBookShows(')).toBeLessThan(reducer.indexOf('loadPlayerInventory('));
});

it('is asked before the workbench or the hands make something straight from the bag', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), start = source.indexOf('export const makeAtStation');
  const reducer = source.slice(start, source.indexOf('\n);', start));
  const asked = reducer.indexOf('if (recipeAtGrid(recipe.station) && !recipeBookShows(ctx.db, ctx.sender, registry, recipeId))');
  expect(asked).toBeGreaterThan(0);
  expect(asked).toBeLessThan(reducer.indexOf('makeFromBag('));
});
