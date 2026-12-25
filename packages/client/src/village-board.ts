import { besideBoard, boardListByKey, coinPurseFromBronze, itemFitsParcel, openVillageWork, TILE_SIZE_FIXED, villageBoards, villageWorkKey, type ContentRegistry, type VillageWorkState } from '@orchard/sim';
import type { GameBoardGifts, GameBoardGroup, GameBoardModel, GameBoardParcels, GameBoardRow, GameParcel } from '@orchard/ui/game';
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
  ['insufficient_funds', 'You do not have that much'], ['gift_too_small', 'That is too little to write down'],
  ['parcel_only_to_friends', 'Parcels go to friends only'], ['parcels_most_waiting', 'No more of your parcels fit into the post'], ['parcel_not_found', 'Somebody has taken it already'],
  ['parcel_on_the_way', 'It is still on its way'], ['parcel_no_room', 'Your bag is full. It waits here'], ['trade_item_unavailable', 'That has moved in your bag. Choose again'],
  ['item_not_tradeable', 'That cannot be sent'], ['container_not_empty', 'Empty it first'],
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

const GIFTS = [1_000n, 10_000n, 100_000n, 1_000_000n], NAMES_ON_THE_BOARD = 12;
export function coinWords(bronze: bigint): string {
  const { gold, silver, bronze: rest } = coinPurseFromBronze(bronze);
  return ([[gold, 'gold'], [silver, 'silver'], [rest, 'bronze']] as const).filter(([count]) => Number(count) > 0).map(([count, unit]) => `${count} ${unit}`).join(' ') || '0 bronze';
}

/** The page with gifts, or nothing for a village without wishes. */
export function boardGifts(board: Board, facts: {
  readonly works: Iterable<VillageWorkState>; readonly purseBronze: bigint;
  readonly own: { readonly totalBronze: bigint; readonly rank: number } | undefined;
  readonly thanks: Iterable<{ readonly name: string; readonly rank: number; readonly place: number }>;
}): GameBoardGifts | undefined {
  const { gifts, thanks, leastGiftBronze } = board.fields;
  if (gifts.length === 0) return undefined;
  const works = [...facts.works], open = openVillageWork(board, works), total = facts.own?.totalBronze ?? 0n, rank = facts.own?.rank ?? 0, next = thanks[rank];
  const done = gifts.filter((gift) => works.find(({ id }) => id === villageWorkKey(board, gift))?.doneMicros !== undefined);
  return {
    wish: open === null ? null : { name: open.name, reason: open.reason, givenBronze: works.find(({ id }) => id === villageWorkKey(board, open))?.givenBronze ?? 0n, costBronze: BigInt(open.costBronze) },
    purseBronze: facts.purseBronze, amounts: GIFTS.filter((bronze) => bronze >= BigInt(leastGiftBronze)).map((bronze) => ({ bronze, label: coinWords(bronze) })),
    you: { totalBronze: total, title: thanks[rank - 1]?.title ?? null, next: next === undefined ? null : { title: next.title, givenBronze: BigInt(next.givenBronze) } },
    done: done.map(({ name }) => name),
    thanks: [...facts.thanks].sort((left, right) => left.place - right.place).slice(0, NAMES_ON_THE_BOARD).flatMap(({ name, rank: held }) => thanks[held - 1] === undefined ? [] : [{ name, title: thanks[held - 1]!.title }]),
  };
}

/** The page with the post, or nothing at a board without one. */
export function boardParcels(registry: ContentRegistry, board: Board, facts: {
  readonly friends: Iterable<{ readonly state: string; readonly name: string; readonly identity: { toHexString(): string } }>;
  readonly parcels: Iterable<{ readonly id: bigint; readonly incoming: boolean; readonly name: string; readonly itemKind: string; readonly quantity: number; readonly durability: number; readonly arrivesMicros: bigint }>;
  readonly cells: Iterable<{ readonly container: string; readonly index: number; readonly itemKind: string; readonly quantity: number; readonly durability: number; readonly contents?: bigint | undefined }>;
  readonly purseBronze: bigint; readonly nowMicros: bigint;
}): GameBoardParcels | undefined {
  const { post } = board.fields;
  if (post === undefined) return undefined;
  const itemName = (kind: string) => registry.items.get(`item:${kind}`)?.displayName ?? kind, rows = [...facts.parcels].sort((left, right) => left.id < right.id ? -1 : 1);
  const shown = ({ id, incoming, name, itemKind, quantity, durability, arrivesMicros }: (typeof rows)[number]): GameParcel => {
    const there = arrivesMicros <= facts.nowMicros, left = boardTimeLeft(arrivesMicros, facts.nowMicros);
    return { id: String(id), itemKind, itemName: itemName(itemKind), quantity, durability, ready: there || !incoming, caption: `${incoming ? 'From' : 'To'} ${name}${there ? incoming ? '' : ', waits for them' : `, ${left}`}` };
  };
  return {
    incoming: rows.filter(({ incoming }) => incoming).map(shown), sent: rows.filter(({ incoming }) => !incoming).map(shown),
    friends: [...facts.friends].filter(({ state }) => state === 'friend').map(({ identity, name }) => ({ id: identity.toHexString(), name })).sort((left, right) => left.name.localeCompare(right.name)),
    bag: [...facts.cells].filter((cell) => (cell.container === 'hotbar' || cell.container === 'backpack') && cell.quantity > 0 && cell.contents === undefined && itemFitsParcel(registry, cell.itemKind))
      .sort((left, right) => (left.container === right.container ? left.index - right.index : left.container === 'hotbar' ? -1 : 1))
      .map(({ container, index, itemKind, quantity, durability }) => ({ id: `${container}:${index}`, itemKind, itemName: itemName(itemKind), quantity, durability })),
    postageBronze: BigInt(post.postageBronze), purseBronze: facts.purseBronze, travelMinutes: post.travelMinutes, full: rows.filter(({ incoming }) => !incoming).length >= post.mostWaiting,
  };
}

/** Tells once when parcels have come: after signing in, and when one arrives while somebody plays. */
export class ParcelNews {
  private session = '';
  private told = new Set<string>();
  read(session: string, parcels: Iterable<{ readonly id: bigint; readonly incoming: boolean; readonly name: string; readonly arrivesMicros: bigint }>, nowMicros: bigint): string | null {
    if (session !== this.session) { this.session = session; this.told = new Set(); }
    const fresh = [...parcels].filter((parcel) => parcel.incoming && parcel.arrivesMicros <= nowMicros && !this.told.has(String(parcel.id)));
    for (const { id } of fresh) this.told.add(String(id));
    return fresh.length === 0 ? null : fresh.length === 1 ? `A parcel from ${fresh[0]!.name} waits at the notice board` : `${fresh.length} parcels wait for you at the notice board`;
  }
}

/** The title of somebody's gifts, for lists of players. */
export function villageTitle(registry: ContentRegistry, rank: number | undefined): string | null {
  return rank === undefined ? null : villageBoards(registry)[0]?.fields.thanks[rank - 1]?.title ?? null;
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
