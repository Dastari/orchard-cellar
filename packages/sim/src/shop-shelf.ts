import type { ContentRegistry } from './content/registry.js';
import { runtimeMaxStack } from './content/runtime.js';

/** Furniture a player sells to a shop stands on the shelf of that shop until somebody buys it (wiki: Decisions/Vision-D11).
 * What a shop always sells is never counted: of that it has enough. */
export interface ShelfPiece { readonly itemKind: string; readonly quantity: number }

/** A shop asks four times what it pays, as it does for most things it always sells. */
export const RESALE_FACTOR = 4;
/** More than this of one piece a shop does not keep. It still buys them. */
export const SHELF_LIMIT = 99;

const itemOf = (registry: ContentRegistry, itemKind: string) => {
  const item = registry.items.get(`item:${itemKind}`);
  return item === undefined || item.retired === true ? null : item;
};

export function goesOnTheShelf(registry: ContentRegistry, shopId: string, itemKind: string): boolean {
  const item = itemOf(registry, itemKind), shop = registry.shops.get(`shop:${shopId}`);
  return item !== null && shop !== undefined && item.tags.includes('furniture') && item.economy.sell > 0
    && !item.tags.includes('trade.unsellable') && !shop.offers.some(offer => offer.item === item.id);
}

/** What one costs before the town, the night and a guild change it. Null: it is not for sale. */
export function shelfPrice(registry: ContentRegistry, itemKind: string): number | null {
  const item = itemOf(registry, itemKind);
  if (item === null) return null;
  return item.economy.buy ?? (item.tags.includes('furniture') && item.economy.sell > 0 ? item.economy.sell * RESALE_FACTOR : null);
}

/** What stands on the shelf now, in a fixed order. */
export function shelfOffers(registry: ContentRegistry, shopId: string, pieces: Iterable<ShelfPiece>): readonly (ShelfPiece & { readonly price: number })[] {
  return [...pieces].flatMap(({ itemKind, quantity }) => {
    const price = quantity > 0 && goesOnTheShelf(registry, shopId, itemKind) ? shelfPrice(registry, itemKind) : null;
    return price === null || runtimeMaxStack(registry, itemKind) === null ? [] : [{ itemKind, quantity, price }];
  }).sort((left, right) => left.itemKind < right.itemKind ? -1 : 1);
}
