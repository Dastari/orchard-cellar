import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeEffectDefinition } from './content/runtime.js';
import { effectsReplacedBy } from './effects.js';
import { estateVintageTier } from './homestead-upgrades.js';
import { planMerchantPurchase, planMerchantSale } from './merchant-cart.js';
import { goodsStars, readLabel, starredEffect, starredPrice, stationLabel } from './stars.js';
import { blendWines, wineAge, type Bottle } from './vintner.js';

const registry = bootstrapContentRegistry();
const wines = [...registry.items.keys()].map(id => id.slice(5)).filter(itemKind => wineAge(registry, { itemKind }));
const kinds = wines.filter(itemKind => wineAge(registry, { itemKind }) === 1);
const young = kinds.flatMap(itemKind => [undefined, '1', '2', '3', '4', '5'].map(label => ({ itemKind, label })));
const value = (wine: Bottle, rank: number) => starredPrice(registry, wine.itemKind, wine.label,
  estateVintageTier(rank, 1n, registry.items.get(`item:${wine.itemKind}`)!.economy.sell).sellPriceBronze);

describe('the tasting table', () => {
  it('checks every ordered pair and triple, including plain fruit, all grades and every Vintage rank', () => {
    let pairs = 0, triples = 0;
    const check = (wines: Bottle[]) => {
      const out = blendWines(registry, wines, '', 1);
      if (out === null) return;
      if (wines.length === 2) pairs++; else triples++;
      for (const rank of [0, 1, 2, 3]) {
        const cost = wines.reduce((sum, wine) => sum + value(wine, rank), 0);
        // Even giving the buyer's extra tenth only to the finished wine.
        if (Math.floor(value(out, rank) * 1.1) > cost) throw new Error(JSON.stringify({ wines, out, rank }));
      }
    };
    for (const first of young) for (const second of young) {
      check([first, second]);
      for (const third of young) check([first, second, third]);
    }
    expect([pairs, triples]).toEqual([7 * 6 * 25, 7 * 6 * 5 * 125]);
  });

  it('buys and sells real shop fruit, and cannot turn purchases into blending stock', () => {
    let purchases = 0;
    for (const shop of registry.shops.values()) {
      const offers = shop.offers.map(offer => offer.item.slice(5));
      const bag = { hotbar: { id: 'hotbar', slots: [null], capacity: 1 }, backpack: { id: 'backpack', slots: [], capacity: 0 } };
      for (const itemKind of wines) expect(planMerchantPurchase(bag, [{ itemKind, quantity: 1 }], offers).ok).toBe(false);
      for (const kind of kinds) {
        const fruit = kind.slice(0, -5);
        if (!offers.includes(fruit)) continue;
        const lines = [{ itemKind: fruit, quantity: 6 }];
        const bought = planMerchantPurchase(bag, lines, offers);
        if (!bought.ok) throw new Error(bought.code);
        purchases++;
        const sold = planMerchantSale(bought.containers, lines);
        if (!sold.ok) throw new Error(sold.code);
        expect(sold.totalBronze).toBeLessThanOrEqual(bought.totalBronze);
        const label = stationLabel(registry, kind, [bought.containers['hotbar']!.slots[0]!], () => ({}));
        expect(label).toBeUndefined();
        for (const other of young) expect(blendWines(registry, [{ itemKind: kind, label }, other], '', 1)).toBeNull();
      }
    }
    expect(purchases).toBeGreaterThan(0);
  });

  it('keeps both leading benefits at seven tenths in one drink without a third or a repeat', () => {
    const inputs = ['grape_wine', 'cherry_wine', 'apple_wine'].map(itemKind => ({ itemKind, label: '5' }));
    const wine = blendWines(registry, inputs, 'Maker', 7)!;
    expect(readLabel(wine.label)).toEqual({ stars: 4, year: 7, maker: 'Maker', blend: ['cherry_wine', 'apple_wine'] });
    expect(goodsStars(registry, wine.itemKind, wine.label)).toBe(4);
    const kind = starredEffect(registry, wine.itemKind, wine.label, wine.itemKind);
    const resolve = (key: string) => runtimeEffectDefinition(registry, key);
    expect(resolve(kind)?.modifiers.map(mod => mod.value)).toEqual([1400, 700, 770, 770]);
    expect(resolve('blend/grape_wine/fine_grape_wine')).toBeNull();
    expect(effectsReplacedBy([{ effectKind: kind }], 'pear_wine', resolve)).toEqual([{ effectKind: kind }]);
    expect(blendWines(registry, [wine, inputs[1]!], '', 1)).toBeNull();
    expect(blendWines(registry, [inputs[0]!, inputs[0]!], '', 1)).toBeNull();
  });
});
