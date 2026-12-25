import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { developerModeEnabled, EDITOR_CAMP } from '../../sim/src/developer-mode.js';
import { requireContentScopes, resolveStudioScopes } from '../../sim/src/studio-scopes.js';
import { preserveOwnerOnlySpaceFlags, withoutOwnerOnlySpaceFlags } from './chunk-authority-setting.js';
import { canSwitchDeveloperMode, developerAudit, developerFlags, developerRefusal, mayReturnFromEditor } from './developer-mode.js';
import { parseAdminAuditPayload } from './admin/contracts.js';

const member = { role: 'admin', blocked: false, revokedAt: undefined };
const ready = { enabled: true, member, scopes: ['narrative'], soleConnection: true, space: 0,
  peaceful: true, inDelve: false, mounted: false, busy: false } as const;

describe('developer mode on the authority', () => {
  it('permits only an active administrator with narrative rights when enabled', () => {
    expect(developerRefusal(ready)).toBeNull();
    expect(developerRefusal({ ...ready, member: { ...member, role: 'owner' } })).toBeNull();
    for (const change of [{ enabled: false }, { member: null }, { scopes: [] },
      { member: { ...member, blocked: true } }, { member: { ...member, revokedAt: 1 } },
      ...['friend', 'moderator', 'support', 'content_editor'].map(role => ({ member: { ...member, role } }))]) {
      expect(developerRefusal({ ...ready, ...change })).toBe('developer_mode_disabled');
    }
  });
  it('checks the requested tool independently on the world', () => {
    expect(developerRefusal({ ...ready, tool: 'map' })).toBe('developer_mode_disabled');
    expect(developerRefusal({ ...ready, scopes: ['map'] })).toBe('developer_mode_disabled');
    expect(developerRefusal({ ...ready, tool: 'map', scopes: ['map'] })).toBeNull();
  });
  it('refuses other connections, unfinished actions, hostile land, Delves and mounts', () => {
    for (const change of [{ soleConnection: false }, { busy: true }, { space: undefined }, { space: 1 },
      { peaceful: false }, { inDelve: true }, { mounted: true }]) {
      expect(developerRefusal({ ...ready, ...change })).not.toBeNull();
    }
  });
});


// Run the real world handlers up to their first protected read or write.
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
function handler(name: string, deps: Record<string, unknown>) {
  for (const node of source.statements) {
    const expression = ts.isFunctionDeclaration(node) && node.name?.text === name ? node
      : ts.isVariableStatement(node) ? node.declarationList.declarations.find(d => d.name.getText(source) === name)?.initializer : undefined;
    if (!expression) continue;
    const code = ts.transpileModule('return ' + expression.getText(source), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const environment = { SenderError: Error, ...deps };
    return new Function(...Object.keys(environment), code)(...Object.values(environment)) as (...args: unknown[]) => unknown;
  }
  throw new Error(name);
}

describe('world switch and protected operations', () => {
  it('defaults to off even on malformed data and preserves unrelated switches', () => {
    for (const value of [undefined, 'null', '{', '[]', '{}', '{"developerMode":"true"}', '{"developerMode":false}']) {
      expect(developerModeEnabled(value)).toBe(false);
    }
    const enabled = developerFlags('{"chunkAuthority":"on"}', true)!;
    expect(developerModeEnabled(enabled)).toBe(true);
    expect(developerFlags(enabled, true)).toBeNull();
    expect(JSON.parse(developerFlags(enabled, false)!)).toEqual({ chunkAuthority: 'on', developerMode: false });
  });

  it('only lets the owner change the switch and records one audited change', () => {
    const insert = vi.fn(), audit = vi.fn(), owner = { ...member, role: 'owner' };
    let actor = member;
    const ctx = { senderAuth: {}, timestamp: { microsSinceUnixEpoch: 101n }, db: {
      membership: { identity: { find: () => actor } }, space_admin_flag: { spaceId: { find: () => null }, insert },
      world_admin_audit: { insert: audit },
    } };
    const change = handler('setDeveloperMode', {
      spacetimedb: { reducer: (_: unknown, fn: unknown) => fn }, t: { bool: () => null },
      requireAuthorizedSender: vi.fn(), canSwitchDeveloperMode, developerFlags, developerAudit, TOPSIDE_SPACE_ID: 0,
    });
    expect(() => change(ctx, { enabled: true })).toThrow('owner_required');
    expect(canSwitchDeveloperMode({ ...owner, blocked: true })).toBe(false);
    expect(canSwitchDeveloperMode({ ...owner, revokedAt: 1 })).toBe(false);
    expect(insert).not.toHaveBeenCalled();
    actor = owner;
    change(ctx, { enabled: true });
    expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ flagsJson: '{"developerMode":true}' }));
    expect(audit).toHaveBeenCalledOnce();
    expect(parseAdminAuditPayload(audit.mock.calls[0]![0].payload)).toMatchObject({ ok: true });
  });

  it('keeps the switch out of generic repairs and undo', () => {
    expect(preserveOwnerOnlySpaceFlags({ developerMode: true }, {})).toEqual({});
    expect(preserveOwnerOnlySpaceFlags({ developerMode: false }, { developerMode: true })).toEqual({ developerMode: true });
    expect(withoutOwnerOnlySpaceFlags({ developerMode: true, light: true })).toEqual({ light: true });
  });

  it('refuses takeover, another character and a deleted character on return', () => {
    const body = EDITOR_CAMP + 'a';
    expect(mayReturnFromEditor(body, 'b', false, false)).toBe(false);
    expect(mayReturnFromEditor(body, 'a', true, false)).toBe(false);
    expect(mayReturnFromEditor(body, 'a', false, true)).toBe(false);
    expect(mayReturnFromEditor(body, 'a', false, false)).toBe(true);
  });

  it('checks narrative permission before looking up a sealed letter', () => {
    const find = vi.fn(), tx = { senderAuth: {}, db: { membership: { identity: { find: () => member } }, quest_letters: { seal: { find } } } };
    const read = handler('readQuestLetters', {
      spacetimedb: { procedure: (_: unknown, _result: unknown, fn: unknown) => fn }, t: { string: vi.fn(), array: vi.fn() },
      quest_letters: {}, requireCurrentEditor: vi.fn(), requireAuthorizedSender: vi.fn(), scopesFor: () => ['map'],
    });
    expect(() => read({ withTx: (fn: (value: unknown) => void) => fn(tx) }, { seals: ['sample'] })).toThrow('studio_scope_required:narrative');
    expect(find).not.toHaveBeenCalled();
  });

  it('rechecks revoked grants for new changes and inverses', () => {
    const scopes = resolveStudioScopes(member, null, null, [{ scope: 'narrative', revokedAt: 1 }, { scope: 'map', revokedAt: 1 }]);
    expect(developerRefusal({ ...ready, tool: 'map', scopes })).toBe('developer_mode_disabled');
    for (const kinds of [['item', 'dialogue'], ['quest']]) expect(() => requireContentScopes(scopes, kinds)).toThrow('studio_scope_required:narrative');
    const text = source.text;
    for (const name of ['publishContentChangeSet', 'restoreContentRevision']) {
      const start = text.indexOf('export const ' + name + ' =');
      expect(text.slice(start, text.indexOf('export const ', start + 1))).toContain('commitContentPublication(');
    }
    expect(text.slice(text.indexOf('function commitContentPublication('), text.indexOf('ctx.db.content_head.packId.update(nextHead)')))
      .toContain('requireContentScopes(scopesFor(ctx)');
  });

  it.each([false, true])('with map publishing %s, holds or permits game map publication and always permits inspection and ordinary Studio writes', publishing => {
    const notice = { kind: 'camp', body: EDITOR_CAMP + 'a' };
    const ctx = { connectionId: 'visit', senderAuth: {}, sender: { toHexString: () => 'a' }, db: {
      connection_notice: { connectionId: { find: () => notice } }, membership: { identity: { find: () => member } },
      studio_scope_grant: { id: { find: () => null } },
    } };
    const requireWorldOwner = vi.fn();
    const check = handler('requireCurrentEditor', { EDITOR_CAMP, CAMP_NOTICE: 'camp', requireWorldOwner,
      editorEnabled: () => true, DEVELOPER_MAP_PUBLISHING: publishing });
    const map = handler('requireLiveMapPublisher', { requireCurrentEditor: check, requireStudioScope: vi.fn(), requireWorldOwner });
    if (publishing) expect(() => map(ctx)).not.toThrow();
    else expect(() => map(ctx)).toThrow('developer_map_publishing_paused');
    expect(() => map(ctx, 'read')).not.toThrow();
    expect(() => check(ctx)).not.toThrow();
    notice.kind = 'motd';
    expect(() => map(ctx)).not.toThrow();
  });

  it('stops active editors on switch-off and permits returning without editing rights', () => {
    const check = handler('requireCurrentEditor', { EDITOR_CAMP, CAMP_NOTICE: 'camp', requireWorldOwner: vi.fn(), editorEnabled: () => false });
    const notice = { kind: 'camp', body: EDITOR_CAMP + 'a' };
    const ctx = { connectionId: 'visit', senderAuth: {}, db: { connection_notice: { connectionId: { find: () => notice } }, membership: { identity: { find: () => member } } } };
    for (const name of ['requireLiveMapPublisher', 'requireContentEditor']) {
      expect(() => handler(name, { requireCurrentEditor: check })(ctx)).toThrow('developer_mode_disabled');
    }
    expect(mayReturnFromEditor(notice.body, 'a', false, false)).toBe(true);
    notice.kind = 'motd';
    expect(() => check(ctx)).not.toThrow();
  });
});

describe('opening the desk after a reload', () => {
  const id = (key: string) => ({ key, isEqual: (other: { key: string }) => other.key === key });
  type Row = { connectionId: ReturnType<typeof id>; kind?: string };
  function table(...rows: Row[]) {
    const byId = new Map(rows.map(row => [row.connectionId.key, row]));
    return { byId, by_identity: { filter: () => [...byId.values()] }, insert: (row: Row) => byId.set(row.connectionId.key, row),
      connectionId: { find: (key: { key: string }) => byId.get(key.key) ?? null, delete: (key: { key: string }) => byId.delete(key.key),
        update: (row: Row) => byId.set(row.connectionId.key, row) } };
  }
  /** This page, and beside it one more lease with or without its notice and protocol row. */
  function open(other: { notice: boolean; protocol: boolean }) {
    const own = id('own'), beside = id('beside');
    const presence = table({ connectionId: own }, { connectionId: beside });
    const notices = table({ connectionId: own, kind: 'motd' }, ...(other.notice ? [{ connectionId: beside, kind: 'motd' }] : []));
    const protocols = table({ connectionId: own }, ...(other.protocol ? [{ connectionId: beside }] : []));
    const none = { identity: { find: () => null } };
    const ctx = { connectionId: own, sender: { toHexString: () => 'a' }, senderAuth: {}, db: {
      membership: { identity: { find: () => member } }, connection_notice: notices, connection_presence_v2: presence,
      inventory_protocol: protocols, player_position: { identity: { find: () => ({ spaceId: 0 }) } },
      world_clock: { id: { find: () => ({ authorityTick: 1n }) } }, player_jump_state: none, inventory_cursor: none } };
    const nothing = () => undefined;
    const begin = handler('beginEditing', { developerRefusal, EDITOR_CAMP, CAMP_NOTICE: 'camp', magicServices: {},
      accountOf: nothing, requireWorldOwner: nothing, requireStudioScope: nothing, endTrial: nothing,
      liveIslandCombatPolicy: () => ({}), requireCombatActionReady: nothing, editorEnabled: () => true,
      scopesFor: () => ['narrative'], outdoorHostileSegment: () => false, rogueRunForIdentity: nothing, mountedNpcFor: nothing,
      tradeForPlayer: nothing, settleLeavingCharacter: () => protocols.connectionId.delete(own), flushPlayerStatisticTime: nothing,
      takeCharacterOutOfWorld: nothing });
    return { begin: () => begin(ctx, 'narrative'), presence, notices };
  }

  it('does not count the page from before the reload, and takes its lease away', () => {
    const world = open({ notice: false, protocol: false });
    expect(world.begin).not.toThrow();
    // A lease left behind would refuse the way back into the world (mayReturnFromEditor).
    expect(world.presence.byId.size).toBe(0);
    expect(world.notices.byId.get('own')).toMatchObject({ kind: 'camp', body: EDITOR_CAMP + 'a' });
  });

  it.each([{ notice: true, protocol: true }, { notice: true, protocol: false }, { notice: false, protocol: true }])(
    'still refuses a second open window: %o', other => {
      const world = open(other);
      expect(world.begin).toThrow('developer_mode_busy');
      expect(world.presence.byId.size).toBe(2);
    });
});
