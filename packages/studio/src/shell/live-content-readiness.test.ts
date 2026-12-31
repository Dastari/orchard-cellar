import { describe, expect, it, vi } from 'vitest';
import { Identity, Timestamp } from 'spacetimedb';
import { bootstrapContentRows, contentDefinitionRowsHash } from '@orchard/sim';
import type { StudioConnectionView, StudioLiveAdapter } from './studio-connection.js';
import { studioLiveContentSnapshot } from './live-content-readiness.js';

const metadata = { updatedBy: Identity.fromString('01'.repeat(32)), updatedAt: new Timestamp(0n) };

function liveView(patch: Partial<StudioConnectionView> = {}): StudioConnectionView {
  return {
    connected: true, synchronizing: false, identity: 'author', role: 'content_editor',
    contentRevision: 1n, mapRevision: null, mapDocument: null, publishingMap: false,
    worldMutating: false, error: null,
    rows: { placeables: [], npcs: [], homesteads: [], players: [] },
    ...patch,
  };
}

function adapter(view: StudioConnectionView): StudioLiveAdapter {
  return { view: () => view, connect: vi.fn(), disconnect: vi.fn() };
}

describe('Studio verified live-content readiness', () => {
  it('keeps bootstrap compatibility explicit to adapter-free offline mode', () => {
    expect(studioLiveContentSnapshot(null)).toMatchObject({
      mode: 'offline', contentKey: 'offline:bootstrap', definitions: null,
    });
  });

  it('never treats an empty or null-head connected subscription as offline content', () => {
    expect(studioLiveContentSnapshot(adapter(liveView({ contentHead: null, contentDefinitions: [] }))))
      .toMatchObject({ mode: 'unavailable', definitions: null });
    expect(studioLiveContentSnapshot(adapter(liveView({
      synchronizing: true, contentHead: undefined, contentDefinitions: undefined,
    })))).toMatchObject({ mode: 'loading', definitions: null });
  });

  it('accepts only a complete content-keyed and hash-verified live registry', () => {
    const source = bootstrapContentRows();
    const revision = 7n;
    const rows = source.map((row) => ({
      ...row, json: String(row.json), slug: row.id.split(':')[1]!, revision,
      hash: contentDefinitionRowsHash([row]), ...metadata,
    }));
    const hash = contentDefinitionRowsHash(source);
    const snapshot = studioLiveContentSnapshot(adapter(liveView({
      contentHead: {
        packId: 'live', revision, contentHash: hash, definitionCount: rows.length,
        engineVersion: 1, clientMutationId: 'readiness.test', ...metadata,
      },
      contentDefinitions: rows,
    })));
    expect(snapshot).toMatchObject({ mode: 'ready', contentKey: `7:${hash}` });
    expect(snapshot.definitions).toHaveLength(rows.length);

    const stale = studioLiveContentSnapshot(adapter(liveView({
      contentHead: {
        packId: 'live', revision, contentHash: '00000000', definitionCount: rows.length,
        engineVersion: 1, clientMutationId: 'readiness.stale', ...metadata,
      },
      contentDefinitions: rows,
    })));
    expect(stale).toMatchObject({ mode: 'unavailable', definitions: null });
  });
});

it('reuses verified content across repaints but detects changed rows, heads and connection state', () => {
  const source = bootstrapContentRows();
  const revision = 3n;
  const rows = source.map(row => ({
    ...row, json: String(row.json), slug: row.id.split(':')[1]!, revision,
    hash: contentDefinitionRowsHash([row]), ...metadata,
  }));
  const head = { packId: 'live', revision, contentHash: contentDefinitionRowsHash(source),
    definitionCount: rows.length, engineVersion: 1, clientMutationId: 'repaint', ...metadata };
  const view = liveView({ contentHead: head, contentDefinitions: rows });
  let current = view;
  const live = { ...adapter(view), view: () => current };
  const first = studioLiveContentSnapshot(live);
  expect(first.mode).toBe('ready');
  expect(studioLiveContentSnapshot(live)).toBe(first);
  current = { ...view, contentDefinitions: rows.map(row => ({ ...row })) };
  expect(studioLiveContentSnapshot(live)).toBe(first);
  current = { ...view, synchronizing: true };
  expect(studioLiveContentSnapshot(live)).toMatchObject({ mode: 'loading', definitions: null });
  current = { ...view, connected: false };
  expect(studioLiveContentSnapshot(live)).toMatchObject({ mode: 'unavailable', definitions: null });
  current = { ...view, contentHead: { ...head, contentHash: '00000000' } };
  expect(studioLiveContentSnapshot(live).mode).toBe('unavailable');
  current = { ...view, contentHead: { ...head, revision: 4n } };
  expect(studioLiveContentSnapshot(live).contentKey).toBe(`4:${head.contentHash}`);
  const row = rows.at(-1)!;
  row.json = '{}';
  expect(studioLiveContentSnapshot(live)).toMatchObject({ mode: 'unavailable', definitions: null });
  rows.pop();
  expect(studioLiveContentSnapshot(live).mode).toBe('loading');
});

it('skips per-row scanning on cache hits when rows and elements are frozen', () => {
  const source = bootstrapContentRows();
  const revision = 9n;
  let jsonReads = 0;
  const rows = Object.freeze(source.map(row => {
    const slug = row.id.split(':')[1]!;
    const json = String(row.json);
    const entry = {
      id: row.id, kind: row.kind, slug, revision,
      hash: contentDefinitionRowsHash([row]), ...metadata,
      get json() { jsonReads += 1; return json; },
    };
    return Object.freeze(entry);
  }));
  const head = {
    packId: 'live', revision, contentHash: contentDefinitionRowsHash(source),
    definitionCount: rows.length, engineVersion: 1, clientMutationId: 'frozen', ...metadata,
  };
  const live = adapter(liveView({ contentHead: head, contentDefinitions: rows }));
  const first = studioLiveContentSnapshot(live);
  expect(first.mode).toBe('ready');
  const readsAfterVerify = jsonReads;
  expect(readsAfterVerify).toBeGreaterThan(0);

  for (let frame = 0; frame < 50; frame += 1) {
    expect(studioLiveContentSnapshot(live)).toBe(first);
  }
  expect(jsonReads).toBe(readsAfterVerify);
});
