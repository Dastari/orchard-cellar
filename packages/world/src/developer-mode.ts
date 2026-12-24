import { parseAdminReason, serializeAdminAuditPayload } from './admin/contracts.js';
import { canAdministerWorld, TOPSIDE_SPACE_ID } from '@orchard/sim';
import type { ScopeMembership, StudioScope } from '../../sim/src/studio-scopes.js';

import { DEVELOPER_FLAG, EDITOR_CAMP, developerModeEnabled } from '../../sim/src/developer-mode.js';
import { parseSpaceFlagsJson } from '@orchard/sim/chunk-authority-mode';

export function canSwitchDeveloperMode(member: ScopeMembership | null): boolean {
  return member?.role === 'owner' && !member.blocked && member.revokedAt === undefined;
}

export function developerFlags(previous: string | undefined, enabled: boolean): string | null {
  if (developerModeEnabled(previous) === enabled) return null;
  return JSON.stringify({ ...parseSpaceFlagsJson(previous), [DEVELOPER_FLAG]: enabled });
}

export function developerAudit(enabled: boolean, micros: bigint): string {
  const reason = parseAdminReason('Owner changed Developer Mode');
  if (!reason.ok) throw new Error('invalid_developer_reason');
  return serializeAdminAuditPayload({
    schemaVersion: 1, clientMutationId: `developer-mode-${micros}`,
    target: { kind: 'space', spaceId: String(TOPSIDE_SPACE_ID) }, reason: reason.value,
    changes: [{ path: '/' + DEVELOPER_FLAG, before: { present: true, value: !enabled }, after: { present: true, value: enabled } }],
    inverse: null,
  });
}

export function developerAllowed(enabled: boolean, member: ScopeMembership | null, scopes: readonly StudioScope[], tool: 'map' | 'narrative'): boolean {
  return enabled && !!member && !member.blocked && member.revokedAt === undefined
    && canAdministerWorld(member.role) && scopes.includes(tool);
}

export function mayReturnFromEditor(body: string | undefined, character: string, occupied: boolean, deleted: boolean): boolean {
  return body === EDITOR_CAMP + character && !occupied && !deleted;
}

/** Permission to edit never overrides the in-world safety checks. */
export function developerRefusal(state: {
  tool?: 'map' | 'narrative'; enabled: boolean; member: ScopeMembership | null; scopes: readonly StudioScope[];
  soleConnection: boolean; space: number | undefined; peaceful: boolean;
  inDelve: boolean; mounted: boolean; busy: boolean;
}): string | null {
  if (!developerAllowed(state.enabled, state.member, state.scopes, state.tool ?? 'narrative')) return 'developer_mode_disabled';
  if (!state.soleConnection || state.busy) return 'developer_mode_busy';
  if (state.space !== TOPSIDE_SPACE_ID || !state.peaceful || state.inDelve || state.mounted) return 'developer_mode_unsafe';
  return null;
}
