import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('spacetimedb/server', () => ({ SenderError: class SenderError extends Error {} }));
import type { WorldChunkManifest } from '@orchard/sim/world-chunk';
import { memoryTable, type MemoryTable, type Row } from '../memory-table.fixture.js';
import { clearOldLandChunks, OLD_CHUNKS_AT_ONCE, type ClearRequest, type InTransaction, type OldLandChunkTables } from './old-land-chunks.js';

const hashOf = (name: string): string => [...name].map(letter => letter.charCodeAt(0).toString(16).padStart(2, '0')).join('').padEnd(64, '0').slice(0, 64);
/** A map of a space from the names of its chunks, side by side. */
const map = (spaceId: number, ...names: string[]): WorldChunkManifest => ({ schema: 1, chunkSize: 64, spaceId, width: 64 * names.length, height: 64, assetRevision: 'art', sourceRevision: 1, sourceHash: 'x', metadata: {},
  chunks: names.map((name, cx) => ({ cx, cy: 0, contentHash: hashOf(name), byteLength: 100 })) });
type Shadows = MemoryTable & { readonly spaceId: MemoryTable['id'] };
let tables: Record<string, MemoryTable>, transactions: number, before: (transaction: number) => void;
const within: InTransaction = run => { transactions += 1; before(transactions); return run(tables as unknown as OldLandChunkTables); };
const count = (table: MemoryTable): MemoryTable => Object.assign(table, { count: () => BigInt(table.all().length) });
const names = (): string[] => tables['world_chunk_blob']!.all().map(({ contentHash }) => String.fromCharCode(...String(contentHash).match(/../gu)!.map(pair => parseInt(pair, 16)).filter(code => code > 0))).sort();
/** Hands the chunks of a map in, as rows of both tables; with `waits` they wait for their publication. */
function handIn(made: WorldChunkManifest, waits = false): void {
  for (const { cx, cy, contentHash, byteLength } of made.chunks) {
    if (tables['world_chunk_checked']!.id.find(contentHash) === null) { tables['world_chunk_blob']!.insert({ contentHash, bytes: [] }); tables['world_chunk_checked']!.insert({ contentHash, byteLength, spaceId: BigInt(made.spaceId), cx, cy, assetRevision: 'art', picturesJson: '[]' }); }
    if (waits) tables['world_chunk_blob_stage']!.insert({ contentHash });
  }
}
function publish(made: WorldChunkManifest): void {
  handIn(made); const spaceId = BigInt(made.spaceId), heads = tables['world_chunk_head']!, shadows = tables['world_chunk_shadow'] as Shadows;
  for (const row of heads.all()) if (row['spaceId'] === spaceId) heads.id.delete(row['id']);
  for (const { cx, cy, contentHash } of made.chunks) { heads.insert({ id: `${spaceId}:${cx}:${cy}`, spaceId, cx, cy, contentHash }); tables['world_chunk_blob_stage']!.id.delete(contentHash); }
  const old = shadows.spaceId.find(spaceId), row: Row = { mapId: `map-${spaceId}`, spaceId, revision: Number(old?.['revision'] ?? 0) + 1, manifestJson: JSON.stringify(made) };
  if (old === null) shadows.insert(row); else shadows.id.update(row);
}
const ask = (more: Partial<ClearRequest> = {}) => clearOldLandChunks(within, { wayBack: [], withoutWayBack: [], confirm: '', ...more });
/** First ask, then say yes to exactly that. */
const clear = (more: Partial<ClearRequest> = {}) => ask({ ...more, confirm: ask(more).confirm });
const json = (made: WorldChunkManifest): string => JSON.stringify(made);

const ISLAND_BEFORE = map(0, 'ia', 'ib'), ISLAND = map(0, 'ia', 'ic'), FIRST = map(7, 'a', 'b', 'c'), SECOND = map(7, 'a', 'd', 'e'), THIRD = map(7, 'f', 'd', 'e'), OTHER = map(8, 'x', 'y');
beforeEach(() => {
  transactions = 0; before = () => undefined;
  tables = { world_chunk_blob: count(memoryTable('contentHash')), world_chunk_checked: count(memoryTable('contentHash')), world_chunk_blob_stage: memoryTable('contentHash'),
    world_chunk_head: memoryTable('id'), world_chunk_shadow: memoryTable('mapId', {}, ['spaceId']), live_map_revision: memoryTable('id'), live_map_chunk_revision: count(memoryTable('id')) };
  publish(ISLAND_BEFORE); tables['live_map_revision']!.insert({ id: 1n }); tables['live_map_chunk_revision']!.insert({ id: 1n, manifestJson: json(ISLAND_BEFORE) }); publish(ISLAND);
  // From a try that was never published. Nothing of the island is touched, needed or not.
  handIn(map(0, 'iz')); publish(OTHER); publish(FIRST); publish(SECOND); publish(THIRD);
});

describe('old chunks of a land', () => {
  it('says what would go and removes nothing', () => {
    const all = names(), answer = ask({ wayBack: [json(SECOND)] });
    expect(answer).toMatchObject({ old: 2, oldBytes: 200, unlisted: 0, removed: 0, lands: [
      { spaceId: 7, revision: 3, shown: 3, waiting: 0, wayBack: 3, old: 2, oldBytes: 200 }, { spaceId: 8, revision: 1, shown: 2, waiting: 0, wayBack: 'not said', old: 0, oldBytes: 0 }] });
    expect(names()).toEqual(all);
  });

  it('removes only what neither the land as it is, nor the way back, nor any other map names', () => {
    expect(clear({ wayBack: [json(SECOND)] }).removed).toBe(2); expect(names()).toEqual(['a', 'd', 'e', 'f', 'ia', 'ib', 'ic', 'iz', 'x', 'y']);
    expect(tables['world_chunk_checked']!.all()).toHaveLength(10);
    // Both ways still work: every chunk is there.
    for (const made of [SECOND, THIRD, OTHER, ISLAND, ISLAND_BEFORE]) for (const { contentHash } of made.chunks) expect(tables['world_chunk_blob']!.id.find(contentHash)).not.toBeNull();
    expect(ask({ wayBack: [json(SECOND)] })).toMatchObject({ old: 0, confirm: '' });
  });

  it('wants to be told about the way back of each land that would lose something', () => {
    expect(() => clear()).toThrow('old_chunks_way_back_not_said:7'); expect(() => clear({ withoutWayBack: [8n] })).toThrow('old_chunks_way_back_not_said:7');
    expect(clear({ withoutWayBack: [7n] }).removed).toBe(3); expect(names()).toEqual(['d', 'e', 'f', 'ia', 'ib', 'ic', 'iz', 'x', 'y']);
  });

  it('refuses a way back that is none: the ground of today, one with chunks missing, one of the island, one that cannot be read', () => {
    const all = names();
    for (const [made, why] of [[json(THIRD), 'way_back_is_shown:7'], [json(map(7, 'a', 'q')), 'way_back_incomplete:7'], [json(ISLAND_BEFORE), 'way_back_of_the_island'], ['{}', 'manifest_unreadable:way back']] as const) expect(() => ask({ wayBack: [made] })).toThrow(`old_chunks_${why}`);
    expect(() => ask({ wayBack: [json(SECOND)], withoutWayBack: [7n] })).toThrow('old_chunks_way_back_twice:7'); expect(names()).toEqual(all);
  });

  it('leaves what is handed in for a publication to come', () => {
    handIn(map(7, 'n'), true); expect(clear({ wayBack: [json(SECOND)] })).toMatchObject({ old: 2, removed: 2, lands: [{ waiting: 1 }, {}] }); expect(names()).toContain('n');
  });

  it('removes only what was shown before: another answer needs another yes', () => {
    const { confirm } = ask({ withoutWayBack: [7n] }); publish(map(7, 'g')); const all = names();
    expect(() => ask({ withoutWayBack: [7n], confirm })).toThrow('old_chunks_changed'); expect(names()).toEqual(all);
  });

  it('keeps a chunk that somebody publishes or hands in again while others are being removed', () => {
    publish(map(7, ...Array.from({ length: OLD_CHUNKS_AT_ONCE + 4 }, (_, index) => `m${index % 10}${index > 9 ? 'x' : ''}`))); publish(THIRD);
    const more = { withoutWayBack: [7n] }, { confirm, old } = ask(more), last = [hashOf('m8'), hashOf('m9')] as const; expect(old).toBeGreaterThan(OLD_CHUNKS_AT_ONCE);
    // Two transactions look (the rows, the one map of the history), then each removes a few. The two are among the last ones.
    transactions = 0; before = transaction => { if (transaction === 4) { tables['world_chunk_head']!.insert({ id: '7:8:0', spaceId: 7n, contentHash: last[0] }); tables['world_chunk_blob_stage']!.insert({ contentHash: last[1] }); } };
    expect(ask({ ...more, confirm }).removed).toBe(old - 2); expect(names().filter(name => name.startsWith('m'))).toEqual(['m8', 'm9']);
  });

  it('stops when anything about the maps in use cannot be read', () => {
    const all = names(), shadow = tables['world_chunk_shadow'] as Shadows, head = tables['world_chunk_head']!, was = shadow.spaceId.find(7n)!;
    shadow.id.update({ ...was, manifestJson: '{"chunks":[]}' }); expect(() => ask()).toThrow('old_chunks_manifest_unreadable:space 7');
    shadow.id.update({ ...was, manifestJson: json(SECOND) }); expect(() => ask()).toThrow('old_chunks_heads_differ:7'); shadow.id.update(was);
    head.insert({ id: '11:0:0', spaceId: 11n, contentHash: hashOf('a') }); expect(() => ask()).toThrow('old_chunks_heads_differ:11'); head.id.delete('11:0:0');
    tables['live_map_chunk_revision']!.insert({ id: 2n, manifestJson: json(ISLAND) }); expect(() => ask()).toThrow('old_chunks_history_unread');
    tables['live_map_revision']!.insert({ id: 2n }); tables['live_map_chunk_revision']!.id.update({ id: 2n, manifestJson: 'broken' }); expect(() => ask()).toThrow('old_chunks_manifest_unreadable:history 2'); expect(names()).toEqual(all);
  });

  it('stops when the land has more in its map than it shows, and keeps what the history names even if it is of a land', () => {
    const head = tables['world_chunk_head']!, row = head.id.find('7:1:0')!; head.id.delete('7:1:0'); expect(() => ask()).toThrow('old_chunks_heads_differ:7'); head.insert(row);
    tables['live_map_revision']!.insert({ id: 2n }); tables['live_map_chunk_revision']!.insert({ id: 2n, manifestJson: json(map(0, 'b')) });
    expect(clear({ withoutWayBack: [7n] }).removed).toBe(2); expect(names()).toContain('b');
  });

  it('counts chunks that have no row of their check, and leaves them', () => {
    tables['world_chunk_blob']!.insert({ contentHash: hashOf('old'), bytes: [] }); expect(clear({ withoutWayBack: [7n] })).toMatchObject({ unlisted: 1, removed: 3 }); expect(names()).toContain('old');
  });
});
