import { besideBoard, boardListByKey, TILE_SIZE_FIXED, villageBoards, type ContentRegistry } from '@orchard/sim';
import type { GameBoardGroup, GameBoardModel, GameBoardRow } from '@orchard/ui/game';
import type { FailureWording } from './failure-wording.js';
import type { WorldInteraction } from './world-interactions.js';

/** An order as the world sends it: the same for everybody, except whether this account has brought it. */
export interface BoardOrderRow {
  readonly id: string; readonly list: string; readonly itemKind: string; readonly quantity: number; readonly totalBronze: bigint;
  readonly untilMicros: bigint; readonly done: boolean;
}
type Point = { readonly x: number; readonly y: number };
type Board = ReturnType<typeof villageBoards>[number];

export const BOARD_FAILURES: FailureWording = [
  ['board_order_over', 'That order is gone. New ones hang on the board'], ['board_order_done', 'You have brought this one already'],
  ['board_out_of_reach', 'Go back to the notice board first'], ['sale_quantity_missing', 'You do not carry enough of it'],
  ['order_quote_changed', 'The price has changed. Look again'], ['wallet_full', 'Your purse cannot hold more'],
  ['mounted_action_forbidden', 'Get off first'], ['descent_inventory_locked', 'Finish your Delve first'],
];

const HOUR = 3_600_000_000n;
export function boardTimeLeft(untilMicros: bigint, nowMicros: bigint): string {
  const left = untilMicros > nowMicros ? untilMicros - nowMicros : 0n;
  const [count, unit] = left >= 48n * HOUR ? [left / (24n * HOUR), 'day'] : left >= HOUR ? [left / HOUR, 'hour'] : [left / 60_000_000n + 1n, 'minute'];
  return `${count} ${unit}${count === 1n ? '' : 's'} left`;
}

/** What the window shows: the orders of the day first, then those of the week, in the order of the content. */
export function boardModel(registry: ContentRegistry, board: Board, orders: Iterable<BoardOrderRow>,
  cells: Iterable<{ readonly container: string; readonly itemKind: string; readonly quantity: number }>, nowMicros: bigint): GameBoardModel {
  const carried = new Map<string, number>();
  for (const cell of cells) if (cell.container === 'hotbar' || cell.container === 'backpack') carried.set(cell.itemKind, (carried.get(cell.itemKind) ?? 0) + cell.quantity);
  const groups = new Map<number, { until: bigint; rows: { at: number; row: GameBoardRow }[] }>();
  for (const order of orders) {
    const found = boardListByKey(registry, order.list);
    if (found === null || found.board.id !== board.id || order.untilMicros <= nowMicros) continue;
    const { list } = found, group = groups.get(list.days) ?? { until: order.untilMicros, rows: [] };
    group.rows.push({ at: board.fields.lists.indexOf(list), row: {
      id: order.id, itemKind: order.itemKind, itemName: registry.items.get(`item:${order.itemKind}`)?.displayName ?? order.itemKind,
      quantity: order.quantity, carried: carried.get(order.itemKind) ?? 0, totalBronze: order.totalBronze, done: order.done,
      from: registry.npcs.get(list.npc)?.displayName ?? 'The village', reason: list.reason,
    } });
    groups.set(list.days, group);
  }
  return { title: 'Notice board', groups: [...groups].sort(([left], [right]) => left - right).map(([days, { until, rows }]): GameBoardGroup => ({
    title: days === 1 ? 'Today' : days === 7 ? 'This week' : `For ${days} days`, left: boardTimeLeft(until, nowMicros),
    rows: rows.sort((left, right) => left.at - right.at || (left.row.id < right.row.id ? -1 : 1)).map(({ row }) => row),
  })) };
}

export function boardsHere(registry: ContentRegistry, spaceId: number): readonly Board[] {
  return villageBoards(registry).filter(({ fields }) => registry.spaces.get(fields.space)?.spaceId === spaceId);
}

export function besideBoardAt(board: Board, place: Point): boolean {
  return besideBoard(board, { tileX: Math.floor(place.x / TILE_SIZE_FIXED), tileY: Math.floor(place.y / TILE_SIZE_FIXED) });
}

export function boardInteractions(registry: ContentRegistry, spaceId: number, player: Point, read: (board: Board) => void): readonly WorldInteraction<never>[] {
  return boardsHere(registry, spaceId).filter((board) => besideBoardAt(board, player)).map((board) => ({
    kind: 'village-board', stableId: `village-board:${board.id}`,
    x: board.fields.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: (board.fields.tileY + 1) * TILE_SIZE_FIXED,
    prompt: '[E] Read the notice board', activate: () => read(board),
  }));
}
