import { isHomesteadMemberRole, type HomesteadMemberRole } from '@orchard/sim';
import { accountHexOf } from './camp-session.js';

/** The world sends the helpers of your own farm and your own roles on the farms of others in one list, so a role counts
 * only together with the farm it is for. */
export interface HomesteadMemberRow { readonly spaceId: number; readonly role: string; readonly guest: { toHexString(): string } }
export interface HomesteadPlace { readonly spaceId: number; readonly residenceSpaceId?: number | undefined; readonly owner: { toHexString(): string } }

/** The farm a space belongs to: the land itself, the house on it, or the cellar under the house. */
export const homesteadOfSpace = <H extends HomesteadPlace>(homes: Iterable<H>, spaceId: number): H | undefined =>
  [...homes].find(home => home.spaceId === spaceId || (home.residenceSpaceId !== undefined && (home.residenceSpaceId === spaceId || home.residenceSpaceId + 1 === spaceId)));

/** The role somebody has on this one farm, whichever of their characters they play. */
export function homesteadRoleOn(members: Iterable<HomesteadMemberRow>, farmSpaceId: number, identityHex: string): HomesteadMemberRole | null {
  const account = accountHexOf(identityHex);
  for (const { spaceId, guest, role } of members) if (spaceId === farmSpaceId && accountHexOf(guest.toHexString()) === account) return isHomesteadMemberRole(role) ? role : null;
  return null;
}

/** The farm whose roles the list of players shows: the one you stand on, or else your own. */
export function homesteadOfRoster(homes: Iterable<HomesteadPlace>, spaceId: number, identityHex: string | null): number | null {
  const all = [...homes], here = homesteadOfSpace(all, spaceId);
  return (here ?? all.find(home => home.owner.toHexString() === accountHexOf(identityHex)))?.spaceId ?? null;
}
