import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { goesOnTheShelf, shelfOffers, shelfPrice } from './shop-shelf.js';

const registry = bootstrapContentRegistry();

describe('furniture sold to a shop', () => {
  it('goes on the shelf, unless the shop always sells it, and nothing else does', () => {
    expect(goesOnTheShelf(registry, 'general_tools', 'banner')).toBe(true);
    expect(goesOnTheShelf(registry, 'willow_furnisher', 'furniture_rustic_chair')).toBe(false);
    expect(goesOnTheShelf(registry, 'general_tools', 'furniture_rustic_chair')).toBe(true);
    for (const other of ['wood', 'silver_pickaxe', 'furniture_rustic_chair_plan', 'no_such_thing']) expect(goesOnTheShelf(registry, 'general_tools', other), other).toBe(false);
    expect(goesOnTheShelf(registry, 'no_such_shop', 'banner')).toBe(false);
  });

  it('never costs less than a shop pays for it', () => {
    for (const item of registry.items.values()) {
      const kind = item.id.slice('item:'.length);
      if (!goesOnTheShelf(registry, 'general_tools', kind)) continue;
      expect(shelfPrice(registry, kind)!, kind).toBeGreaterThan(item.economy.sell);
    }
    expect(shelfPrice(registry, 'banner')).toBe(registry.items.get('item:banner')!.economy.sell * 4);
    expect(shelfPrice(registry, 'furniture_rustic_chair')).toBe(registry.items.get('item:furniture_rustic_chair')!.economy.buy);
  });

  it('lists what stands there with its price, and skips what is gone or unknown', () => {
    expect(shelfOffers(registry, 'general_tools', [{ itemKind: 'coat_hook', quantity: 2 }, { itemKind: 'banner', quantity: 1 }, { itemKind: 'curtains', quantity: 0 }, { itemKind: 'old_name', quantity: 4 }])
      .map(({ itemKind, quantity }) => [itemKind, quantity])).toEqual([['banner', 1], ['coat_hook', 2]]);
  });

  it('keeps plans out of every sale', () => {
    // A plan pays nothing, so nobody sells one by accident either.
    for (const item of registry.items.values()) if (item.tags.includes('furniture.plan')) expect(item.tags, item.id).toContain('trade.unsellable');
  });
});
