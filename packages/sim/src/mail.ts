import type { BoardPostFields, MailContentDefinition, MailFields } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { villageBoards } from './village-board.js';

/** Mail (wiki Systems/Mail): letters from player to player and from the people of the world, read at any mailbox. Every
 * number and every text of the world is in one content row (`balance`, profile `mail`). */
const MINUTE_MICROS = 60_000_000n;
const DAY_MICROS = 24n * 60n * MINUTE_MICROS;

/** At a mailbox somebody reads, writes and takes parcels; at a post box of a place they also send parcels. */
export const MAILBOX_TAG = 'mail.box';
export const POST_BOX_TAG = 'mail.post';

export function mailFields(registry: ContentRegistry): MailFields | null {
  const row = [...registry.balances.values()].find((entry): entry is MailContentDefinition => entry.retired !== true && 'profile' in entry && entry.profile === 'mail');
  return row?.fields ?? null;
}

/** The terms of the parcel post. The first board that has them speaks for all. */
export function parcelPost(registry: ContentRegistry): BoardPostFields | null {
  return villageBoards(registry).find(({ fields }) => fields.post !== undefined)?.fields.post ?? null;
}

/** What one can do at a placed thing: nothing, or use the mail, and send parcels as well. */
export function mailboxKind(registry: ContentRegistry, definitionId: string): 'box' | 'post' | null {
  const row = registry.objects.get(definitionId as `object:${string}`), tags = row === undefined || row.retired === true ? [] : row.components.identity?.tags ?? [];
  return tags.includes(POST_BOX_TAG) ? 'post' : tags.includes(MAILBOX_TAG) ? 'box' : null;
}

export const besideMailbox = (mail: Pick<MailFields, 'reachTiles'>, box: { readonly tileX: number; readonly tileY: number }, place: { readonly tileX: number; readonly tileY: number }): boolean => (
  Math.max(Math.abs(box.tileX - place.tileX), Math.abs(box.tileY - place.tileY)) <= mail.reachTiles);

const MOST_LINES = 24;
/** Controls, marks that turn the direction of the writing, and signs without a width: they could make a letter look like something else. */
const HIDDEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u;
/** The words as they are kept: plain, without empty lines at the ends and never more than one in between. Null when they cannot go. */
export function letterText(text: string, mostCharacters: number): string | null {
  // Far too long to be a letter: not worth reading.
  if (text.length > mostCharacters * 4) return null;
  const plain = text.normalize('NFC').replace(/\r\n?/gu, '\n').replace(/\t/gu, ' ').replace(/[^\S\n]+(?=\n|$)/gu, '').replace(/\n{3,}/gu, '\n\n').trim();
  return plain === '' || HIDDEN.test(plain) || [...plain].length > mostCharacters || plain.split('\n').length > MOST_LINES ? null : plain;
}

export const mailDay = (nowMicros: bigint): number => Number(nowMicros / DAY_MICROS);

/** What a letter costs and when it is there, or why it cannot go. */
export function planLetter(input: {
  readonly mail: MailFields; readonly nowMicros: bigint; readonly balanceBronze: bigint; readonly express: boolean;
  readonly toSelf: boolean; readonly friends: boolean;
  /** The other has shut out who writes, or takes letters from friends only. */
  readonly shutOut: boolean; readonly friendsOnly: boolean;
  readonly sentToday: number;
  /** Letters of the same writer the other has not read yet, and all the other keeps. */
  readonly unread: number; readonly kept: number;
}): { readonly ok: true; readonly nextBalanceBronze: bigint; readonly arrivesMicros: bigint } | { readonly ok: false; readonly code: string } {
  const { mail } = input, no = (code: string) => ({ ok: false as const, code });
  if (input.toSelf) return no('letter_to_yourself');
  // One word for both: nobody is told that they were shut out.
  if (input.shutOut || (input.friendsOnly && !input.friends)) return no('letter_not_taken');
  if (input.sentToday >= mail.mostPerDay) return no('letters_most_today');
  if (input.unread >= mail.mostUnread) return no('letters_unread');
  if (input.kept >= mail.mostKept) return no('letters_full');
  const price = BigInt(mail.stampBronze + (input.express ? mail.expressBronze : 0));
  if (input.balanceBronze < price) return no('insufficient_funds');
  return { ok: true, nextBalanceBronze: input.balanceBronze - price, arrivesMicros: input.nowMicros + BigInt(input.express ? mail.expressMinutes : mail.minutes) * MINUTE_MICROS };
}

/** The same choice for a parcel that is planned already: express costs more and is there sooner, never later. */
export function hurryParcel(mail: MailFields, plan: { readonly nextBalanceBronze: bigint; readonly arrivesMicros: bigint }, nowMicros: bigint): { readonly nextBalanceBronze: bigint; readonly arrivesMicros: bigint } | null {
  const nextBalanceBronze = plan.nextBalanceBronze - BigInt(mail.expressBronze), sooner = nowMicros + BigInt(mail.expressMinutes) * MINUTE_MICROS;
  return nextBalanceBronze < 0n ? null : { nextBalanceBronze, arrivesMicros: sooner < plan.arrivesMicros ? sooner : plan.arrivesMicros };
}

/** A letter of the world with its gaps filled. Null for a letter that is not in the content, or with a gap nobody filled. */
export function worldLetter(mail: MailFields, id: string, words: Readonly<Record<string, string>>): { readonly from: string; readonly title: string; readonly text: string } | null {
  const letter = mail.letters.find((entry) => entry.id === id);
  if (letter === undefined) return null;
  let whole = true;
  const filled = (text: string) => text.replace(/\{([a-z][a-zA-Z]*)\}/gu, (_gap, key: string) => { if (Object.hasOwn(words, key)) return words[key]!; whole = false; return ''; });
  const title = filled(letter.title), text = filled(letter.text);
  return whole ? { from: letter.from, title, text } : null;
}
