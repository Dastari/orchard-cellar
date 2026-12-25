import type { BoardListFields, BoardOrderChoice, VillageBoardContentDefinition } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { runtimeItemEconomy } from './content/runtime.js';
import type { ContainerSnapshot } from './item-containers.js';
import { planOrderGoods } from './village-orders.js';

/** The notice board of a village (wiki Systems/Village Board). One content row (`balance`, profile `village_board`) names
 * what the village may ask for. The village keeps a store of each of these goods: every delivery by anybody fills it and
 * every turn of the board uses some up. A new turn asks for what is shortest, and pays the more the emptier the store
 * is, always between the two percents of the row. An order keeps its price while it hangs, and each player can bring it once. */
export interface VillageStoreStock {
  readonly itemKind: string;
  readonly quantity: number;
  /** The turn at whose start the quantity was counted. */
  readonly sinceMicros: bigint;
  /** When the board last asked for it; zero for never. */
  readonly askedMicros: bigint;
}

export interface BoardOrder {
  /** The same for everybody, and never used again. */
  readonly id: string;
  readonly list: string;
  readonly itemKind: string;
  readonly quantity: number;
  /** Everything the order pays, the worth of the goods included. */
  readonly totalBronze: bigint;
  readonly sinceMicros: bigint;
  readonly untilMicros: bigint;
}

const DAY_MICROS = 24n * 3_600_000_000n;
/** 1 January 1970 was a Thursday; counted from three days before it, weeks begin on Monday. */
const MONDAY = 3n * DAY_MICROS;

export function villageBoards(registry: ContentRegistry): readonly VillageBoardContentDefinition[] {
  return [...registry.balances.values()].filter((row): row is VillageBoardContentDefinition => (
    row.retired !== true && 'profile' in row && row.profile === 'village_board'));
}

/** Lists of different boards never share a store or a row. */
export const boardListKey = (board: VillageBoardContentDefinition, list: Pick<BoardListFields, 'id'>): string => (
  `${board.id.slice('balance:'.length)}/${list.id}`);

export function boardListByKey(registry: ContentRegistry, key: string): { readonly board: VillageBoardContentDefinition; readonly list: BoardListFields } | null {
  for (const board of villageBoards(registry)) for (const list of board.fields.lists) if (boardListKey(board, list) === key) return { board, list };
  return null;
}

export function boardTurn(list: Pick<BoardListFields, 'days'>, nowMicros: bigint): { readonly sinceMicros: bigint; readonly untilMicros: bigint } {
  const long = BigInt(list.days) * DAY_MICROS, sinceMicros = (nowMicros + MONDAY) / long * long - MONDAY;
  return { sinceMicros, untilMicros: sinceMicros + long };
}

const kindOf = (choice: BoardOrderChoice): string => choice.item.slice('item:'.length);
const storeRoom = (list: BoardListFields, choice: BoardOrderChoice): number => list.fullOrders * choice.quantity;

/** What an order pays now: the worth of the goods and the bonus, by how empty the store is, in steps of five percent. */
export function boardOrderPrice(registry: ContentRegistry, list: BoardListFields, choice: BoardOrderChoice, stored: number): bigint | null {
  const sell = runtimeItemEconomy(registry, kindOf(choice))?.sellPriceBronze;
  if (sell === undefined || !Number.isSafeInteger(sell) || sell < 0) return null;
  const empty = 1 - Math.min(1, Math.max(0, stored / storeRoom(list, choice)));
  const percent = Math.round((list.leastPercent + (list.mostPercent - list.leastPercent) * empty) / 5) * 5;
  return BigInt(Math.floor((sell * choice.quantity + choice.bonusBronze) * percent / 100));
}

/** Goods equally short take turns: the one asked for longest ago first, and at the very start an order nobody can guess from the file. */
function lot(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 0x01000193) >>> 0;
  return value;
}

/** Turns the board: what the village has used since the store was last counted, and the orders for the turn that is now. */
export function openBoardTurn(registry: ContentRegistry, key: string, list: BoardListFields, stocks: readonly VillageStoreStock[], nowMicros: bigint): {
  readonly orders: readonly BoardOrder[]; readonly stocks: readonly VillageStoreStock[];
} {
  const turn = boardTurn(list, nowMicros), long = BigInt(list.days) * DAY_MICROS;
  const goods = list.choices.map((choice) => {
    const itemKind = kindOf(choice), row = stocks.find((entry) => entry.itemKind === itemKind);
    const turns = row === undefined ? 0n : (turn.sinceMicros - row.sinceMicros) / long;
    const used = turns > 1_000n ? Number.MAX_SAFE_INTEGER : Math.max(0, Number(turns)) * list.usedOrders * choice.quantity;
    const quantity = Math.max(0, Math.min(storeRoom(list, choice), row?.quantity ?? 0) - used);
    return { choice, itemKind, quantity, askedMicros: row?.askedMicros ?? 0n, fill: quantity / storeRoom(list, choice), totalBronze: boardOrderPrice(registry, list, choice, quantity) };
  });
  const asked = goods.filter(({ totalBronze }) => totalBronze !== null).sort((left, right) => left.fill - right.fill
    || (left.askedMicros < right.askedMicros ? -1 : left.askedMicros > right.askedMicros ? 1 : 0)
    || lot(`${key}:${turn.sinceMicros}:${left.itemKind}`) - lot(`${key}:${turn.sinceMicros}:${right.itemKind}`)).slice(0, list.posted);
  return {
    orders: asked.map(({ choice, itemKind, totalBronze }) => ({ id: `${key}/${turn.sinceMicros / DAY_MICROS}/${itemKind}`, list: key,
      itemKind, quantity: choice.quantity, totalBronze: totalBronze!, ...turn })),
    stocks: goods.map((entry) => ({ itemKind: entry.itemKind, quantity: entry.quantity, sinceMicros: turn.sinceMicros,
      askedMicros: asked.includes(entry) ? turn.sinceMicros : entry.askedMicros })),
  };
}

/** What lies in the store after a delivery. More than a full store is given away in the village. */
export function storeAfterDelivery(list: BoardListFields, stock: VillageStoreStock, quantity: number): VillageStoreStock {
  const choice = list.choices.find((entry) => kindOf(entry) === stock.itemKind);
  return choice === undefined ? stock : { ...stock, quantity: Math.min(storeRoom(list, choice), stock.quantity + quantity) };
}

export function besideBoard(board: VillageBoardContentDefinition, place: { readonly tileX: number; readonly tileY: number }): boolean {
  const { tileX, tileY, reachTiles } = board.fields;
  return Math.max(Math.abs(place.tileX - tileX), Math.abs(place.tileY - tileY)) <= reachTiles;
}

const U64_MAX = (1n << 64n) - 1n;
/** What handing over an order does to the bags and the purse, or why it cannot be. */
export function planBoardDelivery(input: {
  readonly registry: ContentRegistry; readonly order: BoardOrder; readonly done: boolean; readonly nowMicros: bigint;
  readonly expectedTotalBronze: bigint; readonly balanceBronze: bigint; readonly containers: Readonly<Record<string, ContainerSnapshot>>;
}): { readonly ok: true; readonly containers: Readonly<Record<string, ContainerSnapshot>>; readonly nextBalanceBronze: bigint }
  | { readonly ok: false; readonly code: string } {
  const { order } = input, fail = (code: string) => ({ ok: false as const, code });
  if (input.done) return fail('board_order_done');
  if (input.nowMicros < order.sinceMicros || input.nowMicros >= order.untilMicros) return fail('board_order_over');
  if (input.expectedTotalBronze !== order.totalBronze) return fail('order_quote_changed');
  if (input.balanceBronze < 0n || input.balanceBronze > U64_MAX - order.totalBronze) return fail('wallet_full');
  const goods = planOrderGoods(input.registry, input.containers, order.itemKind, order.quantity);
  return goods.ok ? { ok: true, containers: goods.containers, nextBalanceBronze: input.balanceBronze + order.totalBronze } : fail(goods.code);
}
