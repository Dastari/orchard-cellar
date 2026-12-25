import { besideBoard, itemFitsParcel, planParcel, villageBoards, type BoardPostFields, type ContentRegistry } from '@orchard/sim';
import type { Identity } from 'spacetimedb';
import { playedCharacter } from './account-characters.js';
import type { WorldReducerContext } from './index.js';

/** Parcels between friends: what the world stores about them. The rules are in `@orchard/sim` (`parcels.ts`). They go from
 * account to account, so it does not matter which character sends and which one takes. Bags and purse belong to the caller. */

type Context = Pick<WorldReducerContext, 'db' | 'timestamp'>;
type Refuse = (code: string) => never;
type Place = { readonly spaceId: number; readonly tileX: number; readonly tileY: number };
export type ParcelRow = NonNullable<ReturnType<WorldReducerContext['db']['parcel']['id']['find']>>;
type Stack = Pick<ParcelRow, 'itemKind' | 'quantity' | 'durability' | 'lit' | 'label'>;

/** The post of the board somebody stands beside; a board without post, or one out of reach, takes nothing. */
function postBeside(registry: ContentRegistry, id: string, place: Place, refuse: Refuse): BoardPostFields {
  const board = villageBoards(registry).find((candidate) => candidate.id === id);
  if (board?.fields.post === undefined || registry.spaces.get(board.fields.space)?.spaceId !== place.spaceId || !besideBoard(board, place)) return refuse('board_out_of_reach');
  return board.fields.post;
}

const areFriends = (db: WorldReducerContext['db'], me: Identity, other: Identity): boolean => (
  [...db.player_friend.by_asker.filter(me)].some((row) => row.asked.isEqual(other) && row.sinceMicros !== undefined)
  || [...db.player_friend.by_asked.filter(me)].some((row) => row.asker.isEqual(other) && row.sinceMicros !== undefined));

/** Puts a stack in the post and says what is left in the purse. The caller has taken the stack out of the bag, all in one go with this. */
export function sendParcel(ctx: Context, registry: ContentRegistry, input: {
  readonly board: string; readonly place: Place; readonly sender: Identity; readonly recipient: Identity; readonly stack: Stack; readonly balanceBronze: bigint;
}, refuse: Refuse): bigint {
  const { sender, recipient, stack } = input, post = postBeside(registry, input.board, input.place, refuse), nowMicros = ctx.timestamp.microsSinceUnixEpoch;
  if (stack.quantity < 1 || !itemFitsParcel(registry, stack.itemKind)) return refuse('item_not_tradeable');
  const plan = planParcel({ post, friends: areFriends(ctx.db, sender, recipient), waiting: [...ctx.db.parcel.by_sender.filter(sender)].length, balanceBronze: input.balanceBronze, nowMicros });
  if (!plan.ok) return refuse(plan.code);
  ctx.db.parcel.insert({ id: 0n, sender, recipient, itemKind: stack.itemKind, quantity: stack.quantity, durability: stack.durability, lit: stack.lit, label: stack.label, sentMicros: nowMicros, arrivesMicros: plan.arrivesMicros });
  return plan.nextBalanceBronze;
}

/** Takes a parcel out of the post: who it is for once it is there, who sent it at any time. The caller puts the stack into the bag, or everything stays as it was. */
export function takeParcel(ctx: Context, registry: ContentRegistry, input: { readonly board: string; readonly place: Place; readonly account: Identity; readonly id: bigint }, refuse: Refuse): ParcelRow {
  postBeside(registry, input.board, input.place, refuse);
  const parcel = ctx.db.parcel.id.find(input.id), mine = parcel?.sender.isEqual(input.account) === true;
  if (parcel === null || (!mine && !parcel.recipient.isEqual(input.account))) return refuse('parcel_not_found');
  if (!mine && ctx.timestamp.microsSinceUnixEpoch < parcel.arrivesMicros) return refuse('parcel_on_the_way');
  ctx.db.parcel.id.delete(parcel.id);
  return parcel;
}

/** What waits for an account and what it has sent itself, with the name of the other. */
export function ownParcelRows(db: WorldReducerContext['db'], me: Identity) {
  const seen = (parcel: ParcelRow, incoming: boolean) => {
    const { id, itemKind, quantity, durability, lit, label, arrivesMicros } = parcel;
    const name = db.player_public.identity.find(playedCharacter(db, incoming ? parcel.sender : parcel.recipient))?.displayName ?? '';
    return { id, incoming, name, itemKind, quantity, durability, lit, label, arrivesMicros };
  };
  return [...[...db.parcel.by_recipient.filter(me)].map((parcel) => seen(parcel, true)), ...[...db.parcel.by_sender.filter(me)].map((parcel) => seen(parcel, false))];
}
