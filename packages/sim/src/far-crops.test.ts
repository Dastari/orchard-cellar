import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeCropDefinition, runtimeCropDefinitionForSeed } from './content/runtime.js';
import { CROP_KINDS, cropGrowthAt } from './crops.js';
import { recipeIngredientStacks } from './recipes.js';
import { cropStars, farmStars, mixedLabel, starredEffect } from './stars.js';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON } from './time.js';

const registry = bootstrapContentRegistry(), rules = farmStars(registry)!;
const SEASON = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON), WINTER = SEASON * 3n;
const FAR = { rye: 'snow', rice: 'mud', cranberry: 'bogmoss', prickly_pear: 'savanna' } as const;
const kinds = Object.keys(FAR) as (keyof typeof FAR)[];
const shop = registry.shops.get('shop:farmer_supplies')!.offers.map(({ item }) => item);

describe('the crops of the far lands', () => {
  it('have a seed at the farm shop, a harvest and their own row, and stay out of the list of the old 22', () => {
    for (const kind of kinds) {
      const crop = runtimeCropDefinition(registry, kind)!;
      expect(runtimeCropDefinitionForSeed(registry, `${kind}_seeds`)?.kind, kind).toBe(kind);
      expect(crop, kind).toMatchObject({ harvestItemKind: kind, assetKey: `crop_cf_${kind}` });
      expect(shop, kind).toContain(`item:${kind}_seeds`);
      expect(CROP_KINDS, kind).not.toContain(kind);
      // One plant brings back more than its seed costs, though never by much: the stars and the kitchen earn the rest.
      const gain = crop.harvestQuantity * crop.harvestSellPriceBronze - crop.seedBuyPriceBronze;
      expect(gain, kind).toBeGreaterThan(0); expect(gain, kind).toBeLessThanOrEqual(20);
    }
  });

  it('each love a land and a season of their own', () => {
    for (const kind of kinds) {
      const loves = rules.loves.find(({ item }) => item === `item:${kind}`)!, crop = runtimeCropDefinition(registry, kind)!;
      const soil = (land: string) => cropStars(registry, { definition: crop, plantedAtTick: 0n, growthTicks: crop.growthTicks, growthUpdatedAtTick: crop.growthTicks, composted: true, watered: true, wateredAtTick: 0n,
        automaticallyWatered: true, calendarOffsetTicks: 0n, greenhouse: false, land, farmingLevel: 1, authorityTick: crop.growthTicks }).parts.find(({ id }) => id === 'soil')!.points;
      expect(loves.lands, kind).toContain(FAR[kind]);
      expect(soil(FAR[kind]), kind).toBeGreaterThan(soil('stone_nobody_loves'));
    }
    expect(kinds.map((kind) => rules.loves.find(({ item }) => item === `item:${kind}`)!.season)).toEqual(['winter', 'summer', 'autumn', 'summer']);
  });

  it('lets rye grow through the winter while the others sleep', () => {
    const grown = (kind: string) => {
      const crop = runtimeCropDefinition(registry, kind)!;
      return cropGrowthAt(crop, 0n, WINTER, WINTER, WINTER + 6_000n, false, true, 0n).growthTicks;
    };
    expect(grown('rye')).toBe(6_000n);
    for (const kind of ['rice', 'cranberry', 'prickly_pear']) expect(grown(kind), kind).toBe(0n);
  });

  it('gives flour from rye as from wheat, and the stars of the rice and the berries to the dish', () => {
    expect(registry.compiled.recipes['rye_flour']!.output).toMatchObject({ itemKind: 'flour', quantity: 1 });
    expect(mixedLabel(registry, 'flour', [{ itemKind: 'rye', quantity: 2, label: '4' }])).toBe('4');
    const dish = registry.compiled.recipes['cranberry_rice']!;
    expect(recipeIngredientStacks(dish).map(({ itemKind }) => itemKind)).toEqual(expect.arrayContaining(['rice', 'cranberry', 'milk']));
    expect(mixedLabel(registry, 'cranberry_rice', [{ itemKind: 'rice', quantity: 4, label: '5' }, { itemKind: 'cranberry', quantity: 3, label: '5' }, { itemKind: 'milk', quantity: 1, label: '5' }])).toBe('5');
    const helps = [undefined, '1', '2', '3', '4', '5'].map((label) => registry.effects.get(`effect:${starredEffect(registry, 'cranberry_rice', label, 'cranberry_rice')}`)?.modifiers[0]);
    expect(helps.every((modifier) => modifier?.target === 'healthRegen')).toBe(true);
    const values = helps.map((modifier) => modifier!.value); expect([...values].sort((a, b) => a - b)).toEqual(values); expect(new Set(values).size).toBe(6);
  });

  it('are joined by two plants that only members of the farmers’ union can buy, and everybody can use', () => {
    for (const [kind, helps] of [['saffron', 'maxMana'], ['valerian', 'healthRegen']] as const) {
      const crop = runtimeCropDefinition(registry, kind)!, sold = [...registry.shops.values()].flatMap(({ offers }) => offers).filter(({ item }) => item === `item:${kind}_seeds`);
      expect(crop, kind).toMatchObject({ harvestItemKind: kind, assetKey: `crop_cf_${kind}` });
      expect(sold.length, kind).toBeGreaterThan(0); expect(sold.every(({ membersOf }) => membersOf === 'guild:farmers'), kind).toBe(true);
      const gain = crop.harvestQuantity * crop.harvestSellPriceBronze - crop.seedBuyPriceBronze; expect(gain, kind).toBeGreaterThan(0); expect(gain, kind).toBeLessThanOrEqual(20);
      const use = [...registry.recipes.values()].find((recipe) => JSON.stringify(recipe).includes(`"item:${kind}"`))!, made = use.output.item.slice('item:'.length);
      expect(registry.effects.get(`effect:${made}`)?.modifiers[0]?.target, kind).toBe(helps);
    }
  });
});
