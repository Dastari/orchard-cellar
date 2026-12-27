import { bootstrapContentRegistry } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));
import { putOnShelf, shelfOf, takeFromShelf } from './shop-shelf.js';

const registry = bootstrapContentRegistry();
type Row = { id: string; shopId: string; itemKind: string; quantity: number };
function shelf() {
  const rows = new Map<string, Row>();
  const db = { shop_shelf: { by_shop: { filter: (shop: string) => [...rows.values()].filter(row => row.shopId === shop) },
    insert: (row: Row) => { rows.set(row.id, row); return row; },
    id: { find: (id: string) => rows.get(id) ?? null, update: (row: Row) => { rows.set(row.id, row); return row; }, delete: (id: string) => rows.delete(id) } } } as unknown as Parameters<typeof putOnShelf>[0];
  return { db, has: (shop: string) => Object.fromEntries(shelfOf(db, shop).map(row => [row.itemKind, row.quantity])) };
}

describe('the shelf of a shop', () => {
  it('keeps what one player sells until another buys it, in that shop only', () => {
    const { db, has } = shelf();
    putOnShelf(db, registry, 'general_tools', [{ itemKind: 'banner', quantity: 2 }, { itemKind: 'wood', quantity: 40 }]);
    putOnShelf(db, registry, 'general_tools', [{ itemKind: 'banner', quantity: 1 }]);
    expect(has('general_tools')).toEqual({ banner: 3 }); expect(has('willow_furnisher')).toEqual({});
    takeFromShelf(db, registry, 'general_tools', [{ itemKind: 'banner', quantity: 2 }, { itemKind: 'axe', quantity: 1 }]);
    expect(has('general_tools')).toEqual({ banner: 1 });
    takeFromShelf(db, registry, 'general_tools', [{ itemKind: 'banner', quantity: 1 }]);
    expect(has('general_tools')).toEqual({});
  });
  it('refuses more than there is', () => {
    const { db, has } = shelf(); putOnShelf(db, registry, 'general_tools', [{ itemKind: 'banner', quantity: 1 }]);
    expect(() => takeFromShelf(db, registry, 'general_tools', [{ itemKind: 'banner', quantity: 2 }])).toThrow('shelf_piece_sold');
    expect(() => takeFromShelf(db, registry, 'willow_furnisher', [{ itemKind: 'banner', quantity: 1 }])).toThrow('shelf_piece_sold');
    expect(has('general_tools')).toEqual({ banner: 1 });
  });
  it('stops counting at a full shelf', () => {
    const { db, has } = shelf(); putOnShelf(db, registry, 'general_tools', [{ itemKind: 'banner', quantity: 60 }, { itemKind: 'banner', quantity: 60 }]);
    expect(has('general_tools')).toEqual({ banner: 99 });
  });
});
