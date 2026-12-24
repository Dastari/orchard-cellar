import { canAdministerWorld, TOPSIDE_SPACE_ID } from '@orchard/sim';
import type { ScopeMembership, StudioScope } from '../../sim/src/studio-scopes.js';

/** The first trial is for an administrator editing on peaceful ground. A narrative
 * grant alone is insufficient, and an admin's explicit scope revocation still wins. */
export function trialRefusal(state: {
  tool?: 'map' | 'narrative'; production: boolean; member: ScopeMembership | null; scopes: readonly StudioScope[];
  soleConnection: boolean; space: number | undefined; peaceful: boolean;
  inDelve: boolean; mounted: boolean; busy: boolean;
}): string | null {
  const { member } = state;
  if (state.production || !member || member.blocked || member.revokedAt !== undefined
    || !canAdministerWorld(member.role) || !state.scopes.includes(state.tool ?? 'narrative')) return 'developer_mode_disabled';
  if (!state.soleConnection || state.busy) return 'developer_mode_busy';
  if (state.space !== TOPSIDE_SPACE_ID || !state.peaceful || state.inDelve || state.mounted) return 'developer_mode_unsafe';
  return null;
}
