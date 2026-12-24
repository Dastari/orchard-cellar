import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, characterIdentity, planShopSale } from '@orchard/sim';
import type { WorldReducerContext } from './index.js';
import { countSparedGoods, shopSaleState, storeShopSale } from './shop-appetite.js';

const registry = bootstrapContentRegistry(), HOUR = 3_600_000_000n;
const account = new Identity((0xc200n << 240n) + 7n), second = new Identity(characterIdentity(account.__identity__, 1));
const stranger = new Identity((0xc200n << 240n) + 8n);
type Row = Record<string, unknown>;

/** The few table calls the module makes, over plain arrays. */
function table(rows: Row[], key: string, indexes: Record<string, string> = {}) {
  const same = (left: unknown, right: unknown) => left instanceof Identity ? left.isEqual(right as Identity) : left === right;
  return {
    rows, iter: () => [...rows], insert: (row: Row) => { rows.push(row); return row; },
    [key]: { find: (id: unknown) => rows.find((row) => same(row[key], id)) ?? null,
      update: (row: Row) => { rows[rows.findIndex((old) => same(old[key], row[key]))] = row; return row; },
      delete: (id: unknown) => { const at = rows.findIndex((row) => same(row[key], id)); if (at >= 0) rows.splice(at, 1); return at >= 0; } },
    ...Object.fromEntries(Object.entries(indexes).map(([name, column]) => [name, { filter: (value: unknown) => rows.filter((row) => same(row[column], value)) }])),
  };
}
function world() {
  const cell = (placeableId: bigint, index: number, itemKind: string, quantity: number) => ({ id: `${placeableId}:${index}`, placeableId, index, itemKind, quantity });
  const db = {
    shop_hunger: table([], 'id', { by_account: 'account' }), shop_spared: table([], 'id', { by_account: 'account' }),
    account_character: table([{ identity: account, account }, { identity: second, account }], 'identity', { by_account: 'account' }),
    player_container_cell: table([
      { id: 'a', identity: account, container: 'backpack', itemKind: 'bottles', quantity: 5 }, { id: 'b', identity: second, container: 'hearth_stash', itemKind: 'bottles', quantity: 7 },
      { id: 'c', identity: account, container: 'backpack', itemKind: 'apple', quantity: 99 }, { id: 'd', identity: stranger, container: 'backpack', itemKind: 'bottles', quantity: 1_000 },
    ], 'id', { by_identity: 'identity' }),
    inventory_overflow: table([{ id: 1n, identity: second, itemKind: 'bottles', quantity: 3 }], 'id', { by_identity: 'identity' }),
    inventory_cursor: table([{ identity: account, itemKind: 'bottles', quantity: 1 }], 'identity'),
    ship_hold: table([{ id: 1n, owner: account, cells: [{ itemKind: 'bottles', quantity: 11 }] }], 'id', { by_owner: 'owner' }),
    world_placeable: table([{ id: 1n, kind: 'chest', placedBy: account }, { id: 2n, kind: 'fermentation_cask', placedBy: second }, { id: 3n, kind: 'chest', placedBy: stranger }], 'id', { by_placer: 'placedBy' }),
    // A chest of bottles, and a cask with two finished bottles and must for more; must in a chest is only must.
    placeable_container_cell: table([cell(1n, 0, 'bottles', 13), cell(1n, 1, 'must', 30), cell(2n, 0, 'must', 13), cell(2n, 1, 'bottles', 2), cell(3n, 0, 'bottles', 500)], 'id', { by_placeable: 'placeableId' }),
    placeable_container_copy: table([1n, 2n, 3n].map((placeableId) => ({ placeableId })), 'placeableId'),
    rail_network: table([], 'spaceId'),
    world_chest: table([{ id: 9n, owner: account }, { id: 10n, owner: stranger }, { id: 11n, owner: account }], 'id'),
    // Chest 11 was moved to the new storage: its old rows are copies.
    chest_migration_mapping: table([{ chestId: 11n }], 'chestId'),
    world_chest_slot: table([{ id: 'x', chestId: 9n, itemKind: 'bottles', quantity: 17 }, { id: 'y', chestId: 10n, itemKind: 'bottles', quantity: 300 }, { id: 'z', chestId: 11n, itemKind: 'bottles', quantity: 900 }], 'id', { by_chest: 'chestId' }),
  };
  const context = (hours: bigint) => ({ db, timestamp: { microsSinceUnixEpoch: hours * HOUR } }) as unknown as WorldReducerContext;
  return { db, context };
}

describe('shops that get full, in the world', () => {
  it('counts every bottle an account had, once, for all its characters and nobody else', () => {
    const { db, context } = world(), ctx = context(1_000n);
    const process = registry.processes.get('process:ferment_estate_bottles') ?? [...registry.processes.values()].find((row) => row.outputs.some(({ item }) => item === 'item:bottles'))!;
    const inCask = Math.floor(13 / process.input.count) * process.outputs[0]!.count;
    countSparedGoods(ctx, registry, account);
    expect(shopSaleState(ctx.db, account).spared).toEqual({ bottles: 5 + 7 + 3 + 1 + 11 + 13 + 2 + inCask + 17 });
    db.player_container_cell.rows.push({ id: 'e', identity: account, container: 'backpack', itemKind: 'bottles', quantity: 400 });
    countSparedGoods(ctx, registry, account);
    expect(shopSaleState(ctx.db, account).spared).toEqual({ bottles: 59 + inCask });
    const nobody = new Identity((0xc200n << 240n) + 9n);
    countSparedGoods(ctx, registry, nobody);
    expect(shopSaleState(ctx.db, nobody).spared).toEqual({ bottles: 0 });
  });

  it('also counts bottles in packed chests, in what lies in them, and in a hold with goods of its own', () => {
    const { db, context } = world(), ctx = context(1_000n);
    const inside = (placeableId: bigint, itemKind: string, quantity: number, contents?: bigint) => {
      db.placeable_container_cell.rows.push({ id: `${placeableId}:0`, placeableId, index: 0, itemKind, quantity, contents });
    };
    countSparedGoods(ctx, registry, account);
    const before = shopSaleState(ctx.db, account).spared!['bottles']!;
    db.shop_spared.rows.length = 0;
    db.player_container_cell.rows.push({ id: 'packed', identity: second, container: 'backpack', itemKind: 'chest', quantity: 1, contents: 50n });
    inside(50n, 'bottles', 100); inside(51n, 'bottles', 1_000); inside(52n, 'chest', 1, 53n); inside(53n, 'bottles', 10_000);
    // The hold has moved its goods: its old list, 11 bottles, no longer counts.
    db.ship_hold.rows[0]!['container'] = 52n;
    db.placeable_container_cell.rows.push({ id: '1:2', placeableId: 1n, index: 2, itemKind: 'chest', quantity: 1, contents: 51n });
    countSparedGoods(ctx, registry, account);
    expect(shopSaleState(ctx.db, account).spared).toEqual({ bottles: before - 11 + 100 + 1_000 + 10_000 });
  });

  it('also counts bottles in freight cars: loose goods, chests in a car, and only the own trains on any farm', () => {
    const { db, context } = world(), ctx = context(1_000n);
    const car = (count: number, hold?: string) => ({ cargo: { slots: 8, stacks: [{ kind: 'bottles', count }, { kind: 'coal', count: 9_000 }] }, ...(hold === undefined ? {} : { hold }) });
    const train = (owner: Identity, ...cars: ReturnType<typeof car>[]) => ({ owner: owner.toHexString(), cars });
    const cell = (placeableId: bigint, itemKind: string, quantity: number, contents?: bigint) => {
      db.placeable_container_cell.rows.push({ id: `${placeableId}:0`, placeableId, index: 0, itemKind, quantity, contents });
    };
    countSparedGoods(ctx, registry, account);
    const before = shopSaleState(ctx.db, account).spared!['bottles']!;
    db.shop_spared.rows.length = 0;
    cell(60n, 'chest', 1, 61n); cell(61n, 'bottles', 1_000);
    db.rail_network.rows.push({ spaceId: 5, stateJson: JSON.stringify({ trains: [train(account, car(20), car(30, '60')), train(stranger, car(70_000))] }) },
      { spaceId: 6, stateJson: JSON.stringify({ trains: [train(second, car(100))] }) }, { spaceId: 7, stateJson: '{}' });
    countSparedGoods(ctx, registry, account);
    expect(shopSaleState(ctx.db, account).spared).toEqual({ bottles: before + 20 + 30 + 1_000 + 100 });
  });

  it('remembers a sale for the whole account, uses up the spared goods, and forgets when the shops are hungry again', () => {
    const { db, context } = world(), ctx = context(1_000n);
    const sell = (at: WorldReducerContext, itemKind: string, quantity: number, unitPriceBronze: number) => {
      const plan = planShopSale(registry, [{ itemKind, quantity, unitPriceBronze }], { ...shopSaleState(at.db, account), vintageRank: 0, nowMicros: at.timestamp.microsSinceUnixEpoch });
      storeShopSale(at, registry, account, plan); return plan.totalBronze;
    };
    countSparedGoods(ctx, registry, account);
    db.shop_spared.rows[0]!['quantity'] = 30;
    expect(sell(ctx, 'bottles', 20, 5_000)).toBe(100_000n);
    expect(shopSaleState(ctx.db, account)).toMatchObject({ spared: { bottles: 10 }, meters: [] });
    expect(sell(ctx, 'cherry_wine', 24, 5_500)).toBe(132_000n);
    expect(sell(context(1_019n), 'peach_wine', 2, 5_500)).toBe(5_500n);
    expect(shopSaleState(ctx.db, account).meters).toMatchObject([{ group: 'shop_appetite_wine', sold: 26n, sinceMicros: 1_000n * HOUR }]);
    expect(shopSaleState(ctx.db, stranger).meters).toEqual([]);
    expect(sell(context(1_020n), 'apple', 1, 5)).toBe(5n);
    expect(db.shop_hunger.rows.map((row) => row['group'])).toEqual(['shop_appetite_goods/apple']);
    expect(sell(context(1_020n), 'cherry_wine', 1, 5_500)).toBe(5_500n);
  });

  it('remembers what a villager got for a wish until the day is over', () => {
    const { db, context } = world(), DAY = 24n, mara = 4294966930n;
    const sell = (hour: bigint) => {
      const at = context(hour), plan = planShopSale(registry, [{ itemKind: 'cherry_wine', quantity: 2, unitPriceBronze: 5_500 }],
        { ...shopSaleState(at.db, account), vintageRank: 0, nowMicros: at.timestamp.microsSinceUnixEpoch, buyer: mara });
      storeShopSale(at, registry, account, plan); return plan.lines[0]!.parts[0]!.percent;
    };
    expect([sell(100n * DAY), sell(100n * DAY + 23n)]).toEqual([110, 100]);
    expect(db.shop_hunger.rows.map((row) => row['group']).sort()).toEqual(['shop_appetite_wine', 'shop_wish/shop_wish_inn_wine']);
    expect(sell(101n * DAY)).toBe(110);
    const at = context(103n * DAY);
    storeShopSale(at, registry, account, planShopSale(registry, [{ itemKind: 'apple', quantity: 1, unitPriceBronze: 5 }], { ...shopSaleState(at.db, account), vintageRank: 0, nowMicros: at.timestamp.microsSinceUnixEpoch }));
    expect(db.shop_hunger.rows.map((row) => row['group'])).toEqual(['shop_appetite_goods/apple']);
  });

  it('is asked in the one place that pays a merchant sale, after the bottles from before were counted', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    const sale = source.slice(source.indexOf('function sellMerchantCartTransaction('), source.indexOf("const innTown = 'willowharbour';"));
    const at = ['countSparedGoods(ctx, registry, account)', 'planShopSale(', 'writePlayerInventory(', 'storeShopSale(ctx, registry, account, sale)'].map((call) => sale.indexOf(call));
    expect(at.every((index, position) => index > (at[position - 1] ?? 0))).toBe(true);
    expect(source).toContain('countSparedGoods(ctx, contentRegistry(ctx), accountOf(ctx.sender));');
  });
});
