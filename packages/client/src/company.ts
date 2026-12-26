import type { GameCompanyAction, GameCompanyGroup, GameCompanyRow } from '@orchard/ui/game';
import type { FailureWording } from './failure-wording.js';

interface Someone { toHexString(): string }
export interface CompanyFacts<Person extends Someone = Someone> {
  readonly me: string;
  readonly nowTick: bigint;
  readonly party: Iterable<{ readonly identity: Person; readonly name: string; readonly online: boolean; readonly leads: boolean; readonly inForest?: boolean }>;
  readonly invites: Iterable<{ readonly partyId: bigint; readonly name: string; readonly expiresTick: bigint }>;
  readonly friends: Iterable<{ readonly id: bigint; readonly state: string; readonly identity: Person; readonly name: string; readonly online: boolean }>;
  /** Everybody who plays now, this player too. */
  readonly players: Iterable<{ readonly identity: Person; readonly displayName: string }>;
  readonly mostInParty: number;
  /** What the village calls somebody for their gifts. */
  readonly titleOf?: (hex: string) => string | null;
}

export const COMPANY_FAILURES: FailureWording = [
  ['friend_asked', 'You have asked already. Wait for an answer'], ['friend_ask_later', 'You asked not long ago. Try again tomorrow'], ['friend_already', 'You are friends already'], ['friends_full', 'Your list of friends is full'],
  ['friend_has_no_room', 'Their list of friends is full'], ['friend_asks_full', 'Too many of your questions wait for an answer'], ['friend_not_found', 'That has changed. Look again'],
  ['already_in_party', 'One of you is in a party already'], ['party_full', 'The party is full'], ['party_invite_expired', 'That invitation is too old. Ask them again'],
  ['party_leader_required', 'Only who leads the party can do that'], ['not_in_party', 'You are not in a party'], ['party_member_invalid', 'They are not in your party any more'],
  ['player_not_found', 'They are not here any more'], ['player_is_busy', 'They are busy now. Try again in a moment'],
];

const byName = <Row extends { readonly name: string }>(rows: Row[]): Row[] => rows.sort((left, right) => left.name.localeCompare(right.name));

/** What the window with friends and the party shows. Empty groups are left out, except the party, which says how to begin. */
export function companyGroups(facts: CompanyFacts): readonly GameCompanyGroup[] {
  const party = [...facts.party], friends = [...facts.friends], together = new Set(party.map(({ identity }) => identity.toHexString()));
  const leading = party.length === 0 || party.some(({ identity, leads }) => leads && identity.toHexString() === facts.me);
  const invite: readonly GameCompanyAction[] = leading && party.length < facts.mostInParty ? [{ id: 'invite', label: 'To party' }] : [];
  const row = (id: string, name: string, caption: string, actions: readonly GameCompanyAction[], more: Partial<GameCompanyRow> = {}): GameCompanyRow => ({ id, name, caption, actions, ...more });
  const invites = byName([...facts.invites].filter(({ expiresTick }) => expiresTick > facts.nowTick).map(({ partyId, name }) => (
    row(String(partyId), name, 'asks you to join their party', party.length === 0 ? [{ id: 'join', label: 'Join', tone: 'success' }, { id: 'no', label: 'No' }] : [{ id: 'no', label: 'No' }]))));
  const asked = byName(friends.filter(({ state }) => state === 'asks_you').map(({ id, name }) => row(String(id), name, 'wants to be friends', [{ id: 'yes', label: 'Yes', tone: 'success' }, { id: 'drop', label: 'No' }])));
  const known = new Set(friends.map(({ identity }) => identity.toHexString()));
  const listed = byName(friends.filter(({ state }) => state === 'friend').map(({ id, identity, name, online }) => {
    const hex = identity.toHexString(), here = together.has(hex);
    return row(String(id), name, [here ? 'In your party' : online ? 'Plays now' : 'Away', facts.titleOf?.(hex)].filter(Boolean).join(', '),
      [...(online && !here ? invite : []), ...(online ? [{ id: 'whisper', label: 'Whisper' }] : []), { id: 'drop', label: 'End', sure: true }], { online });
  })).sort((left, right) => Number(right.online) - Number(left.online));
  const waiting = byName(friends.filter(({ state }) => state === 'you_ask').map(({ id, name }) => row(String(id), name, 'has not answered yet', [{ id: 'drop', label: 'Take back' }])));
  const others = byName([...facts.players].filter(({ identity }) => identity.toHexString() !== facts.me && !known.has(identity.toHexString()))
    .map(({ identity, displayName }) => {
      const hex = identity.toHexString();
      return row(hex, displayName, facts.titleOf?.(hex) ?? '', [...(together.has(hex) ? [] : invite), { id: 'ask', label: 'Be friends' }]);
    }));
  const groups: (GameCompanyGroup | null)[] = [
    invites.length === 0 ? null : { id: 'invites', title: 'Asked to a party', rows: invites }, asked.length === 0 ? null : { id: 'asked', title: 'Asked to be friends', rows: asked },
    party.length === 0 ? { id: 'party', title: 'Your party', note: `Nobody yet. Ask up to ${facts.mostInParty - 1} players. A party mines the same veins together and talks with /party.`, rows: [] }
      : { id: 'party', title: `Your party  ${party.length} of ${facts.mostInParty}`, action: { id: 'leave', label: 'Leave', sure: true },
        rows: party.map(({ identity, name, online, leads, inForest }) => {
          const hex = identity.toHexString(), self = hex === facts.me;
          return row(hex, name, inForest && online ? 'in the forest' : [self ? 'You' : online ? '' : 'Away', leads ? self ? 'lead the party' : 'Leads the party' : ''].filter(Boolean).join(self ? ' ' : ', '),
            leading && !self ? [{ id: 'remove', label: 'Remove', sure: true }] : [], { online, self });
        }) },
    { id: 'friends', title: 'Your friends', rows: [...listed, ...waiting], ...(listed.length + waiting.length === 0 ? { note: 'Nobody yet. Ask somebody who plays now.' } : {}) },
    others.length === 0 ? null : { id: 'others', title: 'Others who play now', rows: others },
  ];
  return groups.filter((group) => group !== null);
}

/** What somebody new asks, for a line on the screen: only what was not there before. */
export class CompanyNews {
  private known: ReadonlySet<string> | null = null;
  private scope = '';
  read(scope: string, facts: Pick<CompanyFacts, 'invites' | 'friends' | 'nowTick'>): string | null {
    const now = new Map<string, string>();
    for (const invite of facts.invites) if (invite.expiresTick > facts.nowTick) now.set(`party:${invite.partyId}:${invite.expiresTick}`, `${invite.name} asks you to join their party`);
    for (const friend of facts.friends) if (friend.state === 'asks_you') now.set(`friend:${friend.id}`, `${friend.name} wants to be friends`);
    const before = this.scope === scope ? this.known : null;
    this.scope = scope; this.known = new Set(now.keys());
    if (before === null) return now.size === 0 ? null : now.size === 1 ? [...now.values()][0]! : `${now.size} players wait for your answer`;
    return [...now].find(([key]) => !before.has(key))?.[1] ?? null;
  }
}
