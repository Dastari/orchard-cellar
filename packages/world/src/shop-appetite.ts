import {
  shopAppetiteFor, shopAppetites, shopHungerGroup, shopHungryAgainMicros, shopWishOver,
  type ContentRegistry, type ShopSalePlan, type ShopSaleState,
} from '@orchard/sim';
import { sameAccount } from './account-characters.js';
import { copyPlaceableToContainerCells, placeableCellRows } from './container-cells.js';
import { cellsInside, readHoldCells } from './filled-containers.js';
import type { WorldReducerContext } from './index.js';

/** Shops that get full (wiki Decisions/Farm-D5): what the world stores about it. The rule itself is `planShopSale` in
 * `@orchard/sim`; every number is in the content rows with the profile `shop_appetite`. */

type Db = WorldReducerContext['db'];
type Identity = WorldReducerContext['sender'];
type Context = Pick<WorldReducerContext, 'db' | 'timestamp'>;

const rowId = (account: Identity, name: string) => `${account.toHexString()}:${name}`;
const MOST_SPARED = 0xffff_ffff;

export function shopSaleState(db: Db, account: Identity): Pick<ShopSaleState, 'meters' | 'spared'> {
  return {
    meters: [...db.shop_hunger.by_account.filter(account)],
    spared: Object.fromEntries([...db.shop_spared.by_account.filter(account)].map((row) => [row.itemKind, row.quantity])),
  };
}

export function storeShopSale(ctx: Context, registry: ContentRegistry, account: Identity, sale: ShopSalePlan): void {
  const sold = new Map(sale.meters.map((meter) => [meter.group, meter]));
  const appetites = new Map(sale.lines.flatMap(({ itemKind }) => {
    const appetite = shopAppetiteFor(registry, itemKind);
    return appetite === null ? [] : [[shopHungerGroup(appetite, itemKind), appetite] as const];
  }));
  // A shop that is hungry again needs no row, so an account never keeps one for everything it ever sold.
  const longest = [...shopAppetites(registry)].sort((left, right) => right.fields.hours - left.fields.hours)[0];
  for (const row of [...ctx.db.shop_hunger.by_account.filter(account)]) {
    const appetite = appetites.get(row.group) ?? longest, now = ctx.timestamp.microsSinceUnixEpoch;
    if (!sold.has(row.group) && (shopWishOver(registry, row, now)
      ?? (appetite === undefined || shopHungryAgainMicros(appetite, row, now) === null))) ctx.db.shop_hunger.id.delete(row.id);
  }
  for (const [group, meter] of sold) {
    const id = rowId(account, group), row = { ...meter, id, account };
    if (ctx.db.shop_hunger.id.find(id) === null) ctx.db.shop_hunger.insert(row);
    else ctx.db.shop_hunger.id.update(row);
  }
  for (const [itemKind, used] of Object.entries(sale.sparedUsed)) {
    const row = ctx.db.shop_spared.id.find(rowId(account, itemKind));
    if (row !== null) ctx.db.shop_spared.id.update({ ...row, quantity: Math.max(0, row.quantity - used) });
  }
}

/** Counts, once per account, the goods it had before shops got full: carried and stashed by any of its characters, in
 * its chests, furniture, ship and freight cars, also inside packed chests and pouches, and the must that already lies in
 * its casks.
 * A count of nothing is stored too. */
export function countSparedGoods(ctx: Context, registry: ContentRegistry, account: Identity): void {
  const wanted = shopAppetites(registry).flatMap(({ fields }) => fields.sparedItem === undefined ? [] : [fields.sparedItem.slice('item:'.length)])
    .filter((itemKind) => ctx.db.shop_spared.id.find(rowId(account, itemKind)) === null);
  if (wanted.length === 0) return;
  const counts = new Map(wanted.map((itemKind) => [itemKind, 0]));
  const count = (cells: Iterable<{ readonly itemKind: string; readonly quantity: number }>) => {
    for (const cell of cells) {
      const known = counts.get(cell.itemKind);
      if (known !== undefined) counts.set(cell.itemKind, known + cell.quantity);
    }
  };
  type Stack = { readonly itemKind: string; readonly quantity: number; readonly contents?: bigint | undefined };
  const countAll = (stacks: Iterable<Stack>) => {
    const outer = [...stacks];
    count(outer); count(cellsInside(ctx.db, outer.map(({ contents }) => ({ contents }))));
  };
  const people = new Map([account, ...[...ctx.db.account_character.by_account.filter(account)].map(({ identity }) => identity)]
    .map((identity) => [identity.toHexString(), identity]));
  for (const person of people.values()) {
    countAll(ctx.db.player_container_cell.by_identity.filter(person)); countAll(ctx.db.inventory_overflow.by_identity.filter(person));
    const held = ctx.db.inventory_cursor.identity.find(person); if (held !== null) countAll([held]);
    for (const hold of ctx.db.ship_hold.by_owner.filter(person)) countAll(readHoldCells(ctx.db, hold));
    for (const placeable of ctx.db.world_placeable.by_placer.filter(person)) {
      copyPlaceableToContainerCells(ctx.db, placeable.id, ctx.timestamp);
      const cells = placeableCellRows(ctx.db, placeable.id);
      countAll(cells);
      const processTag = registry.objects.get(`object:${placeable.kind}`)?.components.processor?.processTag;
      if (processTag === undefined || cells.length === 0) continue;
      for (const process of registry.processes.values()) {
        if (process.retired === true || process.stationTag !== processTag) continue;
        const made = process.outputs.find(({ item }) => counts.has(item.slice('item:'.length)));
        const filled = made && cells.find(({ itemKind }) => process.input.item === `item:${itemKind}`);
        if (made && filled) count([{ itemKind: made.item.slice('item:'.length),
          quantity: Math.floor(filled.quantity / process.input.count) * made.count }]);
      }
    }
  }
  // Trains are kept by farm, and each names its owner. A car has its goods in a list, and the chests in it under a number.
  type Car = { readonly cargo: { readonly stacks: readonly { readonly kind: string; readonly count: number }[] }; readonly hold?: string };
  for (const { stateJson } of ctx.db.rail_network.iter()) {
    const { trains = [] } = JSON.parse(stateJson) as { readonly trains?: readonly { readonly owner: string; readonly cars: readonly Car[] }[] };
    for (const { cargo, hold } of trains.filter(({ owner }) => people.has(owner)).flatMap(({ cars }) => cars)) {
      count(cargo.stacks.map(({ kind, count: quantity }) => ({ itemKind: kind, quantity })));
      if (hold !== undefined) countAll(placeableCellRows(ctx.db, BigInt(hold)));
    }
  }
  // Old chests carry no index of their owner. This runs once in the life of an account. What a moved chest still has
  // here is a copy: its goods were counted with the furniture.
  for (const chest of ctx.db.world_chest.iter()) {
    if (ctx.db.chest_migration_mapping.chestId.find(chest.id) === null && sameAccount(chest.owner, account)) count(ctx.db.world_chest_slot.by_chest.filter(chest.id));
  }
  for (const [itemKind, quantity] of counts) {
    ctx.db.shop_spared.insert({ id: rowId(account, itemKind), account, itemKind, quantity: Math.min(MOST_SPARED, quantity) });
  }
}
