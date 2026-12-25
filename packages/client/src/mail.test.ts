import { bootstrapContentRegistry, mailFields, parcelPost, TILE_SIZE_FIXED } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import { besideMailboxAt, letterAge, letterFrom, Mailboxes, mailInteractions, mailModel, MailNews, mailWaits, type MailLetterRow, type MailPlaced } from './mail.js';

const registry = bootstrapContentRegistry(), mail = mailFields(registry)!, MINUTE = 60_000_000n, DAY = 24n * 60n * MINUTE, NOW = 20_000n * DAY + 60n * MINUTE;
const letter = (id: bigint, change: Partial<MailLetterRow> = {}): MailLetterRow => ({ id, name: 'Ann', from: '', title: '', text: '', read: false, arrivesMicros: NOW, billBronze: 0n, paid: false, writer: 'ann', ...change });
const parcel = (id: bigint, incoming: boolean, name: string, inMinutes: bigint) => ({ id, incoming, name, itemKind: 'corn', quantity: 5, durability: 0, arrivesMicros: NOW + inMinutes * MINUTE });
const placed = (id: bigint, definitionId: string, change: Partial<MailPlaced> = {}): MailPlaced => ({ id, kind: definitionId.slice(7), definitionId, spaceId: 0, tileX: 10, tileY: 10, open: false, lit: true, stateJson: '{}', ...change });
const rows = (list: readonly MailPlaced[], revision = 1) => Object.assign([...list], { revision });
const at = (tileX: number, tileY: number) => ({ x: (tileX + 0.5) * TILE_SIZE_FIXED, y: (tileY + 0.5) * TILE_SIZE_FIXED });
const facts = { letters: [] as MailLetterRow[], parcels: [] as ReturnType<typeof parcel>[], friends: [] as { name: string; state: string; identity: { toHexString(): string } }[], shutOut: [], friendsOnly: false, cells: [], purseBronze: 5n, nowMicros: NOW };

describe('the mail in the game', () => {
  it('shows what has come, the newest first, and only counts what is on its way', () => {
    const model = mailModel(registry, 'box', { ...facts, letters: [letter(1n, { arrivesMicros: NOW - DAY, read: true, text: 'Hello' }), letter(2n), letter(3n, { arrivesMicros: NOW + 1n }),
      letter(4n, { writer: undefined, name: '', from: 'npc:willow_storekeeper', title: 'Thank you', arrivesMicros: NOW - 9n * DAY, billBronze: 7n })] })!;
    expect(model.letters.map(({ id, from, when, read, player, bill }) => [id, from, when, read, player, bill])).toEqual([['2', 'Ann', 'today', false, true, null], ['1', 'Ann', 'yesterday', true, true, null], ['4', 'Tavi', '9 days ago', false, false, { bronze: 7n, paid: false }]]);
    expect([model.coming, model.title, model.write.stampBronze, model.parcels.sends]).toEqual([1, 'Mailbox', BigInt(mail.stampBronze), false]); expect(mailModel(registry, 'post', facts)).toMatchObject({ title: 'Post box', parcels: { sends: true } });
  });
  it('names who wrote, also when nobody knows them any more', () => {
    expect([letterFrom(registry, { from: '', name: 'Ann' }), letterFrom(registry, { from: '', name: '' }), letterFrom(registry, { from: 'npc:gone', name: '' })]).toEqual(['Ann', 'Somebody', 'Somebody']);
    const guilds = new Map([['guild:growers', { displayName: 'The Growers' }]]); expect(letterFrom({ ...registry, guilds } as never, { from: 'guild:growers', name: '' })).toBe('The Growers');
    expect([letterAge(NOW, NOW), letterAge(NOW + 1n, NOW)]).toEqual(['today', 'today']);
  });
  it('shows friends, parcels with who and when, and only what may be sent', () => {
    const who = (name: string, state: string) => ({ name, state, identity: { toHexString: () => name.toLowerCase() } });
    const bag = (container: string, index: number, itemKind: string, more = {}) => ({ container, index, itemKind, quantity: 2, durability: 0, contents: undefined, ...more });
    const { parcels: page, write } = mailModel(registry, 'post', { ...facts, friends: [who('Zoe', 'friend'), who('Ann', 'friend'), who('Max', 'asked')],
      parcels: [parcel(3n, true, 'Ann', 4n), parcel(1n, true, 'Ann', 0n), parcel(2n, false, 'Zoe', 4n), parcel(4n, false, 'Zoe', -9n)],
      cells: [bag('backpack', 0, 'corn'), bag('hotbar', 3, 'beetroot'), bag('hearth_stash', 0, 'corn'), bag('backpack', 1, 'corn', { contents: 9n }), bag('backpack', 2, 'corn', { quantity: 0 })] })!;
    expect([page.friends.map(({ name }) => name), write.friends]).toEqual([['Ann', 'Zoe'], ['Ann', 'Zoe']]);
    expect(page.bag.map(({ id, itemName }) => `${id} ${itemName}`)).toEqual(['hotbar:3 Beetroot', 'backpack:0 Corn']);
    expect(page.incoming.map(({ id, caption, ready }) => [id, caption, ready])).toEqual([['1', 'From Ann', true], ['3', 'From Ann, 5 minutes left', false]]);
    expect(page.sent.map(({ id, caption, ready }) => [id, caption, ready])).toEqual([['2', 'To Zoe, 5 minutes left', true], ['4', 'To Zoe, waits for them', true]]);
    expect([page.full, page.postageBronze, page.express]).toEqual([false, BigInt(parcelPost(registry)!.postageBronze), { bronze: BigInt(mail.expressBronze), minutes: mail.expressMinutes }]);
  });
  it('is used at every mailbox that stands here, from beside it', () => {
    const boxes = new Mailboxes().here(registry, rows([placed(1n, 'object:mailbox_red'), placed(2n, 'object:village_post_box', { tileX: 12 }), placed(3n, 'object:chest'), placed(4n, 'object:mailbox', { spaceId: 5 }), placed(5n, 'object:mailbox', { carriedBy: 'ann' })]), 0), use = vi.fn();
    expect(boxes.map(({ placed: { id }, kind }) => [id, kind])).toEqual([[1n, 'box'], [2n, 'post']]);
    const found = mailInteractions(registry, boxes, at(12 + mail.reachTiles, 10), use); expect(found.map(({ prompt }) => prompt)).toEqual(['[E] Post box']); found[0]!.activate(); expect(use).toHaveBeenCalledWith('mailbox:2');
    expect(besideMailboxAt(registry, boxes[0]!.placed, at(10, 11 + mail.reachTiles))).toBe(false);
  });
  it('raises the flag of every box for who has something to fetch, and lowers it again', () => {
    const boxes = new Mailboxes(), list = rows([placed(1n, 'object:mailbox')]), none = new Map(); boxes.here(registry, list, 0);
    expect(boxes.altered(false, none)).toBe(none); const up = boxes.altered(true, none); expect(up.get(1n)).toMatchObject({ definitionId: 'object:mailbox', stateJson: '{"mail":true}' });
    expect(boxes.altered(true, none)).toBe(up); expect(boxes.turn).toBe(1);
    // One that is put up while the flag is up has its own up at once, and what a scene shows stays.
    boxes.here(registry, rows([placed(1n, 'object:mailbox'), placed(2n, 'object:mailbox_blue')], 2), 0); const other = placed(9n, 'object:chest'); expect([...boxes.altered(true, new Map([[9n, other]])).keys()]).toEqual([1n, 2n, 9n]);
    expect(boxes.altered(false, none).size).toBe(0); expect(boxes.turn).toBe(2);
  });
  it('knows when something waits', () => {
    const waits = (letters: MailLetterRow[], parcels: ReturnType<typeof parcel>[]) => mailWaits(letters, parcels, NOW);
    expect([waits([letter(1n)], []), waits([], [parcel(1n, true, 'Ann', 0n)])]).toEqual([true, true]);
    expect(waits([letter(1n, { read: true }), letter(2n, { arrivesMicros: NOW + 1n })], [parcel(1n, false, 'Ann', 0n), parcel(2n, true, 'Ann', 1n)])).toBe(false);
  });
  it('tells once what has come, when it is there and not before', () => {
    const news = new MailNews(), letters = [letter(1n), letter(2n, { read: true }), letter(3n, { arrivesMicros: NOW + 1n })], parcels = [parcel(1n, true, 'Ben', 1n), parcel(2n, false, 'Ben', 0n)], read = (session: string, now: bigint) => news.read(session, registry, letters, parcels, now);
    expect(read('a', NOW - 1n)).toBeNull(); expect(read('a', NOW)).toBe('A letter from Ann waits at the mailbox'); expect(read('a', NOW)).toBeNull();
    expect(read('a', NOW + MINUTE)).toBe('2 letters and parcels wait for you at the mailbox'); expect(read('b', NOW)).toBe('A letter from Ann waits at the mailbox');
  });
});
