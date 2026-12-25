import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { friendLimits, friendRowIsOver, friendStateFor, planFriendAsk, type FriendRow } from './friends.js';

const registry = bootstrapContentRegistry(), limits = friendLimits(registry), HOUR = 3_600_000_000n, NOW = 10_000n * HOUR;
let next = 1n;
const row = (asker: string, asked: string, change: Partial<FriendRow> = {}): FriendRow => ({ id: next++, asker, asked, askedMicros: NOW, sinceMicros: undefined, refusedMicros: undefined, takenBackMicros: undefined, ...change });
const ask = (mine: readonly FriendRow[], theirs: readonly FriendRow[] = mine, nowMicros = NOW) => planFriendAsk({ registry, me: 'a', other: 'b', nowMicros, mine, theirs });

describe('friends', () => {
  it('begin with a question, and with a yes when the other has asked first', () => {
    expect(ask([])).toEqual({ kind: 'ask' });
    const asked = row('b', 'a'); expect(ask([asked])).toEqual({ kind: 'accept', id: asked.id });
    const refused = row('b', 'a', { refusedMicros: NOW }); expect(ask([refused])).toEqual({ kind: 'accept', id: refused.id });
  });
  it('are asked once, and never twice at the same time', () => {
    expect(ask([row('a', 'b')])).toEqual({ kind: 'no', code: 'friend_asked' });
    expect(ask([row('b', 'a', { sinceMicros: NOW })])).toEqual({ kind: 'no', code: 'friend_already' });
    expect(planFriendAsk({ registry, me: 'a', other: 'a', nowMicros: NOW, mine: [], theirs: [] })).toEqual({ kind: 'no', code: 'friend_is_you' });
  });
  it('leave who said no alone for a day, and do not tell who asked', () => {
    const old = row('a', 'b', { refusedMicros: NOW }), quiet = BigInt(limits.quietHours) * HOUR;
    expect(ask([old], [old], NOW + quiet - 1n)).toEqual({ kind: 'no', code: 'friend_asked' });
    expect(ask([old], [old], NOW + quiet)).toEqual({ kind: 'ask' });
    expect([friendStateFor(old, 'a'), friendStateFor(old, 'b')]).toEqual(['you_ask', null]);
  });
  it('cannot tell a no from a question they took back themselves', () => {
    const quiet = BigInt(limits.quietHours) * HOUR;
    for (const refusedMicros of [undefined, NOW - 5n * HOUR]) {
      const back = row('a', 'b', { refusedMicros, takenBackMicros: NOW });
      expect([friendStateFor(back, 'a'), friendStateFor(back, 'b')]).toEqual([null, null]);
      expect(ask([back], [back], NOW + quiet - 1n)).toEqual({ kind: 'no', code: 'friend_ask_later' });
      expect(ask([back], [back], NOW + quiet)).toEqual({ kind: 'ask' });
      // The other is free to ask in the meantime; a question that was taken back is no yes.
      expect(planFriendAsk({ registry, me: 'b', other: 'a', nowMicros: NOW, mine: [back], theirs: [back] })).toEqual({ kind: 'ask' });
    }
  });
  it('are not kept from new questions by old ones that were refused', () => {
    const quiet = BigInt(limits.quietHours) * HOUR, refused = Array.from({ length: limits.openAsks }, (_, index) => row('a', `x${index}`, { refusedMicros: NOW }));
    expect(ask(refused, [], NOW + quiet - 1n)).toEqual({ kind: 'no', code: 'friend_asks_full' });
    expect(ask(refused, [], NOW + quiet)).toEqual({ kind: 'ask' });
    expect([friendRowIsOver(registry, refused[0]!, NOW + quiet - 1n), friendRowIsOver(registry, refused[0]!, NOW + quiet), friendRowIsOver(registry, row('a', 'b'), NOW + 99n * quiet)]).toEqual([false, true, false]);
  });
  it('have limits: friends on both sides, and questions that wait', () => {
    const many = (me: string, count: number, change: Partial<FriendRow>) => Array.from({ length: count }, (_, index) => row(me, `x${index}`, change));
    expect(ask(many('a', limits.friends, { sinceMicros: NOW }), [])).toEqual({ kind: 'no', code: 'friends_full' });
    expect(ask([], many('b', limits.friends, { sinceMicros: NOW }))).toEqual({ kind: 'no', code: 'friend_has_no_room' });
    expect(ask(many('a', limits.friends - 1, { sinceMicros: NOW }), [])).toEqual({ kind: 'ask' });
    expect(ask(many('a', limits.openAsks, {}), [])).toEqual({ kind: 'no', code: 'friend_asks_full' });
    // Somebody who says yes needs no room for a question.
    const asked = row('b', 'a'); expect(ask([...many('a', limits.openAsks, {}), asked], [asked])).toEqual({ kind: 'accept', id: asked.id });
  });
  it('look the same to both once they are friends', () => {
    const both = row('a', 'b', { sinceMicros: NOW }), open = row('a', 'b');
    expect([friendStateFor(both, 'a'), friendStateFor(both, 'b'), friendStateFor(open, 'a'), friendStateFor(open, 'b')]).toEqual(['friend', 'friend', 'you_ask', 'asks_you']);
  });
  it('take their limits from the content', () => {
    for (const slug of ['friends_most', 'friend_asks_open', 'friend_refused_hours']) expect(registry.balances.has(`balance:${slug}`), slug).toBe(true);
    const balances = new Map(registry.balances), old = balances.get('balance:friends_most')!;
    balances.set('balance:friends_most', { ...old, value: 1 } as typeof old);
    expect(planFriendAsk({ registry: { ...registry, balances }, me: 'a', other: 'b', nowMicros: NOW, mine: [row('a', 'x', { sinceMicros: NOW })], theirs: [] })).toEqual({ kind: 'no', code: 'friends_full' });
  });
});
