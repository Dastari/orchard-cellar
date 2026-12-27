import { describe, expect, it, vi } from 'vitest';
import {
  bootstrapContentDefinitions,
  contentDefinitionsHash,
  type FrameContentDefinition,
  type SupportedContentDefinition,
} from '@orchard/sim';
import bootstrapManifest from './fixtures/bootstrap-pack-manifest.json';
import {
  createWorldAuthoringModel,
  diffWorldPackManifest,
  parseWorldPack,
  planBoundedPackImport,
  serializeWorldPack,
  WORLD_TABLE_KINDS,
  worldPackManifest,
} from './model.js';

describe('WorldAuthoringModel', () => {
  it('exposes the authored traversal policy through the generic world-table browser', () => {
    const model = createWorldAuthoringModel({ access: 'read_only' });
    expect(WORLD_TABLE_KINDS).toContain('world_rules');
    expect(WORLD_TABLE_KINDS).toContain('guild');
    expect(model.browser('world_rules').map(row => row.id)).toEqual(['world_rules:traversal']);
    expect(model.browser('guild').map(row => row.id)).toEqual(['guild:farmers', 'guild:fighters', 'guild:mages', 'guild:rangers']);
    expect(WORLD_TABLE_KINDS).toContain('zone');
    expect(model.browser('zone')).toEqual([]);
    expect(WORLD_TABLE_KINDS).toContain('land_rules');
    expect(model.browser('land_rules').map(row => row.id)).toEqual(['land_rules:friends', 'land_rules:open']);
  });
  it('counts the other definitions that name a row, also after a change and its undo', () => {
    const definitions = bootstrapContentDefinitions(), model = createWorldAuthoringModel({ access: 'write' });
    const rows = model.browser(undefined, '', true), named = rows.filter(row => row.referencedBy > 0);
    const naming = (id: string) => definitions.filter(other => other.id !== id && JSON.stringify(other).includes(`"${id}"`)).length;
    expect(named.length).toBeGreaterThan(20);
    for (const row of named.slice(0, 20)) expect(row.referencedBy, row.id).toBe(naming(row.id));
    const row = named.find(({ kind }) => kind === 'effect' || kind === 'frame' || kind === 'loot') ?? named[0]!;
    const user = definitions.find(other => other.id !== row.id && JSON.stringify(other).includes(`"${row.id}"`))!;
    model.delete(user.id);
    expect(model.browser(undefined, '', true).find(({ id }) => id === row.id)!.referencedBy).toBe(row.referencedBy - 1);
    model.undo();
    expect(model.browser(undefined, '', true).find(({ id }) => id === row.id)!.referencedBy).toBe(row.referencedBy);
  });
  it('shares deterministic browser, validation, history, diff, undo, and CAS publish state', async () => {
    const publishContentChangeSet = vi.fn(async () => undefined);
    const definitions = bootstrapContentDefinitions();
    const model = createWorldAuthoringModel({
      access: 'write',
      head: { packId: 'live', revision: 7n, engineVersion: 1,
        contentHash: contentDefinitionsHash(definitions), definitions },
      history: [{ revision: 7n, parentRevision: 6n, contentHash: contentDefinitionsHash(definitions),
        changeSetJson: '{"upserts":[],"deletes":[]}', inverseChangeSetJson: '{"upserts":[],"deletes":[]}',
        actor: 'owner', occurredAt: '2026-09-03T00:00:00Z', note: 'fixture' }],
      createPublishAdapter: () => ({ publishContentChangeSet, restoreContentRevision: async () => undefined }),
    });
    const crop = model.browser('crop')[0]!;
    expect(crop.referencedBy).toBeGreaterThanOrEqual(0);
    expect(model.browser('balance_group')[0]?.referencedBy).toBeGreaterThanOrEqual(0);
    const definition = model.definition(crop.id)!;
    model.upsert({ ...definition, displayName: 'Edited Crop' });
    expect(model.snapshot()).toMatchObject({ dirty: true, canUndo: true, canPublish: true, baseRevision: 7n });
    expect(model.snapshot().diffs[0]).toMatchObject({ id: crop.id, kind: 'update', changedPaths: ['$.displayName'] });
    model.undo(); expect(model.snapshot().dirty).toBe(false); model.redo();
    const request = await model.publish('world.fixture', 'world table parity');
    expect(request.expectedRevision).toBe(7n);
    expect(JSON.parse(request.upserts)).toHaveLength(1);
    expect(publishContentChangeSet).toHaveBeenCalledWith(request);
    expect(model.history()[0]?.note).toBe('fixture');
  });

  it('shows a client-only frame rule as an error only on the rows the draft edits (BUG-047)', () => {
    const definitions = bootstrapContentDefinitions();
    const chest = definitions.find(({ id }) => id === 'frame:chest') as FrameContentDefinition;
    const selfRule: FrameContentDefinition = { ...chest, panes: chest.panes.map((pane) => pane.id === 'backpack'
      ? { ...pane, restriction: { rejectedItems: ['item:apple'] } } : pane) };
    const open = (head: readonly SupportedContentDefinition[]) => createWorldAuthoringModel({
      access: 'write',
      head: { packId: 'live', revision: 7n, engineVersion: 1, contentHash: contentDefinitionsHash(head), definitions: head },
      createPublishAdapter: () => ({ publishContentChangeSet: vi.fn(async () => undefined), restoreContentRevision: async () => undefined }),
    });
    // Authoring the rule: the world would refuse it, so the author sees the error before publishing.
    const authoring = open(definitions).upsert(selfRule);
    expect(authoring.validation.errors).toContainEqual(expect.objectContaining({
      code: 'invalid_frame', definitionId: 'frame:chest', severity: 'error',
    }));
    expect(authoring.canPublish).toBe(false);
    // A head that already carries it only warns, and an unrelated edit stays publishable.
    const existing = open(definitions.map((definition) => definition.id === 'frame:chest' ? selfRule : definition));
    const crop = existing.browser('crop')[0]!;
    const unrelated = existing.upsert({ ...existing.definition(crop.id)!, displayName: 'Edited Crop' });
    expect(unrelated.validation.errors).toEqual([]);
    expect(unrelated.validation.warnings).toContainEqual(expect.objectContaining({ code: 'invalid_frame', definitionId: 'frame:chest' }));
    expect(unrelated.canPublish).toBe(true);
  });

  it('imports and exports one deterministic, bounded, validated pack', () => {
    const definitions = bootstrapContentDefinitions();
    const json = serializeWorldPack(definitions);
    expect(parseWorldPack(json)).toEqual([...definitions].sort((a, b) => a.id.localeCompare(b.id)));
    const batches = planBoundedPackImport(json, 40);
    expect(batches.every(({ definitions: batch }) => batch.length <= 40)).toBe(true);
    expect(batches.flatMap(({ definitions: batch }) => batch)).toHaveLength(definitions.length);
    expect(() => planBoundedPackImport(json, 101)).toThrow('content_import_batch_size_out_of_range');
    expect(worldPackManifest(definitions)).toEqual(expect.objectContaining({
      schemaVersion: 1, engineVersion: 1, definitionCount: definitions.length,
      contentHash: contentDefinitionsHash(definitions),
    }));
    expect(worldPackManifest(definitions)).toEqual(bootstrapManifest);
    const firstCrop = definitions.find(({ kind }) => kind === 'crop')!;
    expect(diffWorldPackManifest(definitions, bootstrapManifest)).toMatchObject({ matches: true, changedKinds: [] });
    expect(diffWorldPackManifest(definitions.map((definition) => definition.id === firstCrop.id
      ? { ...firstCrop, displayName: 'Fixture Diff' } : definition), bootstrapManifest))
      .toMatchObject({ matches: false, expectedHash: bootstrapManifest.contentHash, changedKinds: [] });
  });

  it('keeps playtests behind an injected live-admin seam and validates definition kinds', async () => {
    const definitions = bootstrapContentDefinitions();
    const offline = createWorldAuthoringModel({ access: 'anonymous' });
    const effect = definitions.find(({ kind }) => kind === 'effect')!;
    const request = { kind: 'apply_effect' as const, definitionId: effect.id, targetPlayer: 'Ari',
      reason: 'Test authored effect', clientMutationId: 'world.test.effect' };
    await expect(offline.playtest(request))
      .rejects.toThrow('world_playtest_live_admin_required');
    const run = vi.fn(async () => undefined);
    const live = createWorldAuthoringModel({ access: 'write', createPlaytestAdapter: () => ({ source: 'mock', run }) });
    await live.playtest(request); expect(run).toHaveBeenCalledWith(request);
    await expect(live.playtest({ ...request, definitionId: 'crop:wheat' })).rejects.toThrow('world_playtest_definition_mismatch');
  });

  it('browses and edits first-class resource definitions through the generic model', () => {
    expect(WORLD_TABLE_KINDS).toContain('resource');
    expect(WORLD_TABLE_KINDS).toContain('balance');
    expect(WORLD_TABLE_KINDS).toContain('progression');
    const model = createWorldAuthoringModel({ access: 'write' });
    const entry = model.browser('resource')[0];
    expect(entry).toMatchObject({ kind: 'resource', retired: false });
    const definition = model.definition(entry!.id)!;
    expect(definition.kind).toBe('resource');
    model.upsert({ ...definition, displayName: 'Reviewed Resource' });
    expect(model.definition(entry!.id)).toMatchObject({
      id: entry!.id,
      kind: 'resource',
      displayName: 'Reviewed Resource',
    });
    expect(model.snapshot()).toMatchObject({ dirty: true, validation: { valid: true } });
  });
});
