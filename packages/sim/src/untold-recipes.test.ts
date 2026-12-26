import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, parseRecipeDefinition, runtimeRecipeDefinition, runtimeRecipeMatchesGrid, untoldRecipeAt, untoldRecipeProblems, withRecipes } from './index.js';

// The recipes here are made up. A real one stands only on the private wiki.
const registry = bootstrapContentRegistry(), made = (changes: object = {}) => parseRecipeDefinition({
  id: 'recipe:sample_untold', kind: 'recipe', schemaVersion: 1, output: { item: 'item:torch', count: 1 }, recipeKind: 'shaped',
  pattern: [['item:fiber', null, 'item:fiber'], [null, 'item:stone', null]], ...changes });
const grid = (...kinds: readonly (string | null)[]) => ({ id: 'crafting', capacity: 9, slots: Array.from({ length: 9 }, (_, at) => kinds[at] ? { itemKind: kinds[at], quantity: 3 } : null) });
const right = grid('fiber', null, 'fiber', null, 'stone');

describe('recipes told to nobody', () => {
  it('answers only the right goods in the right places', () => {
    expect(untoldRecipeAt([made()], right)?.id).toBe('recipe:sample_untold');
    for (const wrong of [grid(), grid('fiber', null, 'fiber'), grid('fiber', 'stone', 'fiber'), grid('fiber', null, 'fiber', null, 'stone', 'stick')]) expect(untoldRecipeAt([made()], wrong)).toBeNull();
    expect(untoldRecipeAt([made({ retired: true })], right)).toBeNull();
  });
  it('is an ordinary recipe for whoever found it, and changes nothing for the rest', () => {
    const own = withRecipes(registry, [made()]);
    expect(runtimeRecipeMatchesGrid(own, right, 'sample_untold')).toBe(true); expect(runtimeRecipeDefinition(own, 'sample_untold')!.output).toEqual({ itemKind: 'torch', quantity: 1 });
    expect(runtimeRecipeDefinition(registry, 'sample_untold')).toBeNull(); expect(withRecipes(registry, [])).toBe(registry);
    expect(Object.keys(own.compiled.recipes)).toHaveLength(Object.keys(registry.compiled.recipes).length + 1);
  });
  it('never takes the place of a recipe of the content', () => {
    expect(withRecipes(registry, [made({ id: 'recipe:pickaxe' })])).toBe(registry);
  });
  it('says what is wrong with a list and never names a recipe', () => {
    expect(untoldRecipeProblems(registry, [made()])).toEqual([]);
    const wrong = [made({ id: 'recipe:pickaxe' }), made({ output: { item: 'item:no_such_thing', count: 1 } }), made({ id: 'recipe:b', pattern: [['item:fiber'], ['item:stick']] }),
      made({ id: 'recipe:c', unlockHint: { book: 'item:marlow_book' } }), made({ id: 'recipe:d', workSeconds: 3, stationRequirement: { objectTag: 'station.workbench' } }), made({ id: 'recipe:e', pattern: [['item:fiber', 'item:fiber', 'item:fiber', 'item:fiber']] })];
    const found = untoldRecipeProblems(registry, wrong);
    expect(found.map((words) => words[0])).toEqual(['1', '2', '3', '4', '5', '6']); expect(found.join()).not.toMatch(/pickaxe|no_such|recipe:/u);
  });
});
