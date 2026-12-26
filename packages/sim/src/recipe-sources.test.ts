import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeMerchantOffers, runtimeRecipeBookSource, runtimeRecipeIdsUnlockedByBook } from './content/runtime.js';
import { drawingItemId } from './drawings.js';
import { CARRIERS, DELVE_NAMES, drawingNearby, drawingPlaces, LANDMARK_PATTERNS, SKILL_PATTERNS, TROPHIES } from './recipe-sources.js';
import { paperPresent, TOWN_PATTERNS } from './recipe-theft.js';
import { recipeWayHints, recipeWays } from './recipe-ways.js';
import { RECIPES_WITHOUT_A_WAY } from './recipe-ways.open.js';
import { clearingCosts, honestWorth, townLawOf } from './town-law.js';

const registry = bootstrapContentRegistry(), ways = recipeWays(registry);
const books = [...registry.items.values()].filter(item => item.tags.includes('trade.book'));

describe('the books of the trades', () => {
  it('charges the planned price for each edition and pays nothing back', () => {
    const prices = Object.fromEntries(books.map(book => [book.displayName, book.economy.buy]));
    expect(prices).toEqual({
      'First Things in Leather': 120, 'Good Leatherwork': 1100, 'Fine Leatherwork': 500,
      'First Things in Cloth': 200, 'Good Clothes': 850, 'Fine Clothes': 1750,
      'First Things in Wood': 200, 'Good Woodwork': 350, 'Fine Woodwork': 1100,
      'First Things in Metal': 150, 'Fine Smithing': 2100,
      'First Things in Silver and Stone': 120, 'Good Jewellery': 300, 'Fine Jewellery': 1450,
      'Things for House and Yard': 350, 'Sheds, Barns and Glasshouses': 250,
      'Mills, Presses and Machines': 650, 'Boats and Sails': 300, 'The Long Table': 150,
    });
    expect(books.reduce((sum, book) => sum + book.economy.buy!, 0)).toBe(11990);
    const taught = new Set<string>();
    for (const book of books) {
      expect(book.economy.sell).toBe(0);
      const kind = book.id.slice(5), pages = runtimeRecipeIdsUnlockedByBook(registry, kind);
      expect(pages.length).toBeGreaterThan(0);
      expect([...registry.npcs.values()].some(npc => npc.shop && runtimeMerchantOffers(registry, npc.shop.slice(5)).includes(kind)), kind).toBe(true);
      for (const id of pages) {
        expect(ways.get('recipe:' + id), id).toContain('book');
        expect(recipeWayHints(registry, id).some(hint => hint.startsWith('Read ' + book.displayName + ', sold by ')), id).toBe(true);
        expect(taught.has(id), id).toBe(false);
        taught.add(id);
      }
    }
    expect(taught.size).toBe(332);
    expect(recipeWayHints(registry, 'raven_hood')).toContain('Read Fine Clothes, sold by Ada.');
  });
});

describe('a hint is a real way', () => {
  it('gives a source for every find, and never suggests a closed place', () => {
    for (const [key, sources] of ways) {
      const id = key.slice(7), hints = recipeWayHints(registry, id);
      if (!sources.length) {
        expect(RECIPES_WITHOUT_A_WAY).toContain(id);
        expect(hints).toEqual([]);
      }
      if (sources.includes('book')) {
        const book = runtimeRecipeBookSource(registry, id)!;
        expect(runtimeRecipeIdsUnlockedByBook(registry, book.bookId.slice(5)), id).toContain(id);
        expect(hints.some(line => line.startsWith('Read ' + book.bookName)), id).toBe(true);
      }
      if (sources.includes('drawing')) expect(hints.some(line => /drawing|Delve/.test(line)), id).toBe(true);
      if (sources.includes('quest')) expect(hints, id).toContain('Somebody teaches it for a job done.');
      if (sources.includes('skill')) expect(hints.some(line => line.startsWith('Learn ')), id).toBe(true);
      if (sources.includes('theft')) expect(hints.some(line => line.startsWith('A drawing sometimes lies')), id).toBe(true);
    }
    for (const id of RECIPES_WITHOUT_A_WAY) expect(recipeWayHints(registry, id)).toEqual([]);
    expect(Object.keys(LANDMARK_PATTERNS)).toHaveLength(23);
    for (const spot of drawingPlaces(registry)) {
      expect(drawingNearby(registry, spot)).toEqual(spot);
      expect(recipeWayHints(registry, spot.recipe).join(' ')).toContain(spot.name);
    }
  });
  it('keeps fixed drawings and trophies out of random loot, with a single rare roll per pool', () => {
    const excluded = new Set([...Object.values(TROPHIES), ...Object.values(LANDMARK_PATTERNS)]);
    for (const table of registry.loots.values()) for (const group of table.groups) for (const { target } of group.entries) {
      if ('item' in target && target.recipe) expect(excluded.has(target.recipe.slice(7)), target.recipe).toBe(false);
    }
    for (const pool of [...Object.keys(CARRIERS), ...Object.keys(DELVE_NAMES).map(theme => 'delve_' + theme)]) {
      const groups = registry.loots.get('loot:drawing_' + pool)!.groups;
      expect(groups).toHaveLength(1);
      expect(groups[0]!.conditions).toMatchObject([{ rareRoll: pool.startsWith('delve_')
        ? { outOf: 1000, threshold: 50 } : { outOf: 1000, threshold: 5, perRank: 45 } }]);
    }
  });
  it('teaches the planned patterns on every successful ending and never on failure', () => {
    const taught = new Set<string>();
    let teachers = 0;
    for (const quest of registry.quests.values()) {
      const successes = [];
      for (const ending of quest.endings) {
        const recipes = (ending.effects ?? []).flatMap(effect => effect.kind === 'learnRecipe' ? [effect.recipe] : []);
        if (ending.outcome === 'success') successes.push(recipes);
        else expect(recipes).toEqual([]);
      }
      if (!successes.some(ids => ids.length > 0)) continue;
      teachers++;
      for (const ids of successes) expect(ids).toEqual(successes[0]);
      for (const id of successes[0]!) {
        expect(ways.get(id), id).toContain('quest');
        taught.add(id);
      }
    }
    expect(teachers).toBe(34);
    expect(taught.size).toBe(143);
  });
  it('points at skills that teach the pattern', () => {
    for (const ids of Object.values(SKILL_PATTERNS)) for (const id of ids) {
      const waysHere = ways.get('recipe:' + id)!;
      expect(waysHere, id).toContain('skill');
      expect(waysHere.length, id).toBeGreaterThan(1);
    }
  });
  it('keeps the four sale prices and gives shops no drawings they can sell back', () => {
    for (const [quality, price] of Object.entries({ common: 10, uncommon: 25, rare: 80, epic: 250 })) {
      const id = 'item:drawing_' + quality;
      expect(registry.items.get(id)!.economy).toMatchObject({ sell: price, buy: null });
      expect([...registry.shops.values()].some(shop => shop.offers.some(offer => offer.item === id))).toBe(false);
    }
  });
  it('puts one small paper on a surface every third day and charges more to clear it than a shop pays', () => {
    const law = townLawOf(registry)!, surfaces = new Map<string, string[]>();
    for (const [key, { recipes }] of Object.entries(TOWN_PATTERNS)) {
      const good = law.goods.find(entry => entry.id === key)!;
      expect(good.size).toBe('small');
      const surface = [good.space, good.x, good.y].join();
      surfaces.set(surface, [...surfaces.get(surface) ?? [], key]);
      const worth = honestWorth(registry, good.item);
      expect(clearingCosts(law, worth, key)).toBeGreaterThan(worth);
      for (const id of recipes) {
        const recipe = registry.recipes.get('recipe:' + id)!;
        expect(good.item, id).toBe(drawingItemId(registry.items.get(recipe.output.item)!.quality ?? 'common'));
      }
    }
    for (const ids of surfaces.values()) for (let day = 0; day < 18; day += 3) {
      expect([day, day + 1, day + 2].flatMap(d => ids.filter(id => paperPresent(id, d)))).toHaveLength(1);
    }
  });
});
