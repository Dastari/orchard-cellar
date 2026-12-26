import { expect, it } from 'vitest';
import { bootstrapContentRegistry, runtimeRecipeDefinition } from '@orchard/sim';
import { FoundRecipes } from './found-recipes.js';
import type { LiveContentState } from './live-content.js';

// A made-up recipe: a real one stands only on the private wiki.
const row = { json: JSON.stringify({ id: 'recipe:sample_untold', kind: 'recipe', schemaVersion: 1, output: { item: 'item:torch', count: 1 }, recipeKind: 'shaped', pattern: [['item:fiber', null, 'item:fiber'], [null, 'item:stone', null]] }) };
const state = { status: 'ready', registry: bootstrapContentRegistry() } as LiveContentState;

it('adds what this character has found, and leaves the content alone while there is nothing', () => {
  const found = new FoundRecipes(); expect(found.over(state, [])).toBe(state);
  const own = found.over(state, [row]); expect(runtimeRecipeDefinition(own.registry, 'sample_untold')?.output.itemKind).toBe('torch'); expect(runtimeRecipeDefinition(state.registry, 'sample_untold')).toBeNull();
  expect(own.registry.contentHash).toBe(state.registry.contentHash);
  // Every frame asks, so the same rows give the same object; another character has none of it.
  expect(found.over(state, [{ ...row }])).toBe(own); expect(found.over({ ...state }, [row])).not.toBe(own); expect(found.over(state, [])).toBe(state);
});
