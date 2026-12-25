import { besideMailbox, letterText, mailboxKind, mailDay, mailFields, planLetter, SURVIVAL_CHUNK_TILES, worldLetter, type ContentRegistry, type MailFields } from '@orchard/sim';
import type { Identity } from 'spacetimedb';
import { accountOf, playedCharacter } from './account-characters.js';
import { areFriends } from './friends.js';
import type { WorldReducerContext } from './index.js';

/** Letters and mailboxes: what the world stores about them. The rules are in `@orchard/sim` (`mail.ts`), every number and
 * every text of the world in the content row with the profile `mail`. Letters go from account to account, and only the
 * one who gets a letter ever sees it again. Purses belong to the caller. */

type Db = WorldReducerContext['db'];
type Context = Pick<WorldReducerContext, 'db' | 'timestamp'>;
type Refuse = (code: string) => never;
type Place = { readonly spaceId: number; readonly tileX: number; readonly tileY: number };
export type LetterRow = NonNullable<ReturnType<Db['letter']['id']['find']>>;

const MAILBOX = 'mailbox:';
/** How the bindings name a mailbox: beside the id of a notice board, which has none of its own. */
export const isMailboxId = (id: string): boolean => id.startsWith(MAILBOX);
const mailOf = (registry: ContentRegistry, refuse: Refuse): MailFields => mailFields(registry) ?? refuse('no_mail_here');

/** What can be done at the mailbox somebody stands beside. */
export function mailboxBeside(db: Db, registry: ContentRegistry, id: string, place: Place, refuse: Refuse): 'box' | 'post' {
  const number = /^mailbox:(\d{1,20})$/u.exec(id)?.[1], row = number === undefined || BigInt(number) >= 1n << 64n ? null : db.world_placeable.id.find(BigInt(number));
  const kind = row === null || row.carriedBy !== undefined || row.spaceId !== place.spaceId || !besideMailbox(mailOf(registry, refuse), row, place) ? null : mailboxKind(registry, row.definitionId);
  return kind ?? refuse('mailbox_out_of_reach');
}

const lettersOf = (db: Db, account: Identity): LetterRow[] => [...db.letter.by_recipient.filter(account)];
const choiceOf = (db: Db, account: Identity) => db.mail_choice.account.find(account) ?? { account, friendsOnly: false, sentDay: 0, sent: 0 };
const isShutOut = (db: Db, account: Identity, writer: Identity) => [...db.mail_shut_out.by_account.filter(account)].find((row) => row.writer.isEqual(writer));

/** Finds a person by the name of any of their characters. */
export function accountByName(db: Db, name: string, refuse: Refuse): Identity {
  const plain = (text: string) => text.normalize('NFC').trim().toLowerCase(), wanted = plain(name);
  const found = wanted === '' ? [] : [...db.player_public.iter()].filter(({ displayName }) => plain(displayName) === wanted).map(({ identity }) => accountOf(identity));
  const first = found[0];
  if (first === undefined) return refuse('letter_no_such_name');
  return found.every((other) => other.isEqual(first)) ? first : refuse('letter_name_twice');
}

/** Puts a letter in the post and says what is left in the purse. */
export function writeLetter(ctx: Context, registry: ContentRegistry, input: {
  readonly sender: Identity; readonly recipient: Identity; readonly text: string; readonly express: boolean; readonly balanceBronze: bigint;
}, refuse: Refuse): bigint {
  const { db } = ctx, { sender, recipient } = input, mail = mailOf(registry, refuse), nowMicros = ctx.timestamp.microsSinceUnixEpoch, day = mailDay(nowMicros);
  const text = letterText(input.text, mail.mostCharacters);
  if (text === null) return refuse('letter_text');
  const own = choiceOf(db, sender), sentToday = own.sentDay === day ? own.sent : 0, theirs = lettersOf(db, recipient).filter((letter) => letter.sender !== undefined);
  const plan = planLetter({ mail, nowMicros, balanceBronze: input.balanceBronze, express: input.express, toSelf: sender.isEqual(recipient), friends: areFriends(db, sender, recipient),
    shutOut: isShutOut(db, recipient, sender) !== undefined, friendsOnly: choiceOf(db, recipient).friendsOnly, sentToday,
    unread: theirs.filter((letter) => letter.readMicros === undefined && letter.sender!.isEqual(sender)).length, kept: theirs.length });
  if (!plan.ok) return refuse(plan.code);
  keepChoice(db, { ...own, sentDay: day, sent: sentToday + 1 });
  db.letter.insert({ id: 0n, recipient, sender, from: '', title: '', text, sentMicros: nowMicros, arrivesMicros: plan.arrivesMicros, readMicros: undefined, billBronze: 0n, billKey: '', paidMicros: undefined });
  return plan.nextBalanceBronze;
}

/** A letter of the world: from somebody who lives there or from a guild, with a text of the content. It costs nothing, comes by
 * ordinary post and reaches everybody. With a bill it asks for coins; `key` is how who sent it asks whether it was paid (`billState`).
 * Says whether it went: a letter that is not in the content, or has a gap nobody filled, does not. */
export function sendWorldLetter(ctx: Context, registry: ContentRegistry, input: {
  readonly recipient: Identity; readonly letter: string; readonly words?: Readonly<Record<string, string>>; readonly from?: `npc:${string}` | `guild:${string}`;
  readonly bill?: { readonly key: string; readonly bronze: bigint };
}): boolean {
  const mail = mailFields(registry), letter = mail === null ? null : worldLetter(mail, input.letter, input.words ?? {});
  if (mail === null || letter === null || (input.bill !== undefined && (input.bill.key === '' || input.bill.bronze < 1n))) return false;
  const { db } = ctx, nowMicros = ctx.timestamp.microsSinceUnixEpoch, kept = lettersOf(db, input.recipient).filter((row) => row.sender === undefined);
  if (input.bill !== undefined && kept.some((row) => row.billKey === input.bill!.key)) return false;
  // The world has a drawer of its own: when it is full the oldest letter goes that was read or has no bill to pay.
  if (kept.length >= mail.mostKept) {
    const done = kept.filter(({ billKey, paidMicros }) => billKey === '' || paidMicros !== undefined).sort((left, right) => Number(left.readMicros === undefined) - Number(right.readMicros === undefined) || (left.id < right.id ? -1 : 1));
    if (done[0] !== undefined) db.letter.id.delete(done[0].id);
  }
  db.letter.insert({ id: 0n, recipient: input.recipient, sender: undefined, from: input.from ?? letter.from, title: letter.title, text: letter.text, sentMicros: nowMicros,
    arrivesMicros: nowMicros + BigInt(mail.minutes) * 60_000_000n, readMicros: undefined, billBronze: input.bill?.bronze ?? 0n, billKey: input.bill?.key ?? '', paidMicros: undefined });
  return true;
}

/** What became of a bill: still open, paid, or not there (never sent, or thrown away after it was paid). */
export function billState(db: Db, account: Identity, key: string): 'open' | 'paid' | null {
  const row = lettersOf(db, account).find((letter) => letter.sender === undefined && letter.billKey === key && key !== '');
  return row === undefined ? null : row.paidMicros === undefined ? 'open' : 'paid';
}

/** Takes back the letter with a bill nobody has to pay any more, wherever it is. One that was paid stays. */
export function withdrawBill(db: Db, account: Identity, key: string): boolean {
  const row = lettersOf(db, account).find((letter) => letter.sender === undefined && letter.billKey === key && key !== '' && letter.paidMicros === undefined);
  return row !== undefined && db.letter.id.delete(row.id);
}

/** Who wants to know that a bill was paid: by the part of its key before the first `:`, in the same action as the payment. */
export type BillsPaid = Readonly<Record<string, (ctx: WorldReducerContext, registry: ContentRegistry, key: string) => void>>;
export function tellBillPaid(ctx: WorldReducerContext, registry: ContentRegistry, bills: BillsPaid, key: string): void {
  const kind = key.split(':', 1)[0]!;
  if (Object.hasOwn(bills, kind)) bills[kind]!(ctx, registry, key);
}

/** A letter of an account that has come. One on its way does not exist for who waits for it. */
function letterHere(ctx: Context, account: Identity, id: bigint, refuse: Refuse): LetterRow {
  const letter = ctx.db.letter.id.find(id);
  if (letter === null || !letter.recipient.isEqual(account) || ctx.timestamp.microsSinceUnixEpoch < letter.arrivesMicros) return refuse('letter_not_found');
  return letter;
}

export function openLetter(ctx: Context, account: Identity, id: bigint, refuse: Refuse): void {
  const letter = letterHere(ctx, account, id, refuse);
  if (letter.readMicros === undefined) ctx.db.letter.id.update({ ...letter, readMicros: ctx.timestamp.microsSinceUnixEpoch });
}

export function dropLetter(ctx: Context, account: Identity, id: bigint, refuse: Refuse): void {
  const letter = letterHere(ctx, account, id, refuse);
  if (letter.billKey !== '' && letter.paidMicros === undefined) return refuse('letter_bill_open');
  ctx.db.letter.id.delete(id);
}

/** Pays the bill in a letter and says what is left in the purse, and what was paid for. */
export function payLetterBill(ctx: Context, account: Identity, id: bigint, balanceBronze: bigint, refuse: Refuse): { readonly balanceBronze: bigint; readonly bronze: bigint; readonly key: string } {
  const letter = letterHere(ctx, account, id, refuse), nowMicros = ctx.timestamp.microsSinceUnixEpoch;
  if (letter.billKey === '') return refuse('letter_no_bill');
  if (letter.paidMicros !== undefined) return refuse('letter_bill_paid');
  if (balanceBronze < letter.billBronze) return refuse('insufficient_funds');
  ctx.db.letter.id.update({ ...letter, paidMicros: nowMicros, readMicros: letter.readMicros ?? nowMicros });
  return { balanceBronze: balanceBronze - letter.billBronze, bronze: letter.billBronze, key: letter.billKey };
}

function keepChoice(db: Db, row: ReturnType<typeof choiceOf>): void {
  if (db.mail_choice.account.find(row.account) === null) db.mail_choice.insert(row); else db.mail_choice.account.update(row);
}
export function setFriendsOnly(db: Db, account: Identity, friendsOnly: boolean): void { keepChoice(db, { ...choiceOf(db, account), friendsOnly }); }

/** No more letters from who wrote this one. What they wrote before stays until it is thrown away. */
export function shutOutWriter(ctx: Context, account: Identity, id: bigint, refuse: Refuse): void {
  const { sender } = letterHere(ctx, account, id, refuse);
  if (sender === undefined) return refuse('letter_from_the_world');
  if (isShutOut(ctx.db, account, sender) === undefined) ctx.db.mail_shut_out.insert({ id: 0n, account, writer: sender });
}
export function letWriterIn(db: Db, account: Identity, id: bigint, refuse: Refuse): void {
  const row = db.mail_shut_out.id.find(id);
  if (row === null || !row.account.isEqual(account)) return refuse('letter_no_such_name');
  db.mail_shut_out.id.delete(id);
}

const nameOf = (db: Db, account: Identity): string => db.player_public.identity.find(playedCharacter(db, account))?.displayName ?? '';
/** The letters of an account. The words come with the letter only once it was opened at a mailbox. */
export function ownLetterRows(db: Db, account: Identity) {
  return lettersOf(db, account).map(({ id, sender, from, title, text, sentMicros, arrivesMicros, readMicros, billBronze, paidMicros }) => ({
    id, writer: sender === undefined ? undefined : playedCharacter(db, sender), name: sender === undefined ? '' : nameOf(db, sender), from, title,
    text: readMicros === undefined ? '' : text, read: readMicros !== undefined, sentMicros, arrivesMicros, billBronze, paid: paidMicros !== undefined }));
}
export function ownShutOutRows(db: Db, account: Identity) {
  return [...db.mail_shut_out.by_account.filter(account)].map(({ id, writer }) => ({ id, name: nameOf(db, writer) }));
}

/** Puts up the post boxes of the content where none stands yet, when nothing and nobody is in the way. The world owns them, so nobody can take one. */
export function raisePostBoxes(ctx: Pick<WorldReducerContext, 'db' | 'databaseIdentity'>, registry: ContentRegistry, free: (spaceId: number, tileX: number, tileY: number) => boolean): void {
  for (const { object, space, tileX, tileY } of mailFields(registry)?.boxes ?? []) {
    const spaceId = registry.spaces.get(space)?.spaceId, chunkX = Math.floor(tileX / SURVIVAL_CHUNK_TILES), chunkY = Math.floor(tileY / SURVIVAL_CHUNK_TILES);
    if (spaceId === undefined || [...ctx.db.world_placeable.by_chunk.filter([spaceId, chunkX, chunkY])].some((row) => row.definitionId === object && row.tileX === tileX && row.tileY === tileY) || !free(spaceId, tileX, tileY)) continue;
    ctx.db.world_placeable.insert({
      id: 0n, kind: object.slice('object:'.length), tileX, tileY, chunkX, chunkY, spaceId, placedBy: ctx.databaseIdentity, facing: 'down', open: false, lit: true, carriedBy: undefined,
      smeltStartTick: undefined, barrelSealedTick: undefined, barrelSealedBy: undefined, cookStartTick: undefined, cookStartedBy: undefined, cookInputKind: undefined,
      processStartTick: undefined, processStartedBy: undefined, processInputKind: undefined, definitionId: object, stateJson: '{}',
    });
  }
}
