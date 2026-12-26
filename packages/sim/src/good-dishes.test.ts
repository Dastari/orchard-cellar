import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { catchBonusModifiers } from './fishing.js';
import { hungerCostAfterMeal } from './food.js';
import { supplyGraph, traceSupply } from './living/supply.js';
import { resolveModifierTarget, type Modifier } from './modifiers.js';
import { recipeIngredientStacks } from './recipes.js';
import { benchRecipes } from './trades.js';

const registry = bootstrapContentRegistry();
const DISHES = ['cranberry_rice', 'date_cake', 'fish_pie', 'fruit_tart', 'hearty_stew', 'meat_pie', 'omelette', 'saffron_rice', 'vegetable_pie'];
const modifiers = (...effects: string[]): Modifier[] => effects.flatMap((id) => [...registry.effects.get(`effect:${id}`)!.modifiers]);

describe('good dishes', () => {
  it('are baked at the Bread Oven, each from something no shop sells', () => {
    // Plain bread is no dish: both shops of the village sell what it needs, and it earns nothing.
    const recipes = benchRecipes(registry, 'oven').filter(({ output }) => output.itemKind !== 'bread');
    expect(recipes.map(({ output }) => output.itemKind).sort()).toEqual(DISHES);
    for (const recipe of recipes) {
      expect(recipeIngredientStacks(recipe).filter(({ itemKind }) => registry.items.get(`item:${itemKind}`)!.economy.buy === null).length, recipe.id).toBeGreaterThan(1);
    }
  });

  it('need nothing that nobody can get', () => {
    const graph = supplyGraph(registry);
    for (const kind of ['bread_oven', ...DISHES]) {
      const missing = traceSupply(graph, `item:${kind}`).items.filter((item) => item.disposition === 'pending-source').map(({ id }) => id);
      expect(missing, kind).toEqual([]);
    }
  });

  it('are one meal for an hour, and can be eaten when nobody is hungry', () => {
    for (const kind of DISHES) {
      expect(registry.effects.get(`effect:${kind}`)).toMatchObject({ course: 'meal', durationTicks: 72_000 });
      expect(registry.items.get(`item:${kind}`)!.onUse!.flatMap(({ effects }) => effects).some((step) => 'fail' in step), kind).toBe(false);
    }
  });

  it('do not add up with a drink that helps the same thing: the stronger one counts', () => {
    expect(resolveModifierTarget('maxHealth', 10_000, modifiers('hearty_stew'))).toBe(10_800);
    expect(resolveModifierTarget('maxHealth', 10_000, modifiers('hearty_stew', 'peach_wine'))).toBe(10_800);
    expect(resolveModifierTarget('maxHealth', 10_000, modifiers('hearty_stew', 'select_peach_wine'))).toBe(11_200);
    expect(resolveModifierTarget('manaRegen', 1_000, modifiers('fruit_tart', 'fine_grape_wine'))).toBe(1_100);
  });

  it('take a fifth off the hunger of large and of very small efforts', () => {
    const spent = (amount: number, eaten: readonly Modifier[]) => {
      let sum = 0; for (let tick = 0n; tick < 1_000n; tick += 1n) sum += hungerCostAfterMeal(amount, eaten, tick); return sum;
    };
    expect(spent(1, [])).toBe(1_000); expect(spent(20, [])).toBe(20_000);
    expect(spent(1, modifiers('vegetable_pie'))).toBe(800); expect(spent(35, modifiers('vegetable_pie'))).toBe(28_000);
  });

  it('help a fisher only with the catch', () => {
    expect(catchBonusModifiers(modifiers('hearty_stew'))).toEqual([]);
    expect(resolveModifierTarget('checkBonus', 0, catchBonusModifiers(modifiers('fish_pie')))).toBe(2);
    expect(resolveModifierTarget('checkBonus', 0, modifiers('fish_pie'))).toBe(0);
  });
});
