import { describe, expect, it } from 'vitest';

import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { TRADES } from './content/definitions.js';
import { runtimeRecipeIdsUnlockedByBook } from './content/runtime.js';
import { plainTradeRecipe, recipeAtGrid, recipeShownByTrade, recipesShownByTrades, recipesToFind, recipeWayHints, recipeWays, tradesBegun } from './recipe-ways.js';
import { RECIPES_WITHOUT_A_WAY } from './recipe-ways.open.js';

const registry = bootstrapContentRegistry(), ways = recipeWays(registry);
const qualityOf = (id: string) => registry.items.get(registry.recipes.get(`recipe:${id}`)!.output.item)!.quality;

describe('ways to learn a recipe', () => {
  it('leaves no recipe without a way, but for the open ones, and their list only gets shorter', () => {
    const none = [...ways].flatMap(([id, found]) => found.length === 0 ? [id.slice('recipe:'.length)] : []).sort();
    // A new recipe needs a way: a trade, a book somebody sells, a quest. Never add it to the list of the open ones.
    expect(none.filter((id) => !RECIPES_WITHOUT_A_WAY.includes(id))).toEqual([]);
    // A recipe that got a way leaves the list.
    expect(RECIPES_WITHOUT_A_WAY.filter((id) => !none.includes(id))).toEqual([]);
    expect(RECIPES_WITHOUT_A_WAY.length).toBeLessThanOrEqual(8);
  });

  it('never names a book that does not teach the recipe', () => {
    const wrong = [...registry.recipes.values()].filter(({ id, unlockHint }) => unlockHint !== undefined
      && !runtimeRecipeIdsUnlockedByBook(registry, unlockHint.book.slice('item:'.length)).includes(id.slice('recipe:'.length)));
    expect(wrong.map(({ id }) => id)).toEqual([]);
  });

  it('counts a book only when somebody can get it', () => {
    const shops = new Map([...registry.shops].map(([id, shop]) => [id, { ...shop, offers: shop.offers.filter(({ item }) => item !== 'item:tent_plans') }]));
    const [tent] = runtimeRecipeIdsUnlockedByBook(registry, 'tent_plans');
    expect(ways.get(`recipe:${tent}`)).toContain('book');
    expect(recipeWays({ ...registry, shops }).get(`recipe:${tent}`)).not.toContain('book');
  });

  it('knows the recipes that are earned: orders, seals and the Delve', () => {
    expect(ways.get('recipe:pantry_lunch')).toEqual(['orders']);
    expect(ways.get('recipe:hearth_legendary_sword')).toEqual(['seals']);
    expect(ways.get('recipe:delver_memorial_planter')).toEqual(['delve']);
  });
});

describe('what the workbench shows of a trade', () => {
  it('shows nothing before the first piece, and one trade never opens another', () => {
    expect(recipesShownByTrades(registry, new Set())).toEqual([]);
    expect(recipeShownByTrade(registry, 'leather_cap', new Set())).toBe(false);
    expect(tradesBegun(registry, new Set(['backpack']))).toEqual(['leather']);
    expect(recipeShownByTrade(registry, 'leather_cap', new Set(['backpack']))).toBe(true);
    expect(recipeShownByTrade(registry, 'linen_tunic', new Set(['backpack']))).toBe(false);
  });

  it('shows the ordinary goods only: never a plan, never anything finer than common', () => {
    const everything = new Set([...registry.recipes.values()].map(({ output }) => output.item.slice('item:'.length)));
    const shown = recipesShownByTrades(registry, everything);
    expect(shown.length).toBeGreaterThan(90);
    for (const id of shown) {
      expect(registry.recipes.get(`recipe:${id}`)!.requiresKnowledge, id).not.toBe(true);
      expect(qualityOf(id), id).toBe('common');
    }
    expect(plainTradeRecipe(registry, 'raven_hood')).toBe(false);
    expect(plainTradeRecipe(registry, 'hearth_common_sword')).toBe(false);
  });

  it('lets everybody begin each trade: a piece of it is in a book or on a bench that lists it', () => {
    for (const trade of TRADES) {
      const first = [...registry.recipes.values()].filter((recipe) => recipe.trade === trade && recipe.retired !== true && recipe.tradeRanks === undefined
        && ways.get(recipe.id)!.some((way) => way === 'start' || way === 'book' || way === 'bench'));
      expect(first.length, trade).toBeGreaterThan(0);
    }
  });
});

describe('what the workbench may show as something still to find', () => {
  const made = new Set(['backpack']), found = recipesToFind(registry, made, new Set());

  it('names only goods of a trade one has begun, made in the nine places, and never what one knows', () => {
    expect(recipesToFind(registry, new Set(), new Set())).toEqual([]);
    expect(found.length).toBeGreaterThan(0);
    for (const id of found) {
      const recipe = registry.compiled.recipes[id]!;
      expect(tradesBegun(registry, made)).toContain(recipe.trade);
      expect(recipeAtGrid(recipe.station)).toBe(true);
    }
    expect(recipesToFind(registry, made, new Set(found.slice(1)))).toEqual(found.slice(0, 1));
  });

  it('never names a recipe nobody can find', () => {
    // Of somebody who has begun every trade, so that there are recipes without a way among them.
    const all = new Set([...registry.recipes.values()].map(({ output }) => output.item.slice('item:'.length))), named = recipesToFind(registry, all, new Set());
    expect(named.filter((id) => ways.get(`recipe:${id}`)!.length === 0)).toEqual([]);
    const lost = RECIPES_WITHOUT_A_WAY.filter((id) => { const recipe = registry.compiled.recipes[id]; return recipe?.trade !== undefined && recipeAtGrid(recipe.station); });
    expect(lost.length).toBeGreaterThan(0);
    expect(named.filter((id) => lost.includes(id))).toEqual([]);
  });

  it('gives a hint for a way that has one, and names the book with its seller', () => {
    expect(recipeWayHints(registry, 'pantry_lunch')).toEqual(['Fill orders from the village board.']);
    const [tent] = runtimeRecipeIdsUnlockedByBook(registry, 'tent_plans');
    expect(recipeWayHints(registry, tent!)[0]).toMatch(/^Read .+, sold by .+\.$/);
    // A drawing: which chest may hold it, and the sea.
    expect(recipeWayHints(registry, 'travellers_pack')).toEqual(expect.arrayContaining(['A drawing of it may lie in the Old Camp Chest.', 'Whoever makes similar things by hand may work it out.']));
    expect(recipeWayHints(registry, 'wader_boots')).toEqual(expect.arrayContaining(['A drawing of it may drift in the open sea.', 'Whoever makes similar things by hand may work it out.']));
    expect(recipeWayHints(registry, 'no_such_recipe')).toEqual([]);
  });
});
