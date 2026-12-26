import { describe, expect, it, vi } from 'vitest';
import type { DbConnection } from '@orchard/world-bindings';
import { bootstrapContentRows, contentDefinitionRowsHash } from '@orchard/sim';
import { sealQuestRows, testScene } from '@orchard/sim/quest-engine';
import { openAuthoring } from '../packages/studio/src/embedded/authoring.js';
import { mapDrafts } from '../packages/studio/src/embedded/map.js';
import { liveMap } from '../packages/studio/src/embedded/map-live.js';
import { StudioShellController } from '../packages/studio/src/shell/controller.js';
import { studioItemsModel, studioPeopleModel } from '../packages/studio/src/tools/items/live-model.js';
import { gameCanOpen } from '../packages/studio/src/tools/paint/embedded-tools.js';
import type { StudioFrameApp } from '../packages/studio/src/tools/paint/app.js';

const ROWS = bootstrapContentRows().map(({ id, kind, json }) => ({ id, kind, json }));
let accounts = 0;
function fixture(more: readonly { id: string; kind: string; json: string }[] = []) {
  // The quests of the repository are sealed already, and nobody here knows their words.
  const letters = sealQuestRows(more, () => undefined), data = [...ROWS, ...letters.rows].map(row => ({ ...row }));
  const hash = contentDefinitionRowsHash(data);
  const account = `trial-${accounts++}`;
  let revision = 1n;
  const overrides: { scope: string; revokedAt: bigint }[] = [];
  const empty = { iter: () => [] }, unsubscribe = vi.fn();
  let applied: () => void;
  const subscription = {
    onApplied(fn: () => void) { applied = fn; return this; },
    onError() { return this; },
    subscribe: vi.fn(() => { queueMicrotask(applied); return { isActive: () => true, unsubscribe }; }),
  };
  const connection = {
    identity: { toHexString: () => account },
    subscriptionBuilder: () => subscription,
    db: {
      ownMembership: { iter: () => [{ role: 'admin', blocked: false }] },
      ownStudioScopeGrants: { iter: () => overrides }, ownContentRevisions: empty,
      contentHead: { packId: { find: () => ({ packId: 'live', revision, contentHash: hash, definitionCount: data.length, engineVersion: 1 }) } },
      runtimeContentDefinitions: { iter: () => data },
      worldChunkShadow: { spaceId: { find: () => null } },
      playerPublic: empty, playerAppearance: empty, worldWildlifeProfile: empty, worldPlaceable: empty,
      worldCombatTarget: empty, worldResource: empty, worldSurface: empty, worldNpc: empty, playerPosition: empty, homestead: empty,
    },
    reducers: { publishContentChangeSet: vi.fn(), restoreContentRevision: vi.fn(), tryScene: vi.fn() },
    procedures: { readQuestLetters: vi.fn(async ({ seals }: { seals: string[] }) => letters.letters.filter(({ seal }) => seals.includes(seal))) },
  } as unknown as DbConnection;
  return { game: { connection, role: 'admin' as const, hash, current: () => true }, data, overrides,
    next: () => { revision++; }, unsubscribe, subscribe: subscription.subscribe };
}

describe('developer authoring', () => {
  it('uses the game catalogue with Studio models, borrows only private rows and closes them on return', async () => {
    const { game, overrides, next, unsubscribe, subscribe } = fixture();
    const drafts = mapDrafts(game.connection), author = await openAuthoring(game, drafts);
    expect(subscribe).toHaveBeenCalledOnce();
    expect(subscribe).toHaveBeenCalledWith(['SELECT * FROM own_studio_scope_grants', 'SELECT * FROM own_content_revisions']);
    const live = liveMap(game, () => {}, author);
    const controller = new StudioShellController(async () => live.adapter, undefined, () => {});
    controller.chooseEnvironment('local');
    await controller.connectExplicit();
    const app = { controller, game: {} } as StudioFrameApp;
    for (const path of ['/author/items', '/author/npcs', '/author/dialogue', '/author/quests', '/author/rooms', '/author/names', '/author/rules', '/build/map']) expect(gameCanOpen(app, path)).toBe(true);
    expect(gameCanOpen(app, '/operate/membership')).toBe(false);
    const people = studioPeopleModel(controller, 'write'), items = studioItemsModel(controller, 'write');
    expect(people.snapshot().definitions.some(row => row.kind === 'npc')).toBe(true);
    expect(items.snapshot().definitions.some(row => row.kind === 'item')).toBe(true);
    expect(people.snapshot().headRevision).toBe(1n);
    const item = items.definitions('item').find(entry => !entry.retired)!;
    const person = people.definitions('npc').find(entry => !entry.retired)!;
    expect(people.upsertDefinitions([{ ...person, displayName: 'Village gardener' }]).canPublish).toBe(true);
    expect(items.upsertDefinitions([{ ...item, displayName: 'Garden tool' }]).canPublish).toBe(true);
    const request = await items.publish('trial', 'Rename an item');
    expect(JSON.parse(request.upserts)).toMatchObject([{ id: item.id, kind: 'item' }]);
    expect(game.connection.reducers.publishContentChangeSet).toHaveBeenCalledWith(request);
    next(); live.sync();
    expect(live.adapter.view().contentHead?.revision).toBe(2n);
    overrides.push({ scope: 'actors', revokedAt: 1n });
    expect(author.valid()).toBe(false);
    await expect(live.adapter.publishContentChangeSet!(request)).rejects.toThrow('access_changed');
    expect(game.connection.reducers.publishContentChangeSet).toHaveBeenCalledOnce();
    controller.disconnect();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('keeps only the revision pointers on reconnect for this account and page', () => {
    const { game } = fixture(), drafts = mapDrafts(game.connection);
    drafts.published.content = { page: 'quest', draft: 'talk', revision: 7n, again: true };
    drafts.published.map = { revision: 4, again: false };
    expect(mapDrafts({ ...game.connection } as DbConnection).published).toBe(drafts.published);
    expect(mapDrafts(fixture().game.connection).published).toEqual({});
  });

  it('refuses to send anything while the character plays', async () => {
    const { game } = fixture(); let sits = true; const parked = { ...game, current: () => sits }, live = liveMap(parked, () => {}, await openAuthoring(parked, mapDrafts(game.connection))); live.adapter.connect();
    await live.adapter.publishContentChangeSet!({} as never); sits = false; await expect(live.adapter.publishContentChangeSet!({} as never)).rejects.toThrow('not_connected'); await expect(live.adapter.restoreContentRevision!({} as never)).rejects.toThrow('not_connected'); sits = true; await live.adapter.publishContentChangeSet!({} as never); expect(game.connection.reducers.publishContentChangeSet).toHaveBeenCalledTimes(2);
  });

  it('honours explicit revocation, keeps drafts in memory and refuses incomplete catalogue rows', async () => {
    const { game, overrides, data, unsubscribe } = fixture();
    overrides.push({ scope: 'items_economy', revokedAt: 1n });
    const author = await openAuthoring(game, mapDrafts(game.connection));
    expect(author.scopes).not.toContain('items_economy');
    author.contentDrafts.save('item', 'draft');
    expect(mapDrafts(game.connection).getItem('item')).toBe('draft');
    expect(mapDrafts({} as DbConnection).getItem('item')).toBeNull();
    author.close();
    data.pop();
    await expect(openAuthoring(game, mapDrafts(game.connection))).rejects.toThrow('content_changed');
    expect(unsubscribe).toHaveBeenCalledTimes(2);
  });

  it('puts the words back into a sealed quest for somebody who may write quests, and for nobody else', async () => {
    const sample = { id: 'quest:sample_scene', kind: 'quest', json: JSON.stringify({ id: 'quest:sample_scene', kind: 'quest', schemaVersion: 1, title: 'A sample', summary: 'Find the bread.', giver: 'npc:marlow', start: 'look',
      stages: [{ id: 'look', title: 'Look', goals: [], scene: testScene(0, 20, 30), lines: [{ id: 'over', to: 'won', trigger: { kind: 'scene' } }] }], endings: [{ id: 'won', outcome: 'success' }] }) };
    const { game, data } = fixture([sample]), changed = vi.fn(), quest = (author: Awaited<ReturnType<typeof openAuthoring>>) => author.view().contentDefinitions.find(({ id }) => id === sample.id)!.json;
    expect(data.find(({ id }) => id === sample.id)!.json).not.toContain('This is a test');
    const author = await openAuthoring(game, mapDrafts(game.connection), changed);
    await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce()); expect(quest(author)).toContain('This is a test');
    // What is shown has a proof of its own. What was sent is still known, so the map can tell that nothing changed.
    expect(contentDefinitionRowsHash(author.view().contentDefinitions)).toBe(author.view().contentHead!.contentHash); expect(author.sent()).toBe(game.hash);
    const live = liveMap(game, () => {}, author);
    const controller = new StudioShellController(async () => live.adapter, undefined, () => {});
    controller.chooseEnvironment('local');
    await controller.connectExplicit();
    const model = studioPeopleModel(controller, 'write');
    const entry = model.definitions('quest').find(row => row.id === sample.id)!;
    model.upsertDefinition({ ...entry, title: 'Another sample' });
    model.persistDraft();
    const saved = author.contentDrafts.load('orchard:studio:people-draft');
    expect(saved).toContain('Another sample');
    expect(saved).not.toContain('This is a test');
    expect(saved).toContain('✉');
    model.restorePersistedDraft();
    expect(JSON.stringify(model.snapshot().diffs[0]?.after)).toContain('This is a test');
    controller.disconnect();
    const other = fixture([sample]); other.overrides.push({ scope: 'narrative', revokedAt: 1n });
    const reader = await openAuthoring(other.game, mapDrafts(other.game.connection)); expect(other.game.connection.procedures.readQuestLetters).not.toHaveBeenCalled(); expect(quest(reader)).not.toContain('This is a test');
  });

  it('sends a scene to be tried over the socket of the game, and only while Studio is open there', async () => {
    const { game } = fixture(), live = liveMap(game, () => {}, await openAuthoring(game, mapDrafts(game.connection)));
    await expect(live.adapter.tryScene!('{}', [0])).rejects.toThrow('not_connected');
    live.adapter.connect(); await live.adapter.tryScene!('{"a":1}', [0, 2]);
    expect(game.connection.reducers.tryScene).toHaveBeenCalledWith({ scene: '{"a":1}', path: [0, 2] });
  });
});
