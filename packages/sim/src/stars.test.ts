import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { itemContainerContentResolver, itemStacksCompatible } from './item-containers.js';
import { runtimeCropDefinition } from './content/runtime.js';
import {
  cropRipeTick, cropStars, farmStars, goodsStars, labelStars, mixedLabel, plainestFirst, readLabel, seasonAtCalendarTick, starredEffect,
  starredHunger, starredPrice, starredSale, stationLabel, treeStars, writeLabel, yearAtCalendarTick, type CropStarsInput,
} from './stars.js';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON } from './time.js';
import { makePiece } from './trades.js';
import { recipeIngredientStacks } from './recipes.js';

const registry = bootstrapContentRegistry(), rules = farmStars(registry)!;
const SEASON = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON);
const wheat = runtimeCropDefinition(registry, 'wheat')!;
/** Wheat loves summer and a meadow. It was sown at the start of summer, always wet, composted, and is picked the moment it is ripe. */
const best = (more: Partial<CropStarsInput> = {}): CropStarsInput => ({
  definition: wheat, plantedAtTick: SEASON, growthTicks: wheat.growthTicks, growthUpdatedAtTick: SEASON + wheat.growthTicks, composted: true,
  watered: true, wateredAtTick: SEASON, automaticallyWatered: true, calendarOffsetTicks: 0n, greenhouse: false,
  land: 'meadow', farmingLevel: 25, authorityTick: SEASON + wheat.growthTicks, ...more,
});
const part = (input: CropStarsInput, id: string) => cropStars(registry, input).parts.find((entry) => entry.id === id)!;

describe('the label', () => {
  it('writes stars alone, or with year and maker, and nothing at all for plain goods', () => {
    expect(writeLabel({ stars: 3 })).toBe('3');
    expect(readLabel(writeLabel({ stars: 4, year: 7, maker: 'Ada | Bo' }))).toEqual({ stars: 4, year: 7, maker: 'Ada   Bo' });
    expect(writeLabel({ stars: 0, year: 2, maker: 'Ada' })).toBeUndefined();
    for (const bad of [undefined, '', '0', '6', 'x|2|Ada']) expect(labelStars(bad)).toBe(0);
  });

  it('keeps goods with other stars apart, and plain ones together with those from before', () => {
    const wheatStack = { itemKind: 'wheat', quantity: 1 };
    // A row of the database says `undefined` where a stack leaves the field out.
    expect(itemStacksCompatible(wheatStack, { ...wheatStack, label: undefined } as unknown as typeof wheatStack)).toBe(true);
    expect(itemStacksCompatible({ ...wheatStack, label: '3' }, { ...wheatStack, label: '3' })).toBe(true);
    expect(itemStacksCompatible({ ...wheatStack, label: '3' }, wheatStack)).toBe(false);
    expect(itemStacksCompatible({ ...wheatStack, label: '3' }, { ...wheatStack, label: '4' })).toBe(false);
  });
});

describe('a crop earns its stars by choices', () => {
  it('gives five for the right soil, season, water, compost, time and skill', () => {
    const { stars, points, parts } = cropStars(registry, best());
    expect({ stars, points }).toEqual({ stars: 5, points: 100 });
    expect(parts.reduce((sum, { most }) => sum + most, 0)).toBe(100);
  });

  it('takes only its own points away for each thing that is missing', () => {
    expect(part(best({ land: 'desert' }), 'soil').points).toBe(0);
    expect(part(best({ land: 'ground:meadow' }), 'soil').points).toBe(rules.crop.soil);
    expect(part(best({ composted: false }), 'food').points).toBe(0);
    expect(part(best({ farmingLevel: 0 }), 'skill').points).toBe(0);
    expect(part(best({ farmingLevel: 50 }), 'skill').points).toBe(rules.crop.skill);
    const late = best({ authorityTick: SEASON + wheat.growthTicks + BigInt(rules.ripeTicks) + 1n });
    expect(part(late, 'ripe').points).toBe(0);
    expect(part(late, 'season').points).toBe(rules.crop.season);
  });

  it('counts the season in which it ripens, and the ones beside it half', () => {
    const ripeIn = (season: bigint) => { const at = season * SEASON + 10n; return best({ plantedAtTick: at - wheat.growthTicks, growthUpdatedAtTick: at, authorityTick: at }); };
    expect([1n, 2n, 3n, 4n].map((season) => part(ripeIn(season), 'season').points)).toEqual([15, 7, 0, 7]);
    expect(part({ ...ripeIn(1n), calendarOffsetTicks: 2n * SEASON }, 'season').points).toBe(0);
  });

  it('forgives a short dry time, and no more', () => {
    const dry = (extra: bigint) => best({ composted: false, growthUpdatedAtTick: SEASON + wheat.growthTicks + extra, authorityTick: SEASON + wheat.growthTicks + extra });
    expect(part(dry(BigInt(rules.dryGraceTicks)), 'water').points).toBe(rules.crop.water);
    const half = part(dry(BigInt(rules.dryGraceTicks) + wheat.growthTicks), 'water').points;
    expect(half).toBeLessThan(rules.crop.water); expect(half).toBeGreaterThan(0);
  });

  it('finds the tick at which it became ripe without anybody having looked', () => {
    const half = wheat.growthTicks / 2n, start = SEASON + 100n;
    const input = best({ plantedAtTick: start - half, growthTicks: half, growthUpdatedAtTick: start, authorityTick: start + wheat.growthTicks * 5n });
    expect(cropRipeTick(input)).toBe(start + (wheat.growthTicks - half));
    expect(cropRipeTick({ ...input, authorityTick: start + 5n })).toBeNull();
  });

  it('gives a careless beginner nothing or one star, and never a random one', () => {
    // Straw that came late in winter: the time before it is nobody's fault, and the bed was never dry.
    const winter = SEASON * 3n, day = BigInt(AUTHORITY_TICKS_PER_DAY), laid = winter + day, half = wheat.growthTicks;
    const covered = best({ composted: false, plantedAtTick: winter + 1n, growthTicks: 0n, growthUpdatedAtTick: laid, strawAtTick: laid, authorityTick: laid + half * 2n });
    expect(cropRipeTick(covered)).toBe(laid + half * 2n); expect(part(covered, 'water').points).toBe(part(best(), 'water').points);
    const careless = best({ land: 'desert', composted: false, farmingLevel: 1 });
    expect(cropStars(registry, careless).stars).toBeLessThanOrEqual(1);
    expect(cropStars(registry, careless)).toEqual(cropStars(registry, careless));
  });

  it('gives nothing without the balance row', () => {
    const balances = new Map([...registry.balances].filter(([id]) => id !== 'balance:farm_stars'));
    expect(cropStars({ ...registry, balances }, best()).stars).toBe(0);
    expect(starredPrice({ ...registry, balances }, 'wheat', '5', 7)).toBe(7);
  });
});

describe('the fruit of a tree', () => {
  const input = { fruitKind: 'apple', land: 'meadow', calendarTick: 2n * SEASON, fed: true, pruned: true, farmingLevel: 25 };
  it('follows soil, season, compost, knife and skill', () => {
    expect(treeStars(registry, input).stars).toBe(5);
    expect(treeStars(registry, { ...input, pruned: false }).stars).toBe(4);
    expect(treeStars(registry, { ...input, fed: false, pruned: false }).stars).toBe(2);
    expect(treeStars(registry, { ...input, fed: false, pruned: false, land: 'desert', calendarTick: 0n, farmingLevel: 0 }).stars).toBe(0);
  });
});

describe('what is made from it', () => {
  it('has the middle stars of all that can have some; water and salt say nothing', () => {
    const used = [{ itemKind: 'wheat', quantity: 3, label: '4' }, { itemKind: 'tomato', quantity: 1 }, { itemKind: 'honeycomb', quantity: 9 }];
    expect(mixedLabel(registry, 'vegetable_pie', used)).toBe('3');
    expect(mixedLabel(registry, 'iron_bar', used)).toBeUndefined();
    expect(mixedLabel(registry, 'vegetable_pie', [{ itemKind: 'honeycomb', quantity: 9 }])).toBeUndefined();
  });

  it('writes year and maker on a bottle when it is filled, and keeps them while it ages', () => {
    const signed = () => ({ year: 3, maker: 'Ada' });
    // A press crushes the stems as well: only feet make must with five stars (`vines.test.ts`).
    expect(stationLabel(registry, 'must', [{ itemKind: 'grape', quantity: 4, label: '5' }], signed)).toBe('4');
    expect(stationLabel(registry, 'must', [{ itemKind: 'grape', quantity: 4, label: '3' }], signed)).toBe('3');
    expect(stationLabel(registry, 'grape_wine', [{ itemKind: 'grape', quantity: 6, label: '5' }], signed)).toBe('5|3|Ada');
    expect(stationLabel(registry, 'fine_grape_wine', [{ itemKind: 'grape_wine', quantity: 1, label: '5|1|Bo' }], signed)).toBe('5|1|Bo');
    expect(stationLabel(registry, 'grape_wine', [{ itemKind: 'grape', quantity: 6 }], signed)).toBeUndefined();
  });

  it('adds good fruit to the stars of age, up to five', () => {
    expect(['grape_wine', 'fine_grape_wine', 'select_grape_wine'].map((kind) => goodsStars(registry, kind, undefined))).toEqual([1, 2, 3]);
    expect([undefined, '1', '3', '4', '5'].map((label) => goodsStars(registry, 'select_grape_wine', label))).toEqual([3, 3, 4, 4, 5]);
  });
});

describe('what it is worth', () => {
  it('never pays less for more stars, on any item that can have them', () => {
    for (const item of registry.items.values()) {
      const kind = item.id.slice(5), price = item.economy?.sell ?? 0;
      const paid = [undefined, '1', '2', '3', '4', '5'].map((label) => starredPrice(registry, kind, label, price));
      expect(paid[0]).toBe(price);
      paid.reduce((before, now) => { expect(now, `${kind} ${paid.join()}`).toBeGreaterThanOrEqual(before); return now; });
    }
  });

  it('pays the price of the next age for a bottle whose fruit was as good as that', () => {
    expect(starredPrice(registry, 'grape_wine', '3', 5_500)).toBe(6_250);
    expect(starredPrice(registry, 'select_grape_wine', '3', 7_500)).toBe(12_500);
    expect(starredPrice(registry, 'select_grape_wine', '5', 7_500)).toBe(25_000);
    expect(starredPrice(registry, 'hearty_stew', '5', 900)).toBe(9_000);
  });

  it('sells the plainest first and adds up equal prices', () => {
    const bag = [{ itemKind: 'wheat', quantity: 2, label: '5' }, { itemKind: 'wheat', quantity: 3 }, { itemKind: 'tomato', quantity: 9 }, { itemKind: 'wheat', quantity: 4, label: '1' }];
    const sold = plainestFirst(bag, 'wheat', 8);
    expect(sold).toEqual([{ itemKind: 'wheat', quantity: 3 }, { itemKind: 'wheat', quantity: 4, label: '1' }, { itemKind: 'wheat', quantity: 1, label: '5' }]);
    expect(starredSale(registry, sold, () => 7)).toEqual([
      { itemKind: 'wheat', quantity: 7, unitPriceBronze: 7 + 0 }, { itemKind: 'wheat', quantity: 1, unitPriceBronze: 28 },
    ].flatMap((line) => line.quantity === 7 ? [{ ...line, quantity: 3 }, { ...line, quantity: 4, unitPriceBronze: 8 }] : [line]));
  });
});

describe('what it does', () => {
  it('names an effect for every star that is there and stronger or longer than the one before', () => {
    for (const { item, stars } of rules.effects) {
      const kind = item.slice(5), effects = stars.map((id) => registry.effects.get(id)!);
      expect(effects.every((effect) => effect !== undefined && effect.course !== undefined), item).toBe(true);
      const size = effects.map(({ modifiers }) => modifiers.reduce((sum, { value }) => sum + Math.abs(value), 0));
      size.reduce((before, now) => { expect(now, item).toBeGreaterThanOrEqual(before); return now; });
      effects.reduce((before, now) => { expect(now.durationTicks, item).toBeGreaterThanOrEqual(before.durationTicks); return now; });
      expect(starredEffect(registry, kind, undefined, 'plain')).toBe('plain');
      expect(starredEffect(registry, kind, '5', 'plain')).toBe(stars[goodsStars(registry, kind, '5') - 1]!.slice(7));
    }
  });
  it('fills more', () => { expect([undefined, '1', '5'].map((label) => starredHunger(registry, label, 1_000))).toEqual([1_000, 1_100, 1_500]); });
  it('knows a dish and all wines', () => {
    const drinks = [...registry.items.values()].filter(({ tags }) => tags.includes('drink.wine') || tags.includes('food.dish')).map(({ id }) => id).sort();
    expect(rules.effects.map(({ item }) => item).sort()).toEqual(drinks);
  });
});

describe('the bench', () => {
  const recipe = registry.compiled.recipes['vegetable_pie']!, content = itemContainerContentResolver(registry);
  it('keeps the stars of a dish through makePiece, takes the finest goods for it and says which it took', () => {
    const goods = recipeIngredientStacks(recipe).flatMap(({ itemKind, quantity }) => [{ itemKind, quantity }, { itemKind, quantity, label: '4' }]);
    const made = makePiece({
      hotbar: { id: 'hotbar', capacity: 10, slots: Array.from({ length: 10 }, () => null) },
      backpack: { id: 'backpack', capacity: 40, slots: Array.from({ length: 40 }, (_, index) => goods[index] ?? null) },
    }, recipe, content, registry);
    expect(made.ok).toBe(true); if (!made.ok) return;
    const all = [...made.containers.hotbar.slots, ...made.containers.backpack.slots].filter((stack) => stack !== null);
    expect(all.find(({ itemKind }) => itemKind === 'vegetable_pie')).toMatchObject({ label: '4' });
    expect(made.used.length).toBeGreaterThan(0); expect(made.used.every(({ label }) => label === '4')).toBe(true);
    expect(all.filter(({ itemKind }) => itemKind !== 'vegetable_pie').every(({ label }) => label === undefined)).toBe(true);
  });
});

it('counts years from one and turns the seasons', () => {
  expect([0n, SEASON, 3n * SEASON, 4n * SEASON].map((tick) => [seasonAtCalendarTick(tick), yearAtCalendarTick(tick)])).toEqual([['spring', 1], ['summer', 1], ['winter', 1], ['spring', 2]]);
});
