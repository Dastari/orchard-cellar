import { describe, expect, it } from 'vitest';

import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import type { TradeId } from './content/definitions.js';
import { hearthFurnitureLabel, hearthFurniturePreservePlacementState, hearthFurnitureStateIsValid, hearthFurnitureStateWithLabel, hearthFurnitureStateWithSupport } from './hearth-furniture-state.js';
import { itemContainerContentResolver } from './item-containers.js';
import { recipeIngredientStacks } from './recipes.js';
import { runtimeSpecializationRankTotal } from './skill-trees.js';
import { labelStars, starredPrice, takesStars } from './stars.js';
import { madeLabel, TRADE_STARS_TAG, tradeStarRules } from './trade-stars.js';
import { makePiece } from './trades.js';
import { planVillageOrderDelivery, villageOrderQuote, villageOrders } from './village-orders.js';

const registry = bootstrapContentRegistry(), recipe = (id: string) => registry.compiled.recipes[id]!;
/** So many ranks in a trade, each taken only when it counts. */
function learned(trade: string, count: number): Readonly<Record<string, number>> {
  const nodes = [...registry.skillTrees.values()].flatMap((tree) => tree.nodes).filter((node) => node.specialization === trade);
  let ranks: Readonly<Record<string, number>> = {};
  while (runtimeSpecializationRankTotal(registry, ranks, trade as TradeId) < count) {
    const total = runtimeSpecializationRankTotal(registry, ranks, trade as TradeId);
    ranks = nodes.map((node) => ({ ...ranks, [node.id]: (ranks[node.id] ?? 0) + 1 })).find((next) => runtimeSpecializationRankTotal(registry, next, trade as TradeId) === total + 1)!;
  }
  return ranks;
}
const goodsFor = (id: string, label?: string) => recipeIngredientStacks(recipe(id)).map((stack) => ({ ...stack, ...(label === undefined || !takesStars(registry, stack.itemKind) ? {} : { label }) }));
const stars = (id: string, ranks: number, label?: string) => labelStars(madeLabel(registry, recipe(id), goodsFor(id, label), learned(recipe(id).trade!, ranks)));

describe('the stars of what a trade makes', () => {
  it('gives one star for each step of skill in that trade', () => {
    expect(tradeStarRules(registry).ranks).toEqual([3, 6, 10]);
    expect([0, 2, 3, 5, 6, 9, 10].map((ranks) => stars('saddle', ranks))).toEqual([0, 0, 1, 1, 2, 2, 3]);
    expect(labelStars(madeLabel(registry, recipe('saddle'), goodsFor('saddle'), learned('jewels', 10)))).toBe(0);
  });

  it('adds what good materials bring, and the best needs both', () => {
    expect([undefined, '1', '2', '3', '5'].map((label) => stars('saddle', 0, label))).toEqual([0, 0, 1, 2, 3]);
    expect([stars('saddle', 10, '2'), stars('saddle', 10, '3'), stars('saddle', 10, '5')]).toEqual([4, 5, 5]);
    const plainCloth = goodsFor('saddle', '3').map((stack) => stack.itemKind === 'wool_cloth' ? { itemKind: stack.itemKind, quantity: stack.quantity } : stack);
    expect(labelStars(madeLabel(registry, recipe('saddle'), plainCloth, learned('leather', 10)))).toBe(4);
  });

  it('says nothing about goods without the tag, and shops pay the same for every star', () => {
    expect(madeLabel(registry, recipe('leather_strip'), [{ itemKind: 'leather', quantity: 1, label: '5' }], learned('leather', 10))).toBeUndefined();
    for (const { id, tags } of registry.items.values()) if (tags.includes(TRADE_STARS_TAG)) for (const label of ['1', '3', '5']) expect(starredPrice(registry, id.slice(5), label, 100), id).toBe(100);
  });

  it('covers every finished good and every material whose making takes skill', () => {
    const finished = [...registry.items.values()].filter(({ tags }) => tags.some((tag) => tag.startsWith('trade_good.')));
    expect(finished.length).toBeGreaterThan(15);
    for (const { id, tags } of finished) expect(tags, id).toContain(TRADE_STARS_TAG);
    for (const material of ['leather', 'soft_leather', 'sole_leather', 'wool_cloth', 'linen_cloth', 'silk_cloth', 'silver_filigree', 'cut_ruby']) expect(takesStars(registry, material), material).toBe(true);
  });

  it('goes with the piece into the bag, made of the finest goods there', () => {
    const slots = [...goodsFor('saddle'), ...goodsFor('saddle', '3')], content = itemContainerContentResolver(registry);
    const bag = { hotbar: { id: 'hotbar', capacity: 1, slots: [null] }, backpack: { id: 'backpack', capacity: 20, slots: Array.from({ length: 20 }, (_, index) => slots[index] ?? null) } };
    const made = makePiece(bag, recipe('saddle'), content, registry, learned('leather', 10));
    expect(made.ok && made.label).toBe('5');
    expect(made.ok && [...made.containers.backpack.slots, ...made.containers.hotbar.slots].find((stack) => stack?.itemKind === 'saddle')?.label).toBe('5');
    // Strips say nothing about the leather, so the plain leather goes first.
    const strips = makePiece(bag, recipe('leather_strip'), content, registry, learned('leather', 10));
    expect(strips.ok && strips.used.map(({ label }) => label)).toEqual([undefined]);
  });
});

describe('orders for good work', () => {
  const order = villageOrders(registry).find(({ id }) => id === 'carpenter_casket')!, quote = villageOrderQuote(registry, order.id, 0)!;
  const deliver = (...labels: readonly (string | undefined)[]) => planVillageOrderDelivery({
    registry, expectedContentHash: registry.contentHash, orderId: order.id, estateVintageRank: 0, currentRevision: 0n, expectedRevision: 0n, balanceBronze: 0n, expectedTotalBronze: quote.totalBronze,
    containers: { hotbar: { id: 'hotbar', capacity: 1, slots: [null] }, backpack: { id: 'backpack', capacity: 4, slots: Array.from({ length: 4 }, (_, index) => index < labels.length ? { itemKind: order.itemKind, quantity: 1, ...(labels[index] === undefined ? {} : { label: labels[index] }) } : null) } },
  });
  it('takes only a piece with enough stars, the plainest of those, and leaves the rest where it lies', () => {
    expect(order.stars).toBe(2);
    expect(deliver(undefined, '1')).toEqual({ ok: false, code: 'order_stars_missing' });
    expect(deliver()).toEqual({ ok: false, code: 'sale_quantity_missing' });
    const taken = deliver('1', '5', '2');
    expect(taken.ok && taken.containers.backpack!.slots.map((stack) => stack?.label)).toEqual(['1', '5', undefined, undefined]);
    expect(taken.ok && taken.nextBalanceBronze).toBe(quote.totalBronze);
  });
  it('asks only for stars somebody can earn with the skill the piece needs at the most', () => {
    const asked = villageOrders(registry).filter(({ stars: wanted }) => wanted !== undefined);
    expect(asked.length).toBeGreaterThan(0);
    for (const { itemKind, stars: wanted } of asked) expect(stars(itemKind, 10), itemKind).toBeGreaterThanOrEqual(wanted!);
  });
});

describe('good work in a home', () => {
  it('keeps its stars while it stands there, moves with them and gives them back', () => {
    const placed = hearthFurnitureStateWithLabel('{"open":false}', '4');
    expect(hearthFurnitureLabel(placed)).toBe('4');
    expect(hearthFurnitureLabel(hearthFurnitureStateWithSupport(placed, '12'))).toBe('4');
    // A lantern that goes out, or a casket that closes, is still the same piece.
    expect(hearthFurnitureLabel(hearthFurniturePreservePlacementState('{"open":true}', placed))).toBe('4');
    expect(hearthFurnitureStateIsValid(placed, { open: { type: 'bool', default: false } })).toBe(true);
    expect(hearthFurnitureStateWithLabel(placed, undefined)).toBe('{"open":false}');
    // Broken state of an old row still lets the thing be taken down.
    expect([hearthFurnitureLabel('{}'), hearthFurnitureLabel('broken')]).toEqual([undefined, undefined]);
  });
});
