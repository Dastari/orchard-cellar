import { describe, expect, it } from 'vitest';
import { mapWords, previousMaps as listOf, rowsOfPreviousMaps } from './previous-maps.js';

type Db = Parameters<typeof rowsOfPreviousMaps>[0];
const previousMaps = (db: Db, contentHash: string, limit: number) => listOf(rowsOfPreviousMaps(db, limit), contentHash);
const row = (id: number, revision: number, documentJson = '') => ({ id: BigInt(id), revision, documentJson, actor: `who-${id % 2}`, occurredAt: { microsSinceUnixEpoch: BigInt(id) * 1_000_000n } });
const world = (live: number, rows: readonly ReturnType<typeof row>[], kept: Record<number, [art: string, content: string]>, art: string | null = 'art-2') => ({
  live_map_document: { mapId: { find: () => ({ revision: live }) } }, live_map_revision: { by_map: { filter: () => rows } },
  live_map_chunk_revision: { id: { find: (id: bigint) => { const one = kept[Number(id)]; return one === undefined ? null : { manifestJson: JSON.stringify({ assetRevision: one[0] }), registryContentHash: one[1] }; } } },
  live_map_words: { revision: { find: (revision: number) => revision === 5 ? { words: 'A stream' } : null } },
  world_chunk_shadow: { spaceId: { find: () => art === null ? null : { manifestJson: JSON.stringify({ assetRevision: art }) } } },
  player_public: { identity: { find: (who: string) => who === 'who-1' ? { displayName: 'Ada' } : null } },
}) as unknown as Db;

describe('the maps before this one', () => {
  it('lists the newest first, without the live one, and knows which the world can put back by itself', () => {
    const db = world(6, [row(1, 1), row(2, 2, '{}'), row(3, 3), row(4, 4), row(5, 5), row(6, 6)], { 3: ['art-1', 'now'], 4: ['art-2', 'then'], 5: ['art-2', 'now'], 6: ['art-2', 'now'] });
    expect(previousMaps(db, 'now', 30)).toEqual({ live: 6, more: false, maps: [
      { id: '5', revision: 5, at: 5_000, by: 'Ada', words: 'A stream', state: 'ready' }, { id: '4', revision: 4, at: 4_000, by: '', words: '', state: 'rebuild' }, { id: '3', revision: 3, at: 3_000, by: 'Ada', words: '', state: 'rebuild' },
      { id: '2', revision: 2, at: 2_000, by: '', words: '', state: 'rebuild' }, { id: '1', revision: 1, at: 1_000, by: 'Ada', words: '', state: 'gone' }] });
    expect(previousMaps(db, 'now', 2)).toMatchObject({ more: true, maps: [{ revision: 5 }, { revision: 4 }] });
  });
  it('never says ready while the world serves no island', () => {
    expect(previousMaps(world(2, [row(1, 1)], { 1: ['art-2', 'now'] }, null), 'now', 5).maps.map(({ state }) => state)).toEqual(['rebuild']);
  });
  it('takes one line of plain words', () => {
    expect(mapWords('  A stream \n by the  harbour ')).toBe('A stream by the harbour');
    for (const words of ['', '   ', 'a'.repeat(121), 'a\u0000b', 'a\u202eb']) expect(mapWords(words)).toBeNull();
  });
});
