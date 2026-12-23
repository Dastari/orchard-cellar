import { describe, expect, it } from 'vitest';
import { trialRefusal } from './developer-mode.js';

const member = { role: 'admin', blocked: false, revokedAt: undefined };
const ready = { production: false, member, scopes: ['narrative'], soleConnection: true, space: 0,
  peaceful: true, inDelve: false, mounted: false, busy: false } as const;

describe('developer mode on the authority', () => {
  it('permits only an active administrator with narrative rights in the trial world', () => {
    expect(trialRefusal(ready)).toBeNull();
    expect(trialRefusal({ ...ready, member: { ...member, role: 'owner' } })).toBeNull();
    for (const change of [{ production: true }, { member: null }, { scopes: [] },
      { member: { ...member, blocked: true } }, { member: { ...member, revokedAt: 1 } },
      ...['friend', 'moderator', 'support', 'content_editor'].map(role => ({ member: { ...member, role } }))]) {
      expect(trialRefusal({ ...ready, ...change })).toBe('developer_mode_disabled');
    }
  });
  it('checks the requested tool independently on the world', () => {
    expect(trialRefusal({ ...ready, tool: 'map' })).toBe('developer_mode_disabled');
    expect(trialRefusal({ ...ready, scopes: ['map'] })).toBe('developer_mode_disabled');
    expect(trialRefusal({ ...ready, tool: 'map', scopes: ['map'] })).toBeNull();
  });
  it('refuses other connections, unfinished actions, hostile land, Delves and mounts', () => {
    for (const change of [{ soleConnection: false }, { busy: true }, { space: undefined }, { space: 1 },
      { peaceful: false }, { inDelve: true }, { mounted: true }]) {
      expect(trialRefusal({ ...ready, ...change })).not.toBeNull();
    }
  });
});
