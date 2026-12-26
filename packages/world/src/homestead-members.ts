import type { Identity } from 'spacetimedb';

interface MemberRow { readonly spaceId: number; readonly guest: Identity }

/** The roles one account may read: the helpers of its own farm, by the character each of them plays, and its own role on
 * the farms of others, by account. Never the other helpers there. */
export function homesteadMembersFor<Row extends MemberRow>(ownSpaceId: number | null, helpersOf: (spaceId: number) => Iterable<Row>,
  ownRoles: Iterable<Row>, played: (account: Identity) => Identity): Row[] {
  const helpers = ownSpaceId === null ? [] : [...helpersOf(ownSpaceId)].map(row => ({ ...row, guest: played(row.guest) }));
  return [...helpers, ...[...ownRoles].filter(row => row.spaceId !== ownSpaceId)];
}
