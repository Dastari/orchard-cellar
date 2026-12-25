import {
  boardListByKey, boardListKey, besideBoard, openBoardTurn, planBoardDelivery, storeAfterDelivery, villageBoards,
  type ContainerSnapshot, type ContentRegistry,
} from '@orchard/sim';
import type { WorldReducerContext } from './index.js';

/** The notice board of a village: what the world stores about it. The rules are in `@orchard/sim` (`village-board.ts`),
 * every number is in the content row with the profile `village_board`. */

type Identity = WorldReducerContext['sender'];
type Context = Pick<WorldReducerContext, 'db' | 'timestamp'>;

/** Opens each list whose time is over, or that hangs for the first time. Cheap when nothing is due. */
export function keepVillageBoards(ctx: Context, registry: ContentRegistry): void {
  const nowMicros = ctx.timestamp.microsSinceUnixEpoch, hanging = [...ctx.db.board_order.iter()], live = new Set<string>();
  let changed = false;
  for (const board of villageBoards(registry)) for (const list of board.fields.lists) {
    const key = boardListKey(board, list), old = hanging.filter((order) => order.list === key);
    live.add(key);
    if (old.length > 0 && old.every((order) => nowMicros >= order.sinceMicros && nowMicros < order.untilMicros)) continue;
    const stored = [...ctx.db.village_store.by_list.filter(key)], turn = openBoardTurn(registry, key, list, stored, nowMicros);
    for (const order of old) ctx.db.board_order.id.delete(order.id);
    for (const order of turn.orders) ctx.db.board_order.insert({ ...order });
    for (const row of stored) if (!turn.stocks.some(({ itemKind }) => itemKind === row.itemKind)) ctx.db.village_store.id.delete(row.id);
    for (const stock of turn.stocks) {
      const row = { ...stock, id: `${key}/${stock.itemKind}`, list: key };
      if (ctx.db.village_store.id.find(row.id) === null) ctx.db.village_store.insert(row); else ctx.db.village_store.id.update(row);
    }
    changed = true;
  }
  for (const order of hanging) if (!live.has(order.list)) { ctx.db.board_order.id.delete(order.id); changed = true; }
  // Who brought an order is only kept while the order hangs.
  if (changed) for (const done of [...ctx.db.board_done.iter()]) if (ctx.db.board_order.id.find(done.orderId) === null) ctx.db.board_done.id.delete(done.id);
}

const doneId = (account: Identity, orderId: string): string => `${account.toHexString()}:${orderId}`;

export function ownBoardOrderRows(db: Pick<WorldReducerContext['db'], 'board_order' | 'board_done'>, account: Identity) {
  const done = new Set([...db.board_done.by_account.filter(account)].map(({ orderId }) => orderId));
  return [...db.board_order.iter()].map((order) => ({ ...order, done: done.has(order.id) }));
}

/** Takes the goods, fills the store of the village and writes down who brought them. The caller has checked who asks,
 * and pays: it gets the new bags and purse, and the villager to thank. Throws the reason when it cannot be. */
export function bringBoardOrder(ctx: Context, registry: ContentRegistry, input: {
  readonly account: Identity; readonly orderId: string; readonly expectedTotalBronze: bigint; readonly balanceBronze: bigint;
  readonly place: { readonly spaceId: number; readonly tileX: number; readonly tileY: number };
  readonly containers: Readonly<Record<string, ContainerSnapshot>>;
}, refuse: (code: string) => never) {
  const order = ctx.db.board_order.id.find(input.orderId), found = order === null ? null : boardListByKey(registry, order.list);
  if (order === null || found === null) return refuse('board_order_over');
  if (registry.spaces.get(found.board.fields.space)?.spaceId !== input.place.spaceId || !besideBoard(found.board, input.place)) return refuse('board_out_of_reach');
  const id = doneId(input.account, order.id);
  const plan = planBoardDelivery({ registry, order, done: ctx.db.board_done.id.find(id) !== null, nowMicros: ctx.timestamp.microsSinceUnixEpoch,
    expectedTotalBronze: input.expectedTotalBronze, balanceBronze: input.balanceBronze, containers: input.containers });
  if (!plan.ok) return refuse(plan.code);
  ctx.db.board_done.insert({ id, account: input.account, orderId: order.id });
  const stock = ctx.db.village_store.id.find(`${order.list}/${order.itemKind}`);
  if (stock !== null) ctx.db.village_store.id.update({ ...stock, ...storeAfterDelivery(found.list, stock, order.quantity) });
  return { order, days: found.list.days, npc: registry.npcs.get(found.list.npc), containers: plan.containers, nextBalanceBronze: plan.nextBalanceBronze };
}
