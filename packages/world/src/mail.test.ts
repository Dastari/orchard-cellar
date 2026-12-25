import { describe, expect, it, vi } from 'vitest';
import { mailFields, TILE_SIZE_FIXED } from '@orchard/sim';
import { billState, ownLetterRows, ownShutOutRows, raisePostBoxes, sendWorldLetter, withdrawBill } from './mail.js';
import type { MemoryTable } from './memory-table.fixture.js';
import { alice, bob, registry, storageWorld, type Who } from './storage-world.fixture.js';

vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

// The real reducers of index.ts, over tables in memory. The clock of the fixture stands still at 1.
const mail = mailFields(registry)!, STAMP = BigInt(mail.stampBronze), PURSE = 2_000n, BOX = 'mailbox:501';
const by = (table: unknown, key: string) => (table as Record<string, MemoryTable['id']>)[key]!;
function world() {
  const w = storageWorld(), stand = (who: Who, tileX = 21) => by(w.db.player_position, 'identity').update({ ...by(w.db.player_position, 'identity').find(who)!, x: tileX * TILE_SIZE_FIXED + 5, y: 20 * TILE_SIZE_FIXED + 5 });
  for (const [who, displayName] of [[alice, 'Alice'], [bob, 'Bob']] as const) {
    stand(who); w.db.player_wallet.insert({ identity: who, balanceBronze: PURSE }); by(w.db.player_public, 'identity').update({ ...by(w.db.player_public, 'identity').find(who)!, displayName });
  }
  w.placed(501n, 'mailbox', { tileX: 20, tileY: 20 });
  const write = (who: Who = alice, change: object = {}) => w.call(who, 'sendLetter', { box: BOX, person: undefined, name: who === alice ? 'Bob' : 'Alice', text: 'Come to supper.', express: false, ...change });
  const purse = (who: Who) => by(w.db.player_wallet, 'identity').find(who)!['balanceBronze'];
  const arrive = () => { for (const row of w.db.letter.all()) w.db.letter.id.update({ ...row, arrivesMicros: 1n }); };
  const seen = (who: Who) => ownLetterRows(w.db as never, who as never);
  const befriend = () => w.db.player_friend.insert({ id: 1n, asker: bob, asked: alice, sinceMicros: 1n });
  const ctx = { db: w.db, timestamp: { microsSinceUnixEpoch: 1n } } as never;
  return { w, stand, write, purse, arrive, seen, befriend, ctx };
}

describe('letters between players', () => {
  it('go to a name for a stamp and arrive after a time, or sooner for more', () => {
    const { w, write, purse, seen } = world(); write(alice, { name: '  bOB ' }); write(alice, { express: true });
    expect(w.db.letter.all().map(({ arrivesMicros }) => arrivesMicros)).toEqual([mail.minutes, mail.expressMinutes].map((minutes) => 1n + BigInt(minutes) * 60_000_000n));
    expect(purse(alice)).toBe(PURSE - 2n * STAMP - BigInt(mail.expressBronze)); expect(purse(bob)).toBe(PURSE);
    expect(seen(bob)).toMatchObject([{ name: 'Alice', read: false }, { name: 'Alice', read: false }]);
  });
  it('are seen by nobody but the one who gets them, and the words only once it was opened', () => {
    const { w, write, arrive, seen } = world(); write(); const id = w.db.letter.all()[0]!['id'];
    expect([seen(alice), seen(bob).map(({ text, read }) => [text, read])]).toEqual([[], [['', false]]]);
    expect(() => w.call(bob, 'openLetter', { box: BOX, id })).toThrow('letter_not_found'); arrive();
    for (const name of ['openLetter', 'dropLetter', 'payLetterBill']) expect(() => w.call(alice, name, { box: BOX, id }), name).toThrow('letter_not_found');
    expect(() => w.call(alice, 'shutOutWriter', { letter: id })).toThrow('letter_not_found');
    w.call(bob, 'openLetter', { box: BOX, id }); expect(seen(bob)).toMatchObject([{ text: 'Come to supper.', read: true }]);
    w.call(bob, 'dropLetter', { box: BOX, id }); expect(w.db.letter.all()).toEqual([]);
  });
  it('are written and read beside a mailbox only', () => {
    const { w, write, stand, arrive } = world(); write(); arrive(); const id = w.db.letter.all()[0]!['id'];
    stand(alice, 21 + mail.reachTiles); expect(() => write()).toThrow('mailbox_out_of_reach'); stand(bob, 21 + mail.reachTiles); expect(() => w.call(bob, 'openLetter', { box: BOX, id })).toThrow('mailbox_out_of_reach');
    stand(alice); for (const box of ['mailbox:40', 'mailbox:', '501', 'balance:village_board']) expect(() => write(alice, { box }), box).toThrow('mailbox_out_of_reach');
    w.db.world_placeable.id.update({ ...w.db.world_placeable.id.find(501n)!, carriedBy: bob }); expect(() => write()).toThrow('mailbox_out_of_reach');
  });
  it('change nothing when the world says no', () => {
    const { w, write, purse } = world();
    const no = (change: object, code: string) => { expect(() => write(alice, change), code).toThrow(code); expect([w.db.letter.all(), w.db.mail_choice.all(), purse(alice)]).toEqual([[], [], PURSE]); };
    no({ name: 'Nobody' }, 'letter_no_such_name'); no({ name: '  ' }, 'letter_no_such_name'); no({ name: 'Alice' }, 'letter_to_yourself'); no({ text: ' \n ' }, 'letter_text'); no({ text: 'x'.repeat(mail.mostCharacters + 1) }, 'letter_text');
    no({ person: { __identity__: 0xc3n, toHexString: () => 'c3', isEqual: () => false } }, 'letter_no_such_name');
    by(w.db.player_wallet, 'identity').update({ identity: alice, balanceBronze: STAMP - 1n }); expect(() => write()).toThrow('insufficient_funds'); expect(w.db.letter.all()).toEqual([]);
  });
  it('ask for a choice when two people have the name, and need none for a person', () => {
    const { w, write } = world(), other = { __identity__: 0xc3n, toHexString: () => 'c3', isEqual: (who: Who) => who.toHexString() === 'c3' }; w.db.player_public.insert({ identity: other, displayName: 'BOB', online: false });
    expect(() => write()).toThrow('letter_name_twice'); write(alice, { person: bob }); expect(w.db.letter.all()).toHaveLength(1);
  });
  it('stop when somebody writes too often, or is not read', () => {
    const { w, write, arrive } = world();
    for (let count = 0; count < mail.mostUnread; count += 1) write();
    expect(() => write()).toThrow('letters_unread'); arrive();
    for (const { id } of w.db.letter.all()) w.call(bob, 'openLetter', { box: BOX, id }); write();
    w.db.mail_choice.id.update({ ...w.db.mail_choice.all()[0]!, account: alice, sent: mail.mostPerDay }); expect(() => write()).toThrow('letters_most_today');
    // A new day begins at nothing.
    w.db.mail_choice.id.update({ ...w.db.mail_choice.all()[0]!, sentDay: -1 }); write(); expect(w.db.mail_choice.all()).toMatchObject([{ sent: 1 }]);
  });
  it('are not taken from somebody who was shut out, until they are let in again', () => {
    const { w, write, arrive } = world(); write(); arrive(); const id = w.db.letter.all()[0]!['id'];
    w.call(bob, 'shutOutWriter', { letter: id }); w.call(bob, 'shutOutWriter', { letter: id }); expect(ownShutOutRows(w.db as never, bob as never)).toMatchObject([{ name: 'Alice' }]);
    expect(() => write()).toThrow('letter_not_taken'); write(bob); const row = w.db.mail_shut_out.all()[0]!['id'];
    expect(() => w.call(alice, 'letInWriter', { id: row })).toThrow('letter_no_such_name'); w.call(bob, 'letInWriter', { id: row }); write(); expect(w.db.letter.all()).toHaveLength(3);
  });
  it('come from friends only for who wants it so', () => {
    const { w, write, befriend } = world(); w.call(bob, 'setLettersFromFriendsOnly', { friendsOnly: true }); expect(() => write()).toThrow('letter_not_taken');
    befriend(); write(); expect(w.db.letter.all()).toHaveLength(1); w.call(bob, 'setLettersFromFriendsOnly', { friendsOnly: false }); expect(w.db.mail_choice.id.find(bob)).toMatchObject({ friendsOnly: false });
  });
});

describe('letters of the world', () => {
  it('come from somebody who lives there, cost nothing and reach also who wants letters from friends only', () => {
    const { w, seen, ctx, purse } = world(); w.call(bob, 'setLettersFromFriendsOnly', { friendsOnly: true });
    expect(sendWorldLetter(ctx, registry, { recipient: bob as never, letter: 'wish_done', words: { wish: 'A Birdbath' } })).toBe(true);
    expect(seen(bob)).toMatchObject([{ writer: undefined, name: '', from: 'npc:willow_innkeeper', billBronze: 0n, text: '' }]); expect(w.db.letter.all()[0]!['text']).toContain('A Birdbath'); expect(purse(bob)).toBe(PURSE);
    // A gap nobody filled, and a letter that does not exist, are not sent.
    expect([sendWorldLetter(ctx, registry, { recipient: bob as never, letter: 'wish_done' }), sendWorldLetter(ctx, registry, { recipient: bob as never, letter: 'nothing' })]).toEqual([false, false]); expect(w.db.letter.all()).toHaveLength(1);
  });
  it('ask for coins once, and say what became of it', () => {
    const { w, arrive, ctx, purse } = world(), bill = (key: string, bronze: bigint) => sendWorldLetter(ctx, registry, { recipient: bob as never, letter: 'wish_done', words: { wish: 'x' }, from: 'guild:any', bill: { key, bronze } }), state = (key: string) => billState(w.db as never, bob as never, key);
    expect([state('dues:1'), bill('dues:1', 900n), bill('dues:1', 900n), bill('', 900n), bill('dues:2', 0n), state('dues:1')]).toEqual([null, true, false, false, false, 'open']); arrive();
    const id = w.db.letter.all()[0]!['id'], pay = () => w.call(bob, 'payLetterBill', { box: BOX, id });
    expect(() => w.call(bob, 'dropLetter', { box: BOX, id })).toThrow('letter_bill_open');
    by(w.db.player_wallet, 'identity').update({ identity: bob, balanceBronze: 899n }); expect(pay).toThrow('insufficient_funds'); expect(state('dues:1')).toBe('open');
    by(w.db.player_wallet, 'identity').update({ identity: bob, balanceBronze: PURSE }); pay(); expect([purse(bob), state('dues:1')]).toEqual([PURSE - 900n, 'paid']); expect(pay).toThrow('letter_bill_paid'); expect(purse(bob)).toBe(PURSE - 900n);
    w.call(bob, 'dropLetter', { box: BOX, id }); expect(w.db.letter.all()).toEqual([]); expect(() => w.call(bob, 'shutOutWriter', { letter: id })).toThrow('letter_not_found');
  });
  it('take a bill back that nobody has to pay any more, but never one that is paid', () => {
    const { w, arrive, ctx } = world(), bill = (key: string) => sendWorldLetter(ctx, registry, { recipient: bob as never, letter: 'wish_done', words: { wish: 'x' }, bill: { key, bronze: 5n } }), back = (key: string) => withdrawBill(w.db as never, bob as never, key);
    bill('dues:1'); expect([back('dues:2'), back(''), back('dues:1'), back('dues:1'), w.db.letter.all()]).toEqual([false, false, true, false, []]);
    bill('dues:1'); arrive(); w.call(bob, 'payLetterBill', { box: BOX, id: w.db.letter.all()[0]!['id'] }); expect(back('dues:1')).toBe(false); expect(billState(w.db as never, bob as never, 'dues:1')).toBe('paid');
  });
  it('tell whoever sent the bill that it is paid, with the key, once the coins are gone', () => {
    const { w, arrive, ctx, purse } = world(), key = 'try_dues:b2:7', heard: unknown[] = [];
    w.paid['try_dues'] = (_ctx, _registry, paidKey) => { heard.push([paidKey, purse(bob)]); }; sendWorldLetter(ctx, registry, { recipient: bob as never, letter: 'wish_done', words: { wish: 'x' }, bill: { key, bronze: 5n } }); arrive();
    w.call(bob, 'payLetterBill', { box: BOX, id: w.db.letter.all()[0]!['id'] }); expect(heard).toEqual([[key, PURSE - 5n]]);
  });
  it('make room for themselves without losing a bill, and leave the letters of players alone', () => {
    const { w, write, ctx } = world(), send = (more: object = {}) => sendWorldLetter(ctx, registry, { recipient: bob as never, letter: 'wish_done', words: { wish: 'x' }, ...more }); write();
    send({ bill: { key: 'dues:1', bronze: 5n } }); for (let count = 0; count < mail.mostKept + 5; count += 1) send();
    const rows = w.db.letter.all(); expect(rows.filter(({ sender }) => sender === undefined)).toHaveLength(mail.mostKept); expect(rows.filter(({ sender }) => sender !== undefined)).toHaveLength(1); expect(billState(w.db as never, bob as never, 'dues:1')).toBe('open');
  });
  it('cannot be shut out', () => {
    const { w, arrive, ctx } = world(); sendWorldLetter(ctx, registry, { recipient: bob as never, letter: 'wish_done', words: { wish: 'x' } }); arrive();
    expect(() => w.call(bob, 'shutOutWriter', { letter: w.db.letter.all()[0]!['id'] })).toThrow('letter_from_the_world');
  });
});

it('leaves the talk key to Fin on the way onto his jetty', () => {
  const jetty = { tileX: 406, tileY: 318 };
  for (const { tileX, tileY } of mail.boxes) expect(Math.hypot(tileX - jetty.tileX, tileY - jetty.tileY)).toBeGreaterThan(mail.reachTiles + 2);
});
it('puts up the post boxes of the places once, where nothing stands in the way', () => {
  const rows: Record<string, unknown>[] = [], database = { toHexString: () => 'dd' }, at = (key: readonly unknown[]) => rows.filter((row) => [row['spaceId'], row['chunkX'], row['chunkY']].join() === key.join());
  const ctx = { databaseIdentity: database, db: { world_placeable: { insert: (row: Record<string, unknown>) => { rows.push(row); }, by_chunk: { filter: at } } } } as never;
  raisePostBoxes(ctx, registry, (_space, tileX) => tileX !== mail.boxes[0]!.tileX); expect(rows).toHaveLength(mail.boxes.length - 1);
  raisePostBoxes(ctx, registry, () => true); raisePostBoxes(ctx, registry, () => true);
  expect(rows).toHaveLength(mail.boxes.length); for (const row of rows) expect(row).toMatchObject({ definitionId: 'object:village_post_box', placedBy: database });
});
