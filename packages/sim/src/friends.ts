import type { ContentRegistry } from './content/registry.js';

/** Friends are people, not characters: both have to say yes, and either may end it. Every limit is a balance row. */
export interface FriendRow {
  readonly id: bigint;
  /** The accounts, as hexadecimal. */
  readonly asker: string;
  readonly asked: string;
  readonly askedMicros: bigint;
  /** When the other said yes; undefined while they have not. */
  readonly sinceMicros: bigint | undefined;
  /** When the other said no. The row stays for a while, so nobody is asked again and again. */
  readonly refusedMicros: bigint | undefined;
  /** When the asker took the question back. It stays as long as a refused one, so that nobody can tell one from the other. */
  readonly takenBackMicros: bigint | undefined;
}
export type FriendState = 'friend' | 'asks_you' | 'you_ask';

const HOUR_MICROS = 3_600_000_000n;
export function friendLimits(registry: ContentRegistry): { readonly friends: number; readonly openAsks: number; readonly quietHours: number } {
  const read = (slug: string, usual: number): number => {
    const row = registry.balances.get(`balance:${slug}`);
    return row !== undefined && row.retired !== true && 'value' in row && typeof row.value === 'number' ? row.value : usual;
  };
  return { friends: read('friends_most', 60), openAsks: read('friend_asks_open', 10), quietHours: read('friend_refused_hours', 24) };
}

/** A question nobody waits for any more: refused or taken back long enough ago. Such rows count for nothing and may go. */
export function friendRowIsOver(registry: ContentRegistry, row: FriendRow, nowMicros: bigint): boolean {
  const ended = row.takenBackMicros ?? row.refusedMicros;
  return row.sinceMicros === undefined && ended !== undefined && nowMicros >= ended + BigInt(friendLimits(registry).quietHours) * HOUR_MICROS;
}

/** What asking somebody does: a new question, a yes to theirs, or the reason why not. `mine` are the rows of who asks, `theirs` of the other. */
export function planFriendAsk(input: {
  readonly registry: ContentRegistry; readonly me: string; readonly other: string; readonly nowMicros: bigint;
  readonly mine: readonly FriendRow[]; readonly theirs: readonly FriendRow[];
}): { readonly kind: 'ask' } | { readonly kind: 'accept'; readonly id: bigint } | { readonly kind: 'no'; readonly code: string } {
  const { me, other, nowMicros, theirs } = input, mine = input.mine.filter((row) => !friendRowIsOver(input.registry, row, nowMicros)), limits = friendLimits(input.registry), no = (code: string) => ({ kind: 'no' as const, code });
  if (me === other) return no('friend_is_you');
  const between = mine.filter((row) => row.asker === other || row.asked === other);
  if (between.some(({ sinceMicros }) => sinceMicros !== undefined)) return no('friend_already');
  const full = (rows: readonly FriendRow[]) => rows.filter(({ sinceMicros }) => sinceMicros !== undefined).length >= limits.friends;
  if (full(mine)) return no('friends_full');
  if (full(theirs)) return no('friend_has_no_room');
  const question = between.find((row) => row.asker === other && row.takenBackMicros === undefined);
  // Who said no may still change their mind: asking back is a yes.
  if (question !== undefined) return { kind: 'accept', id: question.id };
  const old = between.find((row) => row.asker === me);
  // The same words whether the other said no or not: nobody is told that they were refused.
  if (old !== undefined) return no(old.takenBackMicros === undefined ? 'friend_asked' : 'friend_ask_later');
  if (mine.filter((row) => row.asker === me && row.sinceMicros === undefined && row.takenBackMicros === undefined).length >= limits.openAsks) return no('friend_asks_full');
  return { kind: 'ask' };
}

/** How a row looks to one of the two, or null when there is nothing to show. A refused question still waits for who asked it. */
export function friendStateFor(row: FriendRow, me: string): FriendState | null {
  if (row.sinceMicros !== undefined) return 'friend';
  if (row.takenBackMicros !== undefined) return null;
  if (row.asker === me) return 'you_ask';
  return row.refusedMicros === undefined ? 'asks_you' : null;
}
