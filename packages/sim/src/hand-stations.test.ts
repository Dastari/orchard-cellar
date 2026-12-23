import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { recipeIngredientStacks } from './recipes.js';
import { benchRecipes } from './trades.js';

const registry = bootstrapContentRegistry();
/** Every station worked by hand, and what is made there. Its powered machine runs on the same tag. */
const STATIONS: Readonly<Record<string, readonly string[]>> = {
  saw: ['beam', 'cut_stone'],
};
const worth = (itemKind: string) => registry.items.get(`item:${itemKind}`)!.economy!;

describe('stations worked by hand', () => {
  it.each(Object.entries(STATIONS))('offers everything that is made at station.%s', (station, goods) => {
    expect(benchRecipes(registry, station).map(({ output }) => output.itemKind).sort()).toEqual([...goods].sort());
    const object = [...registry.objects.values()].find(({ components }) => components.identity?.tags.includes(`station.${station}`));
    expect(object?.components.frame?.ref).toBe('frame:bench');
    expect(registry.compiled.recipes[object!.id.slice('object:'.length)]?.station).toBe('workbench');
  });

  it('never sells for more than its goods, so no shop turns a station into money', () => {
    for (const station of Object.keys(STATIONS)) for (const recipe of benchRecipes(registry, station)) {
      const goods = recipeIngredientStacks(recipe).reduce((sum, { itemKind, quantity }) => {
        const { buy, sell } = worth(itemKind);
        return sum + (buy ?? sell ?? 0) * quantity;
      }, 0);
      expect((worth(recipe.output.itemKind).sell ?? 0) * recipe.output.quantity, recipe.id).toBeLessThanOrEqual(goods);
    }
  });
});
