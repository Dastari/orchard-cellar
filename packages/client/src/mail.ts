import { besideMailbox, itemFitsParcel, mailboxKind, mailFields, parcelPost, TILE_SIZE_FIXED, type ContentRegistry } from '@orchard/sim';
import type { GameLetter, GameMailModel, GameMailParcels, GameParcel } from '@orchard/ui/game';
import type { ObjectPresentationRow } from './content/object-presentation.js';
import type { FailureWording } from './failure-wording.js';
import { boardTimeLeft } from './village-board.js';
import type { WorldInteraction } from './world-interactions.js';

/** A letter as the world sends it: the words only once it was opened. */
export interface MailLetterRow {
  readonly id: bigint; readonly name: string; readonly from: string; readonly title: string; readonly text: string; readonly read: boolean;
  readonly arrivesMicros: bigint; readonly billBronze: bigint; readonly paid: boolean; readonly writer?: unknown;
}
export interface MailParcelRow { readonly id: bigint; readonly incoming: boolean; readonly name: string; readonly itemKind: string; readonly quantity: number; readonly durability: number; readonly arrivesMicros: bigint }
type Point = { readonly x: number; readonly y: number };
/** What stands somewhere and may be a mailbox. */
export interface MailPlaced extends ObjectPresentationRow { readonly id: bigint; readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly carriedBy?: unknown }

export const MAIL_FAILURES: FailureWording = [
  ['letter_text', 'That is too long, or has signs in it that cannot be sent'], ['letter_no_such_name', 'Nobody of that name is known here'], ['letter_name_twice', 'More than one has that name. Choose a friend, or answer a letter'],
  ['letter_to_yourself', 'That would be a letter to yourself'], ['letter_not_taken', 'They take no letters from you'], ['letters_most_today', 'That is enough for today. The post takes more tomorrow'],
  ['letters_unread', 'They have not read your last letters yet'], ['letters_full', 'Their box is full'], ['letter_not_found', 'That letter is not here any more'],
  ['letter_bill_open', 'Pay it first'], ['letter_bill_paid', 'That is paid already'], ['letter_no_bill', 'There is nothing to pay'], ['letter_from_the_world', 'That cannot be shut out'],
  ['mailbox_out_of_reach', 'Go back to the mailbox first'], ['no_mail_here', 'No post comes here'], ['parcel_only_at_post', 'Parcels go out from the post box in the village'],
  ['parcel_only_to_friends', 'Parcels go to friends only'], ['parcels_most_waiting', 'No more of your parcels fit into the post'], ['parcel_not_found', 'Somebody has taken it already'],
  ['parcel_on_the_way', 'It is still on its way'], ['parcel_no_room', 'Your bag is full. It waits here'], ['trade_item_unavailable', 'That has moved in your bag. Choose again'],
  ['item_not_tradeable', 'That cannot be sent'], ['container_not_empty', 'Empty it first'], ['insufficient_funds', 'You do not have that much'],
  ['mounted_action_forbidden', 'Get off first'], ['descent_inventory_locked', 'Finish your Delve first'],
];

const DAY = 24n * 3_600_000_000n;
export function letterAge(arrivedMicros: bigint, nowMicros: bigint): string {
  const days = nowMicros > arrivedMicros ? nowMicros / DAY - arrivedMicros / DAY : 0n;
  return days === 0n ? 'today' : days === 1n ? 'yesterday' : `${days} days ago`;
}
/** Who wrote it: a player by the name they have now, somebody who lives in the world, or a guild. */
export function letterFrom(registry: ContentRegistry, { from, name }: Pick<MailLetterRow, 'from' | 'name'>): string {
  const known = from.startsWith('npc:') ? registry.npcs.get(from as `npc:${string}`)?.displayName : from.startsWith('guild:') ? registry.guilds.get(from as `guild:${string}`)?.displayName : name;
  return known === undefined || known === '' ? 'Somebody' : known;
}

export function mailModel(registry: ContentRegistry, kind: 'box' | 'post', facts: {
  readonly letters: Iterable<MailLetterRow>; readonly parcels: Iterable<MailParcelRow>;
  readonly friends: Iterable<{ readonly state: string; readonly name: string; readonly identity: { toHexString(): string } }>;
  readonly shutOut: Iterable<{ readonly id: bigint; readonly name: string }>; readonly friendsOnly: boolean;
  readonly cells: Iterable<{ readonly container: string; readonly index: number; readonly itemKind: string; readonly quantity: number; readonly durability: number; readonly contents?: bigint | undefined }>;
  readonly purseBronze: bigint; readonly nowMicros: bigint;
}): GameMailModel | null {
  const mail = mailFields(registry), post = parcelPost(registry);
  if (mail === null || post === null) return null;
  const { nowMicros, purseBronze } = facts, all = [...facts.letters], here = all.filter(({ arrivesMicros }) => arrivesMicros <= nowMicros);
  const itemName = (id: string) => registry.items.get(`item:${id}`)?.displayName ?? id, rows = [...facts.parcels].sort((left, right) => left.id < right.id ? -1 : 1);
  const express = { bronze: BigInt(mail.expressBronze), minutes: mail.expressMinutes };
  const friends = [...facts.friends].filter(({ state }) => state === 'friend').map(({ identity, name }) => ({ id: identity.toHexString(), name })).sort((left, right) => left.name.localeCompare(right.name));
  const parcel = ({ id, incoming, name, itemKind, quantity, durability, arrivesMicros }: MailParcelRow): GameParcel => {
    const there = arrivesMicros <= nowMicros;
    return { id: String(id), itemKind, itemName: itemName(itemKind), quantity, durability, ready: there || !incoming, caption: `${incoming ? 'From' : 'To'} ${name}${there ? incoming ? '' : ', waits for them' : `, ${boardTimeLeft(arrivesMicros, nowMicros)}`}` };
  };
  const parcels: GameMailParcels = {
    incoming: rows.filter(({ incoming }) => incoming).map(parcel), sent: rows.filter(({ incoming }) => !incoming).map(parcel), friends, sends: kind === 'post',
    bag: [...facts.cells].filter((cell) => (cell.container === 'hotbar' || cell.container === 'backpack') && cell.quantity > 0 && cell.contents === undefined && itemFitsParcel(registry, cell.itemKind))
      .sort((left, right) => (left.container === right.container ? left.index - right.index : left.container === 'hotbar' ? -1 : 1))
      .map(({ container, index, itemKind, quantity, durability }) => ({ id: `${container}:${index}`, itemKind, itemName: itemName(itemKind), quantity, durability })),
    postageBronze: BigInt(post.postageBronze), purseBronze, travelMinutes: post.travelMinutes, express, full: rows.filter(({ incoming }) => !incoming).length >= post.mostWaiting,
  };
  return {
    title: kind === 'post' ? 'Post box' : 'Mailbox', coming: all.length - here.length, purseBronze, friendsOnly: facts.friendsOnly, parcels,
    letters: here.sort((left, right) => left.arrivesMicros === right.arrivesMicros ? left.id > right.id ? -1 : 1 : left.arrivesMicros > right.arrivesMicros ? -1 : 1).map((row): GameLetter => ({
      id: String(row.id), from: letterFrom(registry, row), title: row.title, when: letterAge(row.arrivesMicros, nowMicros), read: row.read, text: row.text,
      bill: row.billBronze === 0n ? null : { bronze: row.billBronze, paid: row.paid }, player: row.writer !== undefined })),
    write: { friends: friends.map(({ name }) => name), stampBronze: BigInt(mail.stampBronze), minutes: mail.minutes, express, mostCharacters: mail.mostCharacters },
    shutOut: [...facts.shutOut].map(({ id, name }) => ({ id: String(id), name })),
  };
}

const tileOf = ({ x, y }: Point) => ({ tileX: Math.floor(x / TILE_SIZE_FIXED), tileY: Math.floor(y / TILE_SIZE_FIXED) });
/** How the world names a mailbox. */
export const mailboxId = (placed: { readonly id: bigint }): string => `mailbox:${placed.id}`;

/** The mailboxes that stand in a space, told apart once for each state of the things in it. */
export class Mailboxes {
  private registry: ContentRegistry | null = null; private revision: number | undefined; private spaceId = -1;
  private boxes: readonly { readonly placed: MailPlaced; readonly kind: 'box' | 'post' }[] = [];
  private waits = false; private flags: ReadonlyMap<bigint, ObjectPresentationRow> = new Map();
  /** Whoever keeps shadows looks here for a flag that moved. */ turn = 0;

  here(registry: ContentRegistry, placeables: Iterable<MailPlaced> & { readonly revision?: number }, spaceId: number): Mailboxes['boxes'] {
    if (registry !== this.registry || spaceId !== this.spaceId || placeables.revision === undefined || placeables.revision !== this.revision) {
      this.registry = registry; this.spaceId = spaceId; this.revision = placeables.revision;
      this.boxes = [...placeables].flatMap((placed) => { const kind = placed.spaceId !== spaceId || placed.carriedBy !== undefined ? null : mailboxKind(registry, placed.definitionId ?? ''); return kind === null ? [] : [{ placed, kind }]; });
      this.raise(this.waits);
    }
    return this.boxes;
  }
  /** The flag is up for who has something to fetch, at every box they pass, and nobody else sees it. */
  altered(waits: boolean, others: ReadonlyMap<bigint, ObjectPresentationRow>): ReadonlyMap<bigint, ObjectPresentationRow> {
    if (waits !== this.waits) this.raise(waits);
    return this.flags.size === 0 ? others : others.size === 0 ? this.flags : new Map([...this.flags, ...others]);
  }
  private raise(waits: boolean): void {
    if (waits !== this.waits) this.turn += 1;
    this.waits = waits;
    this.flags = new Map(waits ? this.boxes.map(({ placed }) => [placed.id, { ...placed, stateJson: '{"mail":true}' }]) : []);
  }
}

export function mailWaits(letters: Iterable<Pick<MailLetterRow, 'read' | 'arrivesMicros'>>, parcels: Iterable<Pick<MailParcelRow, 'incoming' | 'arrivesMicros'>>, nowMicros: bigint): boolean {
  for (const { read, arrivesMicros } of letters) if (!read && arrivesMicros <= nowMicros) return true;
  for (const { incoming, arrivesMicros } of parcels) if (incoming && arrivesMicros <= nowMicros) return true;
  return false;
}

export function besideMailboxAt(registry: ContentRegistry, box: { readonly tileX: number; readonly tileY: number }, player: Point): boolean {
  const mail = mailFields(registry);
  return mail !== null && besideMailbox(mail, box, tileOf(player));
}
export function mailInteractions(registry: ContentRegistry, boxes: Mailboxes['boxes'], player: Point, use: (id: string) => void): readonly WorldInteraction<never>[] {
  return boxes.filter(({ placed }) => besideMailboxAt(registry, placed, player)).map(({ placed, kind }) => ({
    kind: 'mailbox', stableId: mailboxId(placed), x: placed.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: placed.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2,
    prompt: kind === 'post' ? '[E] Post box' : '[E] Mailbox', activate: () => use(mailboxId(placed)),
  }));
}

/** Tells once what has come: after signing in, and when something arrives while somebody plays. */
export class MailNews {
  private session = '';
  private told = new Set<string>();
  read(session: string, registry: ContentRegistry, letters: Iterable<MailLetterRow>, parcels: Iterable<Pick<MailParcelRow, 'id' | 'incoming' | 'name' | 'arrivesMicros'>>, nowMicros: bigint): string | null {
    if (session !== this.session) { this.session = session; this.told = new Set(); }
    const fresh = [
      ...[...letters].filter((row) => !row.read && row.arrivesMicros <= nowMicros).map((row) => ({ key: `letter:${row.id}`, text: `A letter from ${letterFrom(registry, row)}` })),
      ...[...parcels].filter((row) => row.incoming && row.arrivesMicros <= nowMicros).map((row) => ({ key: `parcel:${row.id}`, text: `A parcel from ${row.name}` })),
    ].filter(({ key }) => !this.told.has(key));
    for (const { key } of fresh) this.told.add(key);
    return fresh.length === 0 ? null : fresh.length === 1 ? `${fresh[0]!.text} waits at the mailbox` : `${fresh.length} letters and parcels wait for you at the mailbox`;
  }
}
