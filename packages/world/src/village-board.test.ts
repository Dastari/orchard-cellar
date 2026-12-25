import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, characterIdentity, villageBoards, type ContainerSnapshot } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';
import { bringBoardOrder, keepVillageBoards, ownBoardOrderRows } from './village-board.js';

const registry = bootstrapContentRegistry(), DAY = 86_400_000_000n;
const board = villageBoards(registry)[0]!, posted = board.fields.lists.reduce((sum, list) => sum + list.posted, 0);
/** Tuesday 29 December 2026, 09:00 UTC. */
const TUESDAY = BigInt(Date.UTC(2026, 11, 29, 9)) * 1_000n;
const account = new Identity((0xc200n << 240n) + 7n), neighbour = new Identity((0xc200n << 240n) + 8n);
type Row = Record<string, unknown>;

/** The few table calls the module makes, over plain arrays. */
function table(rows: Row[], index?: string, column = '') {
  const same = (left: unknown, right: unknown) => left instanceof Identity ? left.isEqual(right as Identity) : left === right;
  let writes = 0;
  return {
    rows, writes: () => writes, iter: () => [...rows], insert: (row: Row) => {
      if (rows.some((old) => old['id'] === row['id'])) throw new Error('unique'); writes += 1; rows.push(row); return row;
    },
    id: { find: (id: unknown) => rows.find((row) => row['id'] === id) ?? null,
      update: (row: Row) => { writes += 1; rows[rows.findIndex((old) => old['id'] === row['id'])] = row; return row; },
      delete: (id: unknown) => { const at = rows.findIndex((row) => row['id'] === id); if (at >= 0) { writes += 1; rows.splice(at, 1); } return at >= 0; } },
    ...(index === undefined ? {} : { [index]: { filter: (value: unknown) => rows.filter((row) => same(row[column], value)) } }),
  };
}
function world() {
  const tables = { board_order: table([]), village_store: table([], 'by_list', 'list'), board_done: table([], 'by_account', 'account') };
  const db = tables as unknown as WorldReducerContext['db'];
  const at = (nowMicros: bigint) => ({ db, timestamp: { microsSinceUnixEpoch: nowMicros } }) as unknown as WorldReducerContext;
  const bags = (itemKind: string, quantity: number): Record<string, ContainerSnapshot> => ({
    hotbar: { id: 'hotbar', capacity: 1, slots: [null] }, backpack: { id: 'backpack', capacity: 2, slots: [{ itemKind, quantity }, null] } } as unknown as Record<string, ContainerSnapshot>);
  const bring = (order: { id: string; itemKind: string; quantity: number; totalBronze: bigint }, change: Row = {}, now = TUESDAY) => bringBoardOrder(at(now), registry, {
    account, orderId: order.id, expectedTotalBronze: order.totalBronze, balanceBronze: 5n, containers: bags(order.itemKind, order.quantity + 1),
    place: { spaceId: 0, tileX: board.fields.tileX, tileY: board.fields.tileY + 1 }, ...change,
  }, (code) => { throw new Error(code); });
  return { tables, db, at, bring };
}

describe('the notice board in the world', () => {
  it('hangs its orders once and leaves them alone until their time is over', () => {
    const { tables, db, at } = world();
    keepVillageBoards(at(TUESDAY), registry);
    expect(ownBoardOrderRows(db, account)).toHaveLength(posted);
    const writes = tables.board_order.writes() + tables.village_store.writes(), before = tables.board_order.rows.map((row) => row['id']);
    keepVillageBoards(at(TUESDAY + DAY / 2n), registry);
    expect(tables.board_order.writes() + tables.village_store.writes()).toBe(writes);
    keepVillageBoards(at(TUESDAY + DAY), registry);
    const after = tables.board_order.rows, weekly = board.fields.lists.filter(({ days }) => days === 7);
    expect(after).toHaveLength(posted);
    expect(after.filter((row) => before.includes(row['id'])).map((row) => row['list']).sort()).toEqual(weekly.map(({ id }) => `village_board/${id}`).sort());
  });

  it('takes an order once from each account, whichever character brings it', () => {
    const { db, at, bring } = world(); keepVillageBoards(at(TUESDAY), registry);
    const order = ownBoardOrderRows(db, account)[0]!, result = bring(order);
    expect(result.nextBalanceBronze).toBe(5n + order.totalBronze);
    expect(result.containers['backpack']!.slots).toEqual([{ itemKind: order.itemKind, quantity: 1 }, null]);
    expect(result.npc?.id).toBe(board.fields.lists[0]!.npc);
    expect(() => bring(order)).toThrow('board_order_done');
    expect(ownBoardOrderRows(db, account).filter(({ done }) => done).map(({ id }) => id)).toEqual([order.id]);
    expect(ownBoardOrderRows(db, neighbour).some(({ done }) => done)).toBe(false);
    expect(() => bring(order, { account: neighbour })).not.toThrow();
    // Both are in the store of the village, and the price of today stays as it is.
    const stored = db.village_store.id.find(`${order.list}/${order.itemKind}`)!;
    expect(stored.quantity).toBe(order.quantity * 2);
    expect(ownBoardOrderRows(db, neighbour)[0]!.totalBronze).toBe(order.totalBronze);
    // The table is asked by account, and a character's own identity is not its account.
    expect(ownBoardOrderRows(db, new Identity(characterIdentity(account.__identity__, 1))).some(({ done }) => done)).toBe(false);
  });

  it('takes nothing away from the board, too late or at a price nobody saw', () => {
    const { tables, db, at, bring } = world(); keepVillageBoards(at(TUESDAY), registry);
    const order = ownBoardOrderRows(db, account)[0]!, stores = JSON.stringify(tables.village_store.rows, (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value);
    const { tileX, tileY, reachTiles } = board.fields;
    expect(() => bring(order, { place: { spaceId: 0, tileX: tileX + reachTiles + 1, tileY } })).toThrow('board_out_of_reach');
    expect(() => bring(order, { place: { spaceId: 1, tileX, tileY } })).toThrow('board_out_of_reach');
    expect(() => bring(order, {}, order.untilMicros)).toThrow('board_order_over');
    expect(() => bring({ ...order, id: 'village_board/field/1/beetroot' })).toThrow('board_order_over');
    expect(() => bring({ ...order, totalBronze: order.totalBronze + 1n })).toThrow('order_quote_changed');
    expect(() => bring(order, { containers: { hotbar: { id: 'hotbar', capacity: 0, slots: [] }, backpack: { id: 'backpack', capacity: 1, slots: [null] } } })).toThrow('sale_quantity_missing');
    expect(tables.board_done.rows).toEqual([]);
    expect(JSON.stringify(tables.village_store.rows, (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value)).toBe(stores);
  });

  it('forgets who brought what when the order is gone, and a list the content no longer has', () => {
    const { tables, db, at, bring } = world(); keepVillageBoards(at(TUESDAY), registry);
    const orders = ownBoardOrderRows(db, account), day = orders.find(({ list }) => list === 'village_board/field')!, week = orders.find(({ list }) => list === 'village_board/works')!;
    bring(day); bring(week);
    keepVillageBoards(at(TUESDAY + DAY), registry);
    expect(tables.board_done.rows.map((row) => row['orderId'])).toEqual([week.id]);
    keepVillageBoards(at(TUESDAY + DAY), { ...registry, balances: new Map() });
    expect([tables.board_order.rows, tables.board_done.rows]).toEqual([[], []]);
  });
});
