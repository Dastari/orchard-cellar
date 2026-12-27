import { describe, expect, it } from 'vitest';

import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import wood from '../../assets/content/tall-wood.json' with { type: 'json' };
import moor from '../../assets/content/high-moor.json' with { type: 'json' };
import { TRADES, parseContentDefinition } from './content/definitions.js';
import { runtimeRecipeIdsUnlockedByBook } from './content/runtime.js';
import { plainTradeRecipe, recipeAtGrid, recipeShownByTrade, recipesShownByTrades, recipesToFind, recipeWayHints, recipeWays, tradesBegun } from './recipe-ways.js';
import { LANDMARK_PATTERNS, TROPHIES } from './recipe-sources.js';

const registry = bootstrapContentRegistry(), ways = recipeWays(registry);
const qualityOf = (id: string) => registry.items.get(registry.recipes.get(`recipe:${id}`)!.output.item)!.quality;

describe('ways to learn a recipe', () => {
  it('has a source for every recipe, including those waiting for the northern lands', () => {
    // The packet is offline. Check its actual places and the bosses that drop the trophy materials.
    // These sources must never be added to live hints before the land and encounters are loaded.
    const northern = new Set<string>();
    for (const row of [...wood, ...moor]) {
      if (row.kind !== 'place') continue;
      const place = parseContentDefinition('place', row);
      if (place.kind !== 'place' || place.retired || place.space !== 'space:northern_lands') continue;
      const pattern = LANDMARK_PATTERNS[place.id.slice('place:'.length)];
      if (pattern) northern.add('recipe:' + pattern);
    }
    for (const [enemy, pattern] of Object.entries(TROPHIES)) {
      const boss = registry.enemies.get('enemy:' + enemy), recipe = registry.recipes.get('recipe:' + pattern);
      if (!boss || boss.retired || boss.rank !== 'boss' || recipe?.recipeKind !== 'shaped') continue;
      if (boss.drops?.some(drop => drop.minimum > 0 && drop.chanceBasisPoints === 10000 && recipe.pattern.flat().includes(drop.item))) northern.add(recipe.id);
    }
    for (const recipe of registry.recipes.values()) {
      if (recipe.retired) continue;
      const sourced = Boolean(ways.get(recipe.id)?.length) || northern.has(recipe.id);
      expect(sourced, 'Give each new recipe a reachable source. Add a lesson, a sold book, a drawing or another route checked by recipeWays.').toBe(true);
    }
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
    const all = new Set([...registry.recipes.values()].map(({ output }) => output.item.slice('item:'.length))), named = recipesToFind(registry, all, new Set());
    expect(named.filter((id) => ways.get(`recipe:${id}`)!.length === 0)).toEqual([]);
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
