import { Identity, Timestamp } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRows, buildContentRegistry, contentDefinitionRowsHash } from '@orchard/sim';
import { openTile, sample, SAMPLE, second } from '@orchard/sim/private-places-fixture';
import stageAContentRows from '../../../sim/src/content/fixtures/stage-a-content-459.json';
import {
  CLIENT_CONTENT_ENGINE_VERSION,
  contentStoreReport,
  LiveContentRegistry,
  type ContentStorage,
  type LiveContentHead,
} from './live-content.js';
import { clientErrorReporter } from '../client-error-reporter.js';

class MemoryStorage implements ContentStorage {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void { this.values.set(key, value); }
  removeItem(key: string): void { this.values.delete(key); }
}

function fixture(): { readonly rows: ReturnType<typeof bootstrapContentRows>; readonly head: LiveContentHead } {
  const rows = bootstrapContentRows();
  return { rows, head: {
    packId: 'live', revision: 4n,
    contentHash: buildContentRegistry(rows).registry.contentHash,
    engineVersion: CLIENT_CONTENT_ENGINE_VERSION,
    definitionCount: rows.length,
  } };
}

/** The order of rows means nothing: the fingerprint sorts them, and the world gives them in any order. */
const sorted = <T extends { readonly id: string }>(all: readonly T[]): T[] => [...all].sort((a, b) => a.id < b.id ? -1 : 1);

describe('live client content registry', () => {
  it('has the private places that were sent beside the content, and saves only the content', () => {
    const { rows, head } = fixture(), storage = new MemoryStorage(), content = new LiveContentRegistry('places', storage);
    content.update(head, rows); const open = content.state;
    content.setPrivatePlaces([{ json: JSON.stringify(sample(openTile(open.registry))) }, { json: 'broken' }, { json: JSON.stringify(second()) }]);
    expect(content.state.registry.spaces.get('space:sample_one')?.spaceId).toBe(SAMPLE.spaceId); expect(content.state).toBe(content.state);
    expect(content.publishedCount).toBe(open.registry.definitions.size);
    expect(content.privateDoors.map(({ id }) => id)).toContain(SAMPLE.in); expect(content.state.registry.contentHash).toBe(open.registry.contentHash);
    // The next revision still has them, and nothing of them is ever on the disk.
    expect(content.update({ ...head, revision: 5n }, rows).registry.spaces.has('space:sample_one')).toBe(true); expect([...storage.values.values()].join()).not.toContain('sample_one');
    content.setPrivatePlaces([]); expect(content.state.registry.spaces.has('space:sample_one')).toBe(false); expect(content.privateDoors).toEqual([]);
  });

  const stageAHead: LiveContentHead = {
    packId: 'live', revision: 1n, contentHash: 'ba28da55',
    engineVersion: CLIENT_CONTENT_ENGINE_VERSION, definitionCount: 459,
  };

  it('accepts the original production payloads across parser normalization and cache restoration', () => {
    expect(contentDefinitionRowsHash(stageAContentRows)).toBe(stageAHead.contentHash);
    const projected = buildContentRegistry(stageAContentRows);
    expect(projected.report.valid).toBe(true);
    expect(projected.registry.contentHash).not.toBe(stageAHead.contentHash);
    const storage = new MemoryStorage();
    const content = new LiveContentRegistry('stage-a', storage);
    const ready = content.update(stageAHead, stageAContentRows);
    expect(ready).toMatchObject({ source: 'live', status: 'ready', issues: [], head: stageAHead });
    expect(ready.registry.items.get('item:wood')?.onUse).toEqual([]);
    expect(content.liveRows.find(({ id }) => id === 'item:wood')?.json)
      .toBe(stageAContentRows.find(({ id }) => id === 'item:wood')?.json);
    const restored = new LiveContentRegistry('stage-a', storage);
    expect(restored.state).toMatchObject({ source: 'cache', status: 'ready', head: stageAHead });
    expect(sorted(restored.liveRows)).toEqual(sorted(content.liveRows));
  });

  it('rejects stored-payload tampering even when parsing discards the changed field', () => {
    const content = new LiveContentRegistry('stage-a', null);
    const ready = content.update(stageAHead, stageAContentRows);
    const changed = stageAContentRows.map((row) => row.id !== 'item:wood' ? row : {
      ...row, json: JSON.stringify({ ...JSON.parse(row.json), unrecognizedField: 'tampered' }),
    });
    expect(buildContentRegistry(changed).registry.contentHash).toBe(ready.registry.contentHash);
    const invalid = content.update(stageAHead, changed);
    expect(invalid.status).toBe('invalid');
    expect(invalid.issues).toContain('content_hash_mismatch');
    expect(invalid.registry).toBe(ready.registry);
  });

  it('retains semantic, count, and identity validation after a stored hash matches', () => {
    const content = new LiveContentRegistry('stage-a', null);
    const ready = content.update(stageAHead, stageAContentRows);
    const brokenReference = stageAContentRows.map((row) => row.kind !== 'recipe' ? row : {
      ...row, json: JSON.stringify({ ...JSON.parse(row.json), output: { item: 'item:missing', count: 1 } }),
    });
    const semanticFailure = content.update({ ...stageAHead,
      contentHash: contentDefinitionRowsHash(brokenReference) }, brokenReference);
    expect(semanticFailure.status).toBe('invalid');
    expect(semanticFailure.issues).not.toContain('content_hash_mismatch');
    expect(semanticFailure.registry).toBe(ready.registry);
    expect(content.update({ ...stageAHead, definitionCount: 458 }, stageAContentRows).issues)
      .toContain('content_definition_count_mismatch');
    const malformed = stageAContentRows.map((row, index) => index === 0 ? { ...row, json: '{' } : row);
    expect(content.update(stageAHead, malformed)).toMatchObject({ status: 'invalid', registry: ready.registry });
    expect(content.state.issues).toContain('content_payload_hash_invalid');
    const duplicates = stageAContentRows.map((row, index) => index === 1 ? stageAContentRows[0]! : row);
    expect(content.update(stageAHead, duplicates).issues).toContain('content_payload_hash_invalid');
  });

  it('rejects a tampered historical cache without adopting its runtime projection', () => {
    const storage = new MemoryStorage();
    const content = new LiveContentRegistry('stage-a', storage);
    content.update(stageAHead, stageAContentRows);
    const key = 'orchard:content:stage-a:v1';
    const stored = JSON.parse(storage.values.get(key)!);
    stored.changed[0].json = JSON.stringify({ ...JSON.parse(stored.changed[0].json), injected: true });
    storage.values.set(key, JSON.stringify(stored));
    const restored = new LiveContentRegistry('stage-a', storage);
    expect(restored.state).toMatchObject({ source: 'bootstrap', status: 'waiting' });
    expect(storage.values.size).toBe(0);
  });

  it('adopts and persists only a complete compatible live revision', () => {
    const storage = new MemoryStorage();
    const source = fixture();
    const content = new LiveContentRegistry('test', storage);
    expect(content.update(source.head, source.rows)).toMatchObject({ source: 'live', status: 'ready' });
    expect(storage.values.size).toBe(1);
    const restored = new LiveContentRegistry('test', storage);
    expect(restored.state).toMatchObject({ source: 'cache', status: 'ready', head: { revision: 4n } });
  });

  it('keeps the last verified registry across partial, corrupt, and incompatible updates', () => {
    const source = fixture();
    const content = new LiveContentRegistry('test', null);
    const ready = content.update(source.head, source.rows);
    const partial = content.update(source.head, source.rows.slice(1));
    expect(partial.status).toBe('invalid');
    expect(partial.registry).toBe(ready.registry);
    const incompatible = content.update({ ...source.head, engineVersion: 2 }, source.rows);
    expect(incompatible.status).toBe('engine_update_required');
    expect(incompatible.registry).toBe(ready.registry);
  });

  it('builds a registry once for content it has already checked', () => {
    const storage = new MemoryStorage(), source = fixture();
    const first = new LiveContentRegistry('test', storage), bundled = first.state.registry;
    expect(first.update(source.head, source.rows).registry).toBe(bundled);
    expect(new LiveContentRegistry('test', storage).state).toMatchObject({ source: 'cache', status: 'ready' });
    // The same again: nothing is worked out or written, and the state stays the same object.
    const ready = first.state;
    storage.values.clear();
    expect(first.update({ ...source.head }, source.rows.map((row) => ({ ...row })))).toBe(ready);
    expect(storage.values.size).toBe(0);
    // A new revision with other content is built and stored.
    const rows = source.rows.map((row) => row.id !== 'item:wood' ? row : { ...row, json: JSON.stringify({ ...JSON.parse(String(row.json)), displayName: 'Oak' }) });
    const next = first.update({ ...source.head, revision: 5n, contentHash: contentDefinitionRowsHash(rows) }, rows);
    expect(next.status).toBe('ready');
    expect(next.registry).not.toBe(bundled);
    expect(next.registry.items.get('item:wood')?.displayName).toBe('Oak');
    expect(storage.values.size).toBe(1);
  });

  it('checks changed rows under an unchanged head', () => {
    const source = fixture(), content = new LiveContentRegistry('test', null);
    content.update(source.head, source.rows);
    const changed = source.rows.map((row) => row.id !== 'item:wood' ? row : { ...row, json: JSON.stringify({ ...JSON.parse(String(row.json)), displayName: 'Oak' }) });
    expect(content.update(source.head, changed)).toMatchObject({ status: 'invalid', issues: ['content_hash_mismatch'] });
    // A refused revision keeps its head; its fingerprint must not vouch for the registry that stayed.
    const refused = { ...source.head, revision: 5n, contentHash: contentDefinitionRowsHash(changed), definitionCount: 1 };
    expect(content.update(refused, changed).status).toBe('invalid');
    expect(content.update({ ...refused, definitionCount: changed.length }, changed).registry.items.get('item:wood')?.displayName).toBe('Oak');
  });

  it('takes content it already holds by its head alone, and asks for the rows of any other', () => {
    const storage = new MemoryStorage(), source = fixture();
    // The game's own files hold it. A copy in the store is let go: the next start would read it for nothing.
    new LiveContentRegistry('test', storage).update(source.head, source.rows);
    const content = new LiveContentRegistry('test', storage), bundled = content.state.registry;
    const head = { ...source.head, revision: 9n };
    expect(content.needsRows(head)).toBe(false);
    expect(content.update(head, null)).toMatchObject({ source: 'live', status: 'ready', head: { revision: 9n } });
    expect(content.state.registry).toBe(bundled);
    expect(content.update({ ...head }, null)).toBe(content.state);
    expect(content.liveRows).toEqual(source.rows);
    expect(storage.values.size).toBe(0);
    // Other content: the rows are needed once, and then the store holds them for the next start.
    const rows = source.rows.map((row) => row.id !== 'item:wood' ? row : { ...row, json: JSON.stringify({ ...JSON.parse(String(row.json)), displayName: 'Oak' }) });
    const changed = { ...head, revision: 10n, contentHash: contentDefinitionRowsHash(rows) };
    expect(content.needsRows(changed)).toBe(true);
    content.update(changed, rows);
    const next = new LiveContentRegistry('test', storage);
    expect(next.needsRows(changed)).toBe(false);
    expect(next.update(changed, null).registry.items.get('item:wood')?.displayName).toBe('Oak');
    expect(next.liveRows.find(({ id }) => id === 'item:wood')?.json).toContain('Oak');
    expect(storage.values.size).toBe(1);
    // Back to what the game's files hold.
    expect(next.update({ ...head, revision: 11n }, null).registry.items.get('item:wood')?.displayName).not.toBe('Oak');
    expect(next.liveRows).toEqual(source.rows);
    // A wrong count is no match, and a newer engine is refused without a single row.
    expect(next.needsRows({ ...head, definitionCount: 1 })).toBe(true);
    expect(next.needsRows({ ...head, engineVersion: 2 })).toBe(false);
    expect(next.update({ ...head, engineVersion: 2 }, null).status).toBe('engine_update_required');
  });

  it('keeps content for the next start when the head is a whole row of the world', () => {
    const storage = new MemoryStorage(), source = fixture();
    const rows = source.rows.map((row) => row.id !== 'item:wood' ? row : { ...row, json: JSON.stringify({ ...JSON.parse(String(row.json)), displayName: 'Oak' }) });
    // The table has more columns than the client reads, a time and an identity among them. JSON refuses both.
    const head = { ...source.head, contentHash: contentDefinitionRowsHash(rows), updatedBy: Identity.zero(), updatedAt: new Timestamp(1n), clientMutationId: 'a-price' };
    expect(new LiveContentRegistry('test', storage).update(head, rows).status).toBe('ready');
    const next = new LiveContentRegistry('test', storage);
    expect(next.needsRows(head)).toBe(false);
    expect(next.update(head, null)).toMatchObject({ source: 'live', status: 'ready' });
    expect(next.state.registry.items.get('item:wood')?.displayName).toBe('Oak');
  });

  /** One item renamed, one definition gone, one added. Rows as the world sends them: without a slug. */
  function published(source: ReturnType<typeof fixture>) {
    const wood = source.rows.find(({ id }) => id === 'item:wood')!, definition = JSON.parse(String(wood.json)) as Record<string, unknown>;
    const plain = source.rows.filter(({ id }) => id !== 'item:wood').at(-1)!;
    const added = { ...wood, id: 'item:wood_of_a_test', slug: 'wood_of_a_test', json: JSON.stringify({ ...definition, id: 'item:wood_of_a_test', displayName: 'Added' }) };
    const rows = [...source.rows.filter(({ id }) => id !== 'item:wood' && id !== plain.id), added, { ...wood, json: JSON.stringify({ ...definition, displayName: 'Oak' }) }].map(({ id, kind, json }) => ({ id, kind, json }));
    return { rows, without: plain.id, head: { ...source.head, revision: 5n, contentHash: contentDefinitionRowsHash(rows), definitionCount: rows.length } };
  }

  it("keeps only what differs from the game's own files, and puts the whole content together from it", () => {
    const storage = new MemoryStorage(), { rows, without, head } = published(fixture());
    const first = new LiveContentRegistry('test', storage);
    expect(first.update(head, rows)).toMatchObject({ status: 'ready', issues: [] });
    const text = [...storage.values.values()][0]!;
    expect(contentStoreReport()).toEqual({ state: 'kept', changed: 2, gone: 1, letters: text.length, problem: null });
    expect(text.length).toBeLessThan(10_000);
    const next = new LiveContentRegistry('test', storage);
    expect(next.state).toMatchObject({ source: 'cache', status: 'ready', head });
    expect(next.needsRows(head)).toBe(false);
    expect(sorted(next.liveRows).map(({ id, kind, json }) => ({ id, kind, json }))).toEqual(sorted(rows));
    expect(next.state.registry.definitions.has(without)).toBe(false);
    expect(next.state.registry.items.get('item:wood_of_a_test')?.displayName).toBe('Added');
    expect(contentStoreReport().state).toBe('kept');
  });

  it('lets go of what was kept beside other files of the game', () => {
    const storage = new MemoryStorage(), { rows, head } = published(fixture());
    new LiveContentRegistry('test', storage).update(head, rows);
    const [key, text] = [...storage.values.entries()][0]!;
    storage.values.set(key, JSON.stringify({ ...JSON.parse(text), base: 'of-an-older-release' }));
    const next = new LiveContentRegistry('test', storage);
    expect(next.state).toMatchObject({ source: 'bootstrap', status: 'waiting' });
    expect(next.needsRows(head)).toBe(true);
    expect(storage.values.size).toBe(0);
    expect(contentStoreReport()).toMatchObject({ state: 'dropped', problem: 'Error: content_cache_of_other_files' });
  });

  it('shows that the browser did not keep the content, and plays on with it', () => {
    const told = vi.spyOn(clientErrorReporter, 'capture').mockReturnValue(null), storage = new MemoryStorage(), { rows, head } = published(fixture());
    storage.setItem = () => { throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); };
    expect(new LiveContentRegistry('test', storage).update(head, rows).registry.items.get('item:wood')?.displayName).toBe('Oak');
    expect(contentStoreReport()).toMatchObject({ state: 'failed', changed: 2, gone: 1, problem: expect.stringContaining('quota') });
    expect(told).toHaveBeenCalledExactlyOnceWith('content', expect.stringContaining('2 changed, 1 gone'));
    told.mockRestore();
  });

  it('builds an isolated draft overlay without mutating the live base', () => {
    const source = fixture();
    const content = new LiveContentRegistry('test', null);
    content.update(source.head, source.rows);
    const wood = source.rows.find(({ id }) => id === 'item:wood')!;
    const definition = JSON.parse(String(wood.json)) as Record<string, unknown>;
    const draft = content.withDraft({ upserts: [{ ...wood, json: JSON.stringify({ ...definition, displayName: 'Draft Oak' }) }], deletes: [] });
    expect(draft.source).toBe('draft');
    expect(draft.registry.items.get('item:wood')?.displayName).toBe('Draft Oak');
    expect(content.state.registry.items.get('item:wood')?.displayName).toBe('Wood');
  });

  it('makes the same published definition visible to two clients without reload', () => {
    const source = fixture();
    const wood = source.rows.find(({ id }) => id === 'item:wood')!;
    const definition = JSON.parse(String(wood.json)) as Record<string, unknown>;
    const rows = source.rows.map((row) => row.id === wood.id
      ? { ...row, json: JSON.stringify({ ...definition, displayName: 'Published Oak' }) }
      : row);
    const head = {
      ...source.head,
      revision: source.head.revision + 1n,
      contentHash: buildContentRegistry(rows).registry.contentHash,
    };
    const first = new LiveContentRegistry('first', null);
    const second = new LiveContentRegistry('second', null);
    first.update(source.head, source.rows);
    second.update(source.head, source.rows);
    expect(first.update(head, rows).registry.items.get('item:wood')?.displayName).toBe('Published Oak');
    expect(second.update(head, rows).registry.items.get('item:wood')?.displayName).toBe('Published Oak');
  });

  it('deletes a corrupt cache and falls back to the bootstrap registry', () => {
    const storage = new MemoryStorage();
    storage.setItem('orchard:content:test:v1', '{oops');
    const content = new LiveContentRegistry('test', storage);
    expect(content.state).toMatchObject({ source: 'bootstrap', status: 'waiting' });
    expect(storage.values.size).toBe(0);
  });
});
