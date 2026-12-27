import { expect, it, vi } from 'vitest';
import { drawnRecipe, planMerchantPurchase, planMerchantSale } from '@orchard/sim';
import { alice, bob, CHEST, registry, storageWorld } from './storage-world.fixture.js';
import { learnRecipeOnce } from './known-recipes.js';

vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

const sheet = { itemKind: 'drawing_uncommon', quantity: 1, label: 'recipe:travellers_pack' };

it('leaves the original record intact when a drawing names a recipe already learned', () => {
  const { db } = storageWorld(), ctx = { db, sender: alice } as never;
  const recipe = drawnRecipe(registry, sheet.itemKind, sheet.label)!;
  expect(learnRecipeOnce(ctx, recipe.id, 1n, 'book')).toBe(true);
  expect(learnRecipeOnce(ctx, recipe.id, 2n, sheet.itemKind)).toBe(false);
  expect(db.player_known_recipe.all()).toMatchObject([{ recipeId: 'travellers_pack', sourceKind: 'book', learnedAtTick: 1n }]);
});

it('keeps a drawing readable through a chest, a trade offer and delivery to the other player', () => {
  const w = storageWorld();
  w.open(alice, CHEST);
  w.give(alice, 'hotbar', 0, sheet);
  const move = (fromContainer: string, toContainer: string) => w.call(alice, 'moveOpenMenuItem',
    { fromContainer, fromIndex: 0, toContainer, toIndex: 0, quantity: 1 });
  move('hotbar', 'chest');
  expect(w.db.placeable_container_cell.all()).toContainEqual(expect.objectContaining(sheet));
  move('chest', 'hotbar');
  w.call(alice, 'setTradeOfferItem', { tradeId: 'trade', inventoryContainer: 'hotbar', inventoryIndex: 0, tradeSlot: 0, quantity: 1 });
  const offers = w.db.player_trade_offer.all();
  expect(offers).toMatchObject([sheet]);
  w.call(bob, 'insertEscrowStacksIntoInventory', bob, offers, false);
  const received = w.db.player_container_cell.all().filter(cell => cell['itemKind'] === sheet.itemKind);
  expect(received).toMatchObject([{ ...sheet, identity: bob }]);
  expect(drawnRecipe(registry, sheet.itemKind, String(received[0]!['label']))?.id).toBe('travellers_pack');
});

it('records the exact drawing sold to a merchant without adding blank sheets to the shop', () => {
  const line = { itemKind: sheet.itemKind, quantity: 1 };
  const stock = { hotbar: { id: 'hotbar', slots: [sheet], capacity: 1 }, backpack: { id: 'backpack', slots: [], capacity: 0 } };
  const sale = planMerchantSale(stock, [line]);
  expect(sale).toMatchObject({ ok: true, sold: [sheet] });
  if (!sale.ok) return;
  expect(planMerchantPurchase(sale.containers, [line], [sheet.itemKind])).toMatchObject({ ok: false, code: 'merchant_offer_not_found' });
});
