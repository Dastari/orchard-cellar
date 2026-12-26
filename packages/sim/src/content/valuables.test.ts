import { describe, expect, it } from 'vitest';
import { supplyGraph } from '../living/supply.js';
import { bootstrapContentRegistry } from './bootstrap-registry.js';

const registry = bootstrapContentRegistry();
const valuables = [...registry.items.values()].filter((item) => item.tags.includes('item.valuable'));

/** Fine things without a recipe: they are works of one hand. */
const FOUND_ONLY = ['item:harbour_seal', 'item:jade_owl', 'item:marble_bust'];

describe('valuables', () => {
  it('are things of worth that no shop sells and that wear a picture of their own', () => {
    expect(valuables).toHaveLength(24);
    for (const item of valuables) {
      expect(item.economy.buy, item.id).toBeNull();
      expect(item.economy.sell, item.id).toBeGreaterThan(0);
      expect(item.icon, item.id).toEqual({ asset: `icon_valuable_${item.id.slice('item:'.length)}` });
    }
  });

  it('can be made by hand, but for the three that are only found', () => {
    const made = new Set([...registry.recipes.values()].map((recipe) => recipe.output.item));
    const found = new Set([...registry.loots.values()].flatMap((loot) => loot.groups.flatMap((group) => group.entries.flatMap(({ target }) => 'item' in target ? [target.item] : []))));
    expect(valuables.map((item) => item.id).filter((id) => !made.has(id)).sort()).toEqual(FOUND_ONLY);
    for (const item of valuables) {
      expect(item.tags.includes('item.crafted'), item.id).toBe(made.has(item.id));
      // The supply plan of the village refuses an item with no source and no word about it.
      expect(item.tags.includes('material.pending_source'), item.id).toBe(!made.has(item.id) && !found.has(item.id));
    }
    expect(() => supplyGraph(registry)).not.toThrow();
  });
});
