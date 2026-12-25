import { describe, expect, it, vi } from 'vitest';
vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { terrainPictureHash, terrainPictureRecord, type TerrainPicture } from '@orchard/sim/terrain-pictures';
import { CHUNK_STAGE_QUOTA_BYTES, CHUNK_STAGE_TTL_MICROS } from './content/chunk-shadow-runtime.js';
import { checkedChunk } from './content/checked-chunks.js';
import { publishedTerrainPictures, readPublishedTerrainPicture, stageTerrainPictures, TERRAIN_PICTURE_BATCH } from './terrain-pictures.js';

type Context = Parameters<typeof stageTerrainPictures>[0];
interface Row { contentHash: string; byteLength: number; stagedBy: unknown; stagedAt: { microsSinceUnixEpoch: bigint }; published: boolean }
const png = (seed: number): Uint8Array => { const bytes = new Uint8Array(64); bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 2, 0, 0, 0, 2, 0]); bytes[60] = seed; return bytes; };
function world() {
  const rows = new Map<string, Row>(), blobs = new Map<string, { contentHash: string; bytes: Uint8Array }>(), clock = { now: 0n };
  const table = <T extends { contentHash: string }>(kept: Map<string, T>) => ({
    contentHash: { find: (hash: string) => kept.get(hash) ?? null, delete: (hash: string) => kept.delete(hash), update: (row: T) => { kept.set(row.contentHash, row); return row; } },
    insert: (row: T) => { if (kept.has(row.contentHash)) throw new Error('unique'); kept.set(row.contentHash, row); return row; },
  });
  const db = { terrain_picture: { ...table(rows), by_staged_by: { filter: (who: unknown) => [...rows.values()].filter(({ stagedBy }) => stagedBy === who) } }, terrain_picture_blob: table(blobs) } as unknown as Context['db'];
  const as = (sender: string): Context => ({ db, sender: sender as unknown as Context['sender'], timestamp: { microsSinceUnixEpoch: clock.now } as unknown as Context['timestamp'] });
  return { rows, blobs, clock, db, as };
}
const record = (...pictures: readonly Uint8Array[]) => terrainPictureRecord({ squareX: 0, squareY: 0, painter: 'cliffs', version: 1, key: 'k', density: 32, pieces: [],
  images: pictures.map(bytes => ({ hash: terrainPictureHash(bytes), byteLength: bytes.length, width: 512, height: 512 })) } satisfies TerrainPicture, 0);

const chunk = (records: readonly object[], contentHash = 'c') => checkedChunk({ contentHash, spaceId: 0, cx: 0, cy: 0, assetRevision: 'art', records: records as never }, 1);

describe('pictures of painted terrain', () => {
  it('can be read only once a published map names them, and then for good', () => {
    const { db, as, clock, rows } = world(), a = png(1), b = png(2);
    stageTerrainPictures(as('mapper'), [a, b, a]);
    expect(() => readPublishedTerrainPicture(db, terrainPictureHash(a))).toThrow('terrain_picture_not_published');
    const publication = publishedTerrainPictures(db);
    publication.look(chunk([{ kind: 'objects', ordinal: 0, tileX: 0, tileY: 0, value: null }, record(a)])); publication.look(chunk([record(a)]));
    expect(rows.get(terrainPictureHash(a))?.published).toBe(false); // nothing changes before the publication holds
    publication.commit();
    expect(readPublishedTerrainPicture(db, terrainPictureHash(a))).toEqual(a);
    expect(() => readPublishedTerrainPicture(db, terrainPictureHash(b))).toThrow('terrain_picture_not_published');
    clock.now = CHUNK_STAGE_TTL_MICROS * 2n;
    stageTerrainPictures(as('mapper'), [a, png(3)]); // the one nobody took up goes, the published one stays
    expect(rows.has(terrainPictureHash(b))).toBe(false);
    expect(readPublishedTerrainPicture(db, terrainPictureHash(a))).toEqual(a);
    expect(rows.get(terrainPictureHash(a))).toMatchObject({ published: true });
  });
  it('refuses a publication that names a picture nobody handed in, or a wrong size', () => {
    const { db, as } = world(), a = png(1);
    expect(() => publishedTerrainPictures(db).look(chunk([record(a)]))).toThrow('terrain_picture_missing');
    stageTerrainPictures(as('mapper'), [a]);
    const wrong = { kind: 'terrain.picture', ordinal: 0, tileX: 0, tileY: 0, value: { schema: 2, images: [{ hash: terrainPictureHash(a), byteLength: 9 }] } };
    expect(() => publishedTerrainPictures(db).look(chunk([wrong]))).toThrow('terrain_picture_record');
    expect(() => publishedTerrainPictures(db).look(chunk([{ ...wrong, value: { schema: 2 } }]))).toThrow('terrain_picture_record');
  });
  it('looks again at every chunk but those that are shown now, whose pictures are there for good', () => {
    const { db } = world(), missing = chunk([record(png(1))], 'shown'), broken = chunk([record(png(1)), { ...record(png(1)), value: null }], 'shown');
    expect(() => publishedTerrainPictures(db, new Set(['another'])).look(missing)).toThrow('terrain_picture_missing');
    expect(() => publishedTerrainPictures(db).look(broken)).toThrow('terrain_picture_record');
    expect(() => publishedTerrainPictures(db, new Set(['shown'])).look(missing)).not.toThrow();
  });
  it('keeps what is handed in again, whatever its age', () => {
    const { as, clock, rows, blobs } = world(), a = png(1);
    stageTerrainPictures(as('mapper'), [a]);
    clock.now = CHUNK_STAGE_TTL_MICROS * 3n;
    stageTerrainPictures(as('other'), [a]);
    expect(rows.get(terrainPictureHash(a))).toMatchObject({ stagedBy: 'other', stagedAt: { microsSinceUnixEpoch: clock.now } });
    stageTerrainPictures(as('mapper'), [png(2)]);
    expect(blobs.size).toBe(2);
  });
  it('bounds a call and what one person may leave waiting', () => {
    const { as, rows } = world();
    expect(() => stageTerrainPictures(as('mapper'), [])).toThrow('terrain_picture_batch');
    expect(() => stageTerrainPictures(as('mapper'), Array.from({ length: TERRAIN_PICTURE_BATCH + 1 }, (_, at) => png(at)))).toThrow('terrain_picture_batch');
    expect(() => stageTerrainPictures(as('mapper'), [new Uint8Array(80)])).toThrow('terrain_picture_not_png');
    rows.set('full', { contentHash: 'full', byteLength: CHUNK_STAGE_QUOTA_BYTES - 10, stagedBy: 'mapper', stagedAt: { microsSinceUnixEpoch: 0n }, published: false });
    expect(() => stageTerrainPictures(as('mapper'), [png(1)])).toThrow('terrain_picture_quota');
    rows.set('full', { ...rows.get('full')!, published: true });
    stageTerrainPictures(as('mapper'), [png(1)]);
    expect(rows.size).toBe(2);
  });
});
