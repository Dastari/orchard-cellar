import { goesOnTheShelf, SHELF_LIMIT, type ContentRegistry, type ShelfPiece } from '@orchard/sim';
import { SenderError, table, t } from 'spacetimedb/server';
import type { WorldReducerContext } from './index.js';

/** Furniture that players sold to a shop and that others can buy there. The rule is `shop-shelf.ts` of the simulation. */
export const shop_shelf = table({ name: 'shop_shelf', indexes: [{ accessor: 'by_shop', algorithm: 'btree', columns: ['shopId'] }] }, {
  id: t.string().primaryKey(), shopId: t.string(), itemKind: t.string(), quantity: t.u16(),
});

type Db = Pick<WorldReducerContext['db'], 'shop_shelf'>;
type Line = ShelfPiece;
const rowId = (shopId: string, itemKind: string) => `${shopId}:${itemKind}`;

export const shelfOf = (db: Db, shopId: string) => [...db.shop_shelf.by_shop.filter(shopId)];

export function putOnShelf(db: Db, registry: ContentRegistry, shopId: string, sold: readonly Line[]): void {
  for (const { itemKind, quantity } of sold) {
    if (!goesOnTheShelf(registry, shopId, itemKind)) continue;
    const id = rowId(shopId, itemKind), row = db.shop_shelf.id.find(id);
    const next = { id, shopId, itemKind, quantity: Math.min(SHELF_LIMIT, (row?.quantity ?? 0) + quantity) };
    if (row === null) db.shop_shelf.insert(next); else db.shop_shelf.id.update(next);
  }
}

/** Takes what was bought. Somebody else may have been quicker: then nothing of the whole cart is bought. */
export function takeFromShelf(db: Db, registry: ContentRegistry, shopId: string, bought: readonly Line[]): void {
  for (const { itemKind, quantity } of bought) {
    if (!goesOnTheShelf(registry, shopId, itemKind)) continue;
    const row = db.shop_shelf.id.find(rowId(shopId, itemKind));
    if (row === null || row.quantity < quantity) throw new SenderError('shelf_piece_sold');
    if (row.quantity === quantity) db.shop_shelf.id.delete(row.id); else db.shop_shelf.id.update({ ...row, quantity: row.quantity - quantity });
  }
}
