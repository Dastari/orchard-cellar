import { friendRowIsOver, friendStateFor, planFriendAsk, type ContentRegistry, type FriendRow } from '@orchard/sim';
import type { Identity } from 'spacetimedb';
import { accountOf, playedCharacter } from './account-characters.js';
import { channelConversationKey, chatMembershipId, nextChatChannelId } from './chat-policy.js';
import type { WorldReducerContext } from './index.js';

/** Friends of an account, and the line a party talks on. The rules of friends are in `@orchard/sim` (`friends.ts`). */

type Context = Pick<WorldReducerContext, 'db' | 'timestamp'>;
type Refuse = (code: string) => never;
type Stored = Parameters<WorldReducerContext['db']['player_friend']['insert']>[0];

const rowsOf = (db: WorldReducerContext['db'], account: Identity): Stored[] => (
  [...db.player_friend.by_asker.filter(account), ...db.player_friend.by_asked.filter(account)]);
const plain = (row: Stored): FriendRow => ({ id: row.id, asker: row.asker.toHexString(), asked: row.asked.toHexString(), askedMicros: row.askedMicros,
  sinceMicros: row.sinceMicros, refusedMicros: row.refusedMicros, takenBackMicros: row.takenBackMicros });

/** Whether two accounts are friends: both have said yes. */
export const areFriends = (db: WorldReducerContext['db'], me: Identity, other: Identity): boolean => (
  [...db.player_friend.by_asker.filter(me)].some((row) => row.asked.isEqual(other) && row.sinceMicros !== undefined)
  || [...db.player_friend.by_asked.filter(me)].some((row) => row.asker.isEqual(other) && row.sinceMicros !== undefined));

/** Asks somebody by any of their characters, or says yes when they have asked already. */
export function askFriend(ctx: Context, registry: ContentRegistry, me: Identity, person: Identity, refuse: Refuse): void {
  if (ctx.db.player_public.identity.find(person) === null) return refuse('player_not_found');
  const other = accountOf(person), now = ctx.timestamp.microsSinceUnixEpoch;
  const plan = planFriendAsk({ registry, me: me.toHexString(), other: other.toHexString(), nowMicros: now, mine: rowsOf(ctx.db, me).map(plain), theirs: rowsOf(ctx.db, other).map(plain) });
  if (plan.kind === 'no') return refuse(plan.code);
  // Questions of this account whose time is over go now; nothing else would ever take them away.
  for (const row of rowsOf(ctx.db, me)) if (friendRowIsOver(registry, plain(row), now)) ctx.db.player_friend.id.delete(row.id);
  if (plan.kind === 'accept') {
    const row = ctx.db.player_friend.id.find(plan.id)!;
    // One row for two friends: an old question in the other direction goes.
    for (const old of rowsOf(ctx.db, me)) if (old.id !== row.id && (old.asker.isEqual(other) || old.asked.isEqual(other))) ctx.db.player_friend.id.delete(old.id);
    ctx.db.player_friend.id.update({ ...row, sinceMicros: now, refusedMicros: undefined });
    return;
  }
  ctx.db.player_friend.insert({ id: 0n, asker: me, asked: other, askedMicros: now, sinceMicros: undefined, refusedMicros: undefined, takenBackMicros: undefined });
}

/** Says no to a question, takes one's own back, or ends a friendship. A question that ended is kept for a while, but shown to nobody. */
export function dropFriend(ctx: Context, me: Identity, id: bigint, refuse: Refuse): void {
  const row = ctx.db.player_friend.id.find(id), mine = row !== null && (row.asker.isEqual(me) || row.asked.isEqual(me));
  if (row === null || !mine) return refuse('friend_not_found');
  if (row.sinceMicros !== undefined) ctx.db.player_friend.id.delete(id);
  else if (row.asked.isEqual(me)) ctx.db.player_friend.id.update({ ...row, refusedMicros: row.refusedMicros ?? ctx.timestamp.microsSinceUnixEpoch });
  // Taken back, whether it was refused or not: both must look alike, and neither may be asked again at once.
  else ctx.db.player_friend.id.update({ ...row, takenBackMicros: row.takenBackMicros ?? ctx.timestamp.microsSinceUnixEpoch });
}

/** Friends and questions of an account, each with the character that person plays now or played last. */
export function ownFriendRows(db: WorldReducerContext['db'], me: Identity) {
  const own = me.toHexString();
  return rowsOf(db, me).flatMap((row) => {
    const state = friendStateFor(plain(row), own);
    if (state === null) return [];
    const identity = playedCharacter(db, row.asker.isEqual(me) ? row.asked : row.asker), known = db.player_public.identity.find(identity);
    // Whether somebody plays is for friends; a question that waits shows the name alone.
    return known === null ? [] : [{ id: row.id, state, identity, name: known.displayName, online: state === 'friend' && known.online }];
  });
}

export function ownPartyInviteRows(db: WorldReducerContext['db'], me: Identity) {
  return [...db.player_party_invite.by_invitee.filter(me)].map((invite) => ({
    partyId: invite.partyId, inviter: invite.inviter, name: db.player_public.identity.find(invite.inviter)?.displayName ?? '', expiresTick: invite.expiresTick }));
}

/** The party somebody is in, in the order they joined. */
export function ownPartyRows(db: WorldReducerContext['db'], me: Identity) {
  const own = db.player_party_member.identity.find(me), party = own === null ? null : db.player_party.id.find(own.partyId);
  if (party === null) return [];
  return [...db.player_party_member.by_party.filter(party.id)].sort((left, right) => left.joinedTick < right.joinedTick ? -1 : left.joinedTick > right.joinedTick ? 1 : 0)
    .map(({ identity }) => {
      const known = db.player_public.identity.find(identity);
      return { identity, name: known?.displayName ?? '', online: known?.online === true, leads: party.leader.isEqual(identity) };
    });
}

export const PARTY_CHAT = 'party';
const partySlug = (partyId: bigint): string => `party-${partyId}`;
const partyChannel = (db: WorldReducerContext['db'], partyId: bigint) => [...db.chat_channel.by_slug.filter(partySlug(partyId))].find(({ kind }) => kind === PARTY_CHAT);

/** Puts everybody in a party on its line; a party from before there were lines gets one with the next who joins. Nobody owns it, so nobody can ask others in. */
export function openPartyChat(ctx: Context, partyId: bigint): void {
  for (const { identity } of [...ctx.db.player_party_member.by_party.filter(partyId)]) joinPartyChat(ctx, partyId, identity);
}

function joinPartyChat(ctx: Context, partyId: bigint, identity: Identity): void {
  const channel = partyChannel(ctx.db, partyId) ?? ctx.db.chat_channel.insert({ id: nextChatChannelId(ctx.db.chat_channel.iter()), slug: partySlug(partyId), displayName: 'Party', kind: PARTY_CHAT, owner: undefined, createdAt: ctx.timestamp });
  const id = chatMembershipId(channel.id, identity.toHexString());
  if (ctx.db.chat_channel_member.id.find(id) === null) ctx.db.chat_channel_member.insert({ id, channelId: channel.id, identity, role: 'member', joinedAt: ctx.timestamp });
}

/** Takes somebody off the line. With the last one go the line and its words. */
export function leavePartyChat(ctx: Context, partyId: bigint, identity: Identity): void {
  const channel = partyChannel(ctx.db, partyId);
  if (channel === undefined) return;
  ctx.db.chat_channel_member.id.delete(chatMembershipId(channel.id, identity.toHexString()));
  if ([...ctx.db.chat_channel_member.by_channel.filter(channel.id)].length > 0) return;
  for (const message of [...ctx.db.chat_message.by_conversation.filter(channelConversationKey(channel.id))]) ctx.db.chat_message.id.delete(message.id);
  ctx.db.chat_channel.id.delete(channel.id);
}
