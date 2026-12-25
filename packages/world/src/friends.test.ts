import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, characterIdentity } from '@orchard/sim';
import { GENERAL_CHAT_CHANNEL_ID } from './chat-policy.js';
import type { WorldReducerContext } from './index.js';
import { askFriend, dropFriend, leavePartyChat, openPartyChat, ownFriendRows, ownPartyInviteRows, ownPartyRows } from './friends.js';

const registry = bootstrapContentRegistry(), DAY = 86_400_000_000n;
const person = (number: bigint) => new Identity((0xc200n << 240n) + number);
const ann = person(1n), ben = person(2n), cid = person(3n), benTwo = new Identity(characterIdentity(ben.__identity__, 1));
type Row = Record<string, unknown>;
const same = (left: unknown, right: unknown) => left instanceof Identity ? right instanceof Identity && left.isEqual(right) : left === right;

/** The few table calls the module makes, over plain arrays. Like the real ones: a table that counts does so only for a row with number 0, from 1, and no number is taken twice. */
function table(key: string, rows: Row[] = [], indexes: Record<string, string> = {}, counts = false) {
  let next = 1n;
  return {
    rows, insert: (row: Row) => { const made = counts && row[key] === 0n ? { ...row, [key]: next++ } : row;
      if (rows.some((old) => same(old[key], made[key]))) throw new Error('Value with given unique identifier already exists');
      rows.push(made); return made; },
    iter: () => rows,
    [key]: { find: (id: unknown) => rows.find((row) => same(row[key], id)) ?? null,
      update: (row: Row) => { rows[rows.findIndex((old) => same(old[key], row[key]))] = row; return row; },
      delete: (id: unknown) => { const at = rows.findIndex((row) => same(row[key], id)); if (at >= 0) rows.splice(at, 1); return at >= 0; } },
    ...Object.fromEntries(Object.entries(indexes).map(([name, column]) => [name, { filter: (value: unknown) => rows.filter((row) => same(row[column], value)) }])),
  };
}
function world() {
  const tables = {
    player_friend: table('id', [], { by_asker: 'asker', by_asked: 'asked' }, true),
    player_public: table('identity', [{ identity: ann, displayName: 'Ann', online: true }, { identity: ben, displayName: 'Ben', online: false }, { identity: benTwo, displayName: 'Ben Two', online: true }, { identity: cid, displayName: 'Cid', online: true }]),
    account_active_character: table('account', [{ account: ben, identity: benTwo }]),
    player_party_invite: table('id', [{ id: 'x', partyId: 4n, inviter: cid, invitee: ann, expiresTick: 9n }, { id: 'y', partyId: 4n, inviter: cid, invitee: ben, expiresTick: 9n }], { by_invitee: 'invitee' }),
    player_party: table('id', [{ id: 4n, leader: cid, createdTick: 1n }]),
    player_party_member: table('identity', [{ identity: ben, partyId: 4n, joinedTick: 7n }, { identity: cid, partyId: 4n, joinedTick: 1n }, { identity: person(8n), partyId: 6n, joinedTick: 1n }], { by_party: 'partyId' }),
    chat_channel: table('id', [{ id: GENERAL_CHAT_CHANNEL_ID, slug: 'general', kind: 'general', owner: undefined }], { by_slug: 'slug' }, true), chat_channel_member: table('id', [], { by_channel: 'channelId' }),
    chat_message: table('id', [], { by_conversation: 'conversationKey' }),
  };
  const db = tables as unknown as WorldReducerContext['db'], at = (micros: bigint) => ({ db, timestamp: { microsSinceUnixEpoch: micros } }) as unknown as WorldReducerContext;
  const refuse = (code: string): never => { throw new Error(code); };
  return { tables, db, at,
    ask: (me: Identity, other: Identity, now = DAY) => askFriend(at(now), registry, me, other, refuse),
    drop: (me: Identity, id: bigint, now = DAY) => dropFriend(at(now), me, id, refuse),
    seen: (me: Identity) => ownFriendRows(db, me).map(({ name, state, online }) => `${name} ${state}${online ? ' plays' : ''}`) };
}

describe('friends in the world', () => {
  it('are asked by any of their characters, and shown with the one they play', () => {
    const { ask, seen, tables } = world();
    ask(ann, ben);
    expect([seen(ann), seen(ben), seen(cid)]).toEqual([['Ben Two you_ask'], ['Ann asks_you'], []]);
    expect(() => ask(ann, benTwo)).toThrow('friend_asked');
    ask(ben, ann);
    expect([seen(ann), seen(ben)]).toEqual([['Ben Two friend plays'], ['Ann friend plays']]);
    expect(tables.player_friend.rows).toHaveLength(1);
    expect(() => ask(ben, ann)).toThrow('friend_already');
    expect(() => ask(ann, person(9n))).toThrow('player_not_found');
  });

  it('end for both, and only by one of the two', () => {
    const { ask, drop, seen } = world(); ask(ann, ben); ask(ben, ann);
    expect(() => drop(cid, 1n)).toThrow('friend_not_found');
    drop(ben, 1n); expect([seen(ann), seen(ben)]).toEqual([[], []]);
    ask(ann, ben); expect(seen(ben)).toEqual(['Ann asks_you']);
  });

  it('may say no in peace: who asked sees a question that waits, and cannot ask again by taking it back', () => {
    const { ask, drop, seen } = world(); ask(ann, ben); drop(ben, 1n);
    expect([seen(ann), seen(ben)]).toEqual([['Ben Two you_ask'], []]);
    expect(() => ask(ann, ben)).toThrow('friend_asked');
    drop(ann, 1n); expect(seen(ann)).toEqual([]); expect(() => ask(ann, ben)).toThrow('friend_ask_later');
    ask(ann, ben, 3n * DAY); expect(seen(ben)).toEqual(['Ann asks_you']);
    drop(ann, 2n, 3n * DAY); expect([seen(ann), seen(ben)]).toEqual([[], []]); expect(() => ask(ann, ben, 3n * DAY)).toThrow('friend_ask_later');
  });

  it('keep no question for ever, and one row when both have asked', () => {
    const { ask, drop, seen, tables } = world(); ask(ann, ben); drop(ben, 1n); ask(ann, cid, 3n * DAY);
    expect(tables.player_friend.rows.map(({ asked }) => asked)).toEqual([cid]);
    drop(ann, 2n, 3n * DAY); ask(cid, ann, 3n * DAY); ask(ann, cid, 3n * DAY);
    expect([seen(ann), seen(cid)]).toEqual([['Cid friend plays'], ['Ann friend plays']]); expect(tables.player_friend.rows).toHaveLength(1);
  });
});

describe('a party', () => {
  it('shows each player only their own invitations, with the name of who asks', () => {
    const { db } = world();
    expect(ownPartyInviteRows(db, ann)).toEqual([{ partyId: 4n, inviter: cid, name: 'Cid', expiresTick: 9n }]);
    expect(ownPartyInviteRows(db, cid)).toEqual([]);
  });

  it('is shown whole to its members, the first one first, and to nobody else', () => {
    const { db } = world(), party = [['Cid', true, true], ['Ben', false, false]];
    expect(ownPartyRows(db, ben).map(({ name, online, leads }) => [name, online, leads])).toEqual(party);
    expect(ownPartyRows(db, cid)).toHaveLength(2);
    expect([ownPartyRows(db, ann), ownPartyRows(db, person(8n))]).toEqual([[], []]);
  });

  it('has a line of its own that goes with the last of them, words and all', () => {
    const { at, tables } = world(), ctx = at(DAY);
    // Both of party 4 were together before there was a line: opening it takes them all, once.
    openPartyChat(ctx, 4n); openPartyChat(ctx, 4n); openPartyChat(ctx, 6n);
    expect(tables.chat_channel.rows.map((row) => [row['slug'], row['kind'], row['owner']])).toEqual([['general', 'general', undefined], ['party-4', 'party', undefined], ['party-6', 'party', undefined]]);
    expect(tables.chat_channel_member.rows.map((row) => [row['channelId'], row['role']])).toEqual([[2n, 'member'], [2n, 'member'], [3n, 'member']]);
    tables.chat_message.rows.push({ id: 1n, conversationKey: 'channel:2' }, { id: 2n, conversationKey: 'channel:3' });
    leavePartyChat(ctx, 4n, cid); expect(tables.chat_message.rows).toHaveLength(2);
    leavePartyChat(ctx, 4n, ben); leavePartyChat(ctx, 7n, ben);
    expect(tables.chat_message.rows.map((row) => row['id'])).toEqual([2n]);
    expect(tables.chat_channel.rows.map((row) => row['slug'])).toEqual(['general', 'party-6']);
    expect(tables.chat_channel_member.rows).toHaveLength(1);
  });
});
