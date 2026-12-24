import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions } from './content/bootstrap-registry.js';
import { parseContentDefinition } from './content/definitions.js';
import { buildContentRegistry } from './content/registry.js';
import { shopWishes, shopWishOver, planShopSale, shopAppetiteFor, shopHungryAgainMicros, type ShopSaleState } from './shop-appetite.js';

const { registry } = buildContentRegistry(bootstrapContentDefinitions().map((json) => ({ id: json.id, kind: json.kind, json })));
const HOUR = 3_600_000_000n;
const fresh: ShopSaleState = { meters: [], spared: {}, vintageRank: 0, nowMicros: 1_000n * HOUR };
const wine = (quantity: number, unitPriceBronze = 5_500, itemKind = 'cherry_wine') => ({ itemKind, quantity, unitPriceBronze });

describe('shops that get full', () => {
  it('pays the full price, then half, then a quarter, then a tenth', () => {
    const plan = planShopSale(registry, [wine(74)], fresh);
    expect(plan.lines[0]!.parts).toEqual([
      { percent: 100, quantity: 24, unitBronze: 5_500 }, { percent: 50, quantity: 24, unitBronze: 2_750 },
      { percent: 25, quantity: 24, unitBronze: 1_375 }, { percent: 10, quantity: 2, unitBronze: 550 },
    ]);
    expect(plan.totalBronze).toBe(24n * 5_500n + 24n * 2_750n + 24n * 1_375n + 2n * 550n);
    expect(plan.meters).toEqual([{ group: 'shop_appetite_wine', sold: 74n, sinceMicros: fresh.nowMicros }]);
  });

  it('pays the same in many small sales as in one', () => {
    let state = fresh, total = 0n;
    for (let index = 0; index < 60; index += 1) {
      const plan = planShopSale(registry, [wine(1)], state);
      total += plan.totalBronze; state = { ...state, meters: plan.meters, nowMicros: state.nowMicros + 1n };
    }
    expect(total).toBe(planShopSale(registry, [wine(60)], fresh).totalBronze);
    expect(state.meters[0]!.sinceMicros).toBe(fresh.nowMicros);
  });

  it('fills the shops with all wines and Estate Bottles together, the dearest first', () => {
    const plan = planShopSale(registry, [wine(20, 5_000, 'bottles'), wine(10, 7_500, 'select_pear_wine')], fresh);
    expect(plan.lines.map(({ itemKind, parts }) => [itemKind, parts.map(({ percent, quantity }) => [percent, quantity])])).toEqual([
      ['select_pear_wine', [[100, 10]]], ['bottles', [[100, 14], [50, 6]]],
    ]);
  });

  it('takes fewer bottles at the full price from a finer cellar', () => {
    const full = (vintageRank: number) => planShopSale(registry, [wine(50)], { ...fresh, vintageRank }).lines[0]!.parts[0]!.quantity;
    expect([0, 1, 2, 3, 9].map(full)).toEqual([24, 20, 16, 12, 12]);
  });

  it('is hungry again some hours after the first sale, not after the last', () => {
    const appetite = shopAppetiteFor(registry, 'cherry_wine')!;
    const { meters } = planShopSale(registry, [wine(24)], fresh);
    expect(planShopSale(registry, [wine(1)], { ...fresh, meters, nowMicros: fresh.nowMicros + 19n * HOUR }).lines[0]!.parts[0]!.percent).toBe(50);
    expect(shopHungryAgainMicros(appetite, meters[0], fresh.nowMicros + 19n * HOUR)).toBe(fresh.nowMicros + 20n * HOUR);
    const later = planShopSale(registry, [wine(1)], { ...fresh, meters, nowMicros: fresh.nowMicros + 20n * HOUR });
    expect(later.lines[0]!.parts[0]!.percent).toBe(100);
    expect(later.meters).toEqual([{ group: 'shop_appetite_wine', sold: 1n, sinceMicros: fresh.nowMicros + 20n * HOUR }]);
  });

  it('always pays the full price for spared bottles and does not fill up with them', () => {
    const plan = planShopSale(registry, [wine(130, 40_000, 'bottles')], { ...fresh, vintageRank: 3, spared: { bottles: 100 } });
    expect(plan.lines[0]!.parts.map(({ percent, quantity }) => [percent, quantity])).toEqual([[100, 112], [50, 12], [25, 6]]);
    expect(plan.sparedUsed).toEqual({ bottles: 100 });
    expect(plan.meters[0]!.sold).toBe(30n);
  });

  it('counts other goods by their bronze, each kind on its own', () => {
    const plan = planShopSale(registry, [{ itemKind: 'iron_ore', quantity: 400, unitPriceBronze: 90 }, { itemKind: 'gold_ore', quantity: 1, unitPriceBronze: 90 }], fresh);
    const ore = plan.lines.find(({ itemKind }) => itemKind === 'iron_ore')!;
    expect(ore.parts.map(({ percent, quantity }) => [percent, quantity])).toEqual([[100, 334], [50, 66]]);
    expect(plan.lines.find(({ itemKind }) => itemKind === 'gold_ore')!.parts).toEqual([{ percent: 100, quantity: 1, unitBronze: 90 }]);
    expect(plan.meters.map(({ group }) => group).sort()).toEqual(['shop_appetite_goods/gold_ore', 'shop_appetite_goods/iron_ore']);
  });

  it('never pays less than one bronze for a thing of worth, and nothing for a worthless one', () => {
    const full = { ...fresh, meters: [{ group: 'shop_appetite_goods/stone', sold: 1_000_000n, sinceMicros: fresh.nowMicros }] };
    expect(planShopSale(registry, [{ itemKind: 'stone', quantity: 5, unitPriceBronze: 1 }], full).totalBronze).toBe(5n);
    expect(planShopSale(registry, [{ itemKind: 'stone', quantity: 65_535, unitPriceBronze: 0 }], full)).toMatchObject({ totalBronze: 0n, meters: [] });
  });

  it('changes with one content row', () => {
    const rows = bootstrapContentDefinitions().map((json) => ({ id: json.id, kind: json.kind, json: json.id !== 'balance:shop_appetite_wine' ? json
      : { ...json, fields: { ...(json as unknown as { fields: object }).fields, step: [2], percents: [80] } } }));
    const changed = buildContentRegistry(rows);
    expect(changed.report.valid).toBe(true);
    expect(planShopSale(changed.registry, [wine(3, 100)], fresh).totalBronze).toBe(80n + 80n + 10n);
  });

  it('refuses a row that pays more when the shop is fuller, or has unknown fields', () => {
    const row = bootstrapContentDefinitions().find(({ id }) => id === 'balance:shop_appetite_wine') as unknown as { fields: object };
    expect(() => parseContentDefinition('balance', { ...row, fields: { ...row.fields, percents: [50, 100] } })).toThrow('never pays more');
    expect(() => parseContentDefinition('balance', { ...row, fields: { ...row.fields, luck: 1 } })).toThrow('unknown balance field');
  });
});

describe('what a villager pays extra for', () => {
  const MARA = 4294966930n, NELL = 4294966931n, TAVI = 4294966932n, DAY = 24n * HOUR;
  const at = (buyer: bigint, nowMicros: bigint, meters: ShopSaleState['meters'] = []): ShopSaleState => ({ ...fresh, buyer, nowMicros, meters });
  const monday = 20_003n * DAY; // 7 October 2024

  it('asks for one dish a day, a different one from Nell, and starts again after the last', () => {
    const dish = (buyer: bigint, day: bigint) => shopWishes(registry, at(buyer, monday + day * DAY + 5n * HOUR)).find(({ group }) => group.endsWith('dish'))!;
    const week = [0n, 1n, 2n, 3n, 4n, 5n].map((day) => dish(MARA, day).itemKinds[0]);
    expect(new Set(week.slice(0, 5)).size).toBe(5); expect(week[5]).toBe(week[0]);
    for (const day of [0n, 1n, 2n, 3n, 4n]) expect(dish(NELL, day).itemKinds).not.toEqual(dish(MARA, day).itemKinds);
    expect(dish(MARA, 0n)).toMatchObject({ left: 2, percent: 125, sinceMicros: monday, untilMicros: monday + DAY });
    expect(shopWishes(registry, fresh)).toEqual([]);
  });

  it('changes the wine for the ship on Monday', () => {
    const [week] = shopWishes(registry, at(TAVI, monday + 3n * DAY)), [before] = shopWishes(registry, at(TAVI, monday - 1n));
    expect(week).toMatchObject({ left: 6, sinceMicros: monday, untilMicros: monday + 7n * DAY });
    expect(week!.itemKinds).toHaveLength(3); expect(before!.itemKinds).not.toEqual(week!.itemKinds);
  });

  it('pays more for as many as it wants, and these do not fill the shops', () => {
    const now = monday + HOUR, plan = planShopSale(registry, [wine(30)], at(MARA, now));
    expect(plan.lines[0]!.parts).toEqual([
      { percent: 110, quantity: 2, unitBronze: 6_050 }, { percent: 100, quantity: 24, unitBronze: 5_500 }, { percent: 50, quantity: 4, unitBronze: 2_750 }]);
    expect(plan.meters).toEqual(expect.arrayContaining([
      { group: 'shop_wish/shop_wish_inn_wine', sold: 2n, sinceMicros: monday }, { group: 'shop_appetite_wine', sold: 28n, sinceMicros: now }]));
    expect(planShopSale(registry, [wine(1)], at(MARA, now + HOUR, plan.meters)).lines[0]!.parts).toEqual([{ percent: 50, quantity: 1, unitBronze: 2_750 }]);
    const tomorrow = at(MARA, now + DAY, plan.meters);
    expect(planShopSale(registry, [wine(1)], tomorrow).lines[0]!.parts[0]!.percent).toBe(110);
    expect(plan.meters.map((meter) => shopWishOver(registry, meter, now))).toEqual([false, null]);
    expect(plan.meters.map((meter) => shopWishOver(registry, meter, tomorrow.nowMicros))).toEqual([true, null]);
  });

  it('takes the dearest bottles first and leaves Estate Bottles to the shops', () => {
    const plan = planShopSale(registry, [wine(2), wine(1, 7_500, 'select_cherry_wine'), wine(3, 5_000, 'bottles')], at(MARA, monday));
    expect(plan.lines.map(({ itemKind, parts }) => [itemKind, parts.map(({ percent, quantity }) => [percent, quantity])])).toEqual([
      ['select_cherry_wine', [[110, 1]]], ['cherry_wine', [[110, 1], [100, 1]]], ['bottles', [[100, 3]]]]);
  });

  it('pays the full price for three of each good dish', () => {
    const plan = planShopSale(registry, [wine(4, 900, 'meat_pie'), wine(3, 900, 'fish_pie')], fresh);
    expect(plan.totalBronze).toBe(3n * 900n + 450n + 3n * 900n);
  });
});
