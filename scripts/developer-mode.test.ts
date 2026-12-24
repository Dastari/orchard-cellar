import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRows, contentDefinitionRowsHash, type ContentDefinitionRow } from '@orchard/sim';
import { trialProxy } from '../packages/client/vite.config.js';
import { enterTrial, merchantTalk } from '../packages/client/src/developer-mode.js';
import { LiveContentRegistry } from '../packages/client/src/content/live-content.js';
import { greetingArrived, greetingSession } from '../packages/studio/src/embedded/talk.js';
import { withLetter } from '../packages/studio/src/tools/paint/talk-session.js';

describe('private developer mode', () => {
  const env = { ORCHARD_TRIAL_WORLD_PORT: '3561', VITE_SPACETIMEDB_DATABASE: 'orchard-cellar-dev-talk', VITE_ENABLE_LOCAL_PROFILES: 'true' };
  it('requires a disposable database and loopback proxy, even if the switch is set', () => {
    expect(trialProxy(env)['/v1'].target).toBe('http://127.0.0.1:3561');
    for (const override of [{ ORCHARD_TRIAL_WORLD_PORT: '3000' }, { ORCHARD_TRIAL_WORLD_PORT: '' },
      { VITE_SPACETIMEDB_DATABASE: 'orchard-cellar-world' }, { VITE_SPACETIMEDB_URI: 'http://other' },
      { VITE_OIDC_CLIENT_ID: 'other' }, { VITE_ENABLE_LOCAL_PROFILES: 'false' }]) {
      expect(() => trialProxy({ ...env, ...override })).toThrow('private_developer_world_required');
    }
  });

  it('loads no editor code on denial or a replaced connection', async () => {
    const load = vi.fn(), callReducer = vi.fn().mockRejectedValueOnce(new Error('owner_required')).mockResolvedValue(undefined);
    await expect(enterTrial({ callReducer }, () => true, load)).rejects.toThrow('owner_required');
    await enterTrial({ callReducer }, () => false, load);
    expect(load).not.toHaveBeenCalled();
  });

  it('returns the character if the editor fails to load after being granted access', async () => {
    const calls: string[] = [];
    await expect(enterTrial({ callReducer: async name => { calls.push(name); } }, () => true, async () => {
      calls.push('load'); throw new Error('failed');
    })).rejects.toThrow('failed');
    expect(calls).toEqual(['begin_developer_mode', 'load', 'end_developer_mode']);
  });

  it('edits one greeting through Studio and waits for those words in a newer verified game revision', async () => {
    const rows = bootstrapContentRows().map(({ id, kind, json }) => ({ id, kind, json }));
    const head = { packId: 'live', revision: 8n, contentHash: contentDefinitionRowsHash(rows), engineVersion: 1, definitionCount: rows.length };
    const game = new LiveContentRegistry('trial', null);
    const initial = game.update(head, rows);
    expect(initial.status).toBe('ready');
    const session = greetingSession({ head, rows, publish: async request => {
      expect(request.expectedRevision).toBe(8n);
      expect(request.deletes).toBe('[]');
    } });
    const person = session.people()[0]!, talk = session.talk(person.dialogue)!;
    expect(session.talk(merchantTalk(person.dialogue!.slice('dialogue:'.length)))).toBe(talk);
    const changed = withLetter(talk, talk.initialNodeId, { body: 'Good morning from the square.' });
    expect(session.change('greeting', [changed])).toBe(true);
    session.undo(); expect(session.changes).toHaveLength(0);
    session.redo(); expect(session.model.snapshot().canPublish).toBe(true);
    const sent = await session.model.publish('talk.unit-test', 'Change a greeting');
    const updates = JSON.parse(sent.upserts) as ContentDefinitionRow[];
    expect(updates).toMatchObject([{ id: talk.id, kind: 'dialogue' }]);
    const host = { head, live: () => ({ revision: game.state.head!.revision, dialogues: game.state.registry.dialogues }) };
    expect(greetingArrived(host, changed)).toBe(false);
    game.update({ ...head, revision: 9n }, rows);
    expect(greetingArrived(host, changed)).toBe(false);
    const after = rows.map(row => row.id === talk.id ? updates[0]! : row);
    expect(game.update({ ...head, revision: 10n, contentHash: contentDefinitionRowsHash(after) }, after).status).toBe('ready');
    expect(greetingArrived(host, changed)).toBe(true);
  });
});
