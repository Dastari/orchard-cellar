import { TERRAIN_PICTURE_RECORD, terrainPictureImages } from '@orchard/sim/terrain-pictures';
import type { WorldChunk } from '@orchard/sim/world-chunk';
import { validateShadowBlob } from './chunk-shadow-runtime.js';

/**
 * What a publication has to know of a chunk, found out once when the chunk is handed in (BUG-228). The clock of the world stands still while a
 * publication is written, so that must not read and decode every chunk of a large map again.
 *
 * The row belongs to exactly those bytes: its key is their SHA-256, worked out from the bytes themselves (`decodeWorldChunk`), and it comes and goes
 * together with them (`keepChunk`, `dropChunk`; nothing else writes either table). Holds for every space: which one the chunk is made for is part of the row.
 */
export interface CheckedChunk {
  readonly contentHash: string; readonly byteLength: number; readonly spaceId: bigint; readonly cx: number; readonly cy: number; readonly assetRevision: string;
  /** Every picture of terrain it names, as JSON; `null` when one of those records is broken. */
  readonly picturesJson: string;
}
interface ById<Row> { find(contentHash: string): Row | null; delete(contentHash: string): boolean }
export interface ChunkTables {
  readonly world_chunk_blob: { readonly contentHash: ById<{ readonly bytes: Uint8Array | readonly number[] }>; insert(row: { contentHash: string; bytes: number[] }): unknown };
  readonly world_chunk_checked: { readonly contentHash: ById<CheckedChunk>; insert(row: CheckedChunk): unknown };
}
type ReadOnly<Table> = Table extends { readonly contentHash: ById<infer Row> } ? { readonly contentHash: Pick<ById<Row>, 'find'> } : never;
export type ChunkRows = { readonly [Name in keyof ChunkTables]: ReadOnly<ChunkTables[Name]> };

export function checkedChunk(chunk: Pick<WorldChunk, 'contentHash' | 'spaceId' | 'cx' | 'cy' | 'assetRevision' | 'records'>, byteLength: number): CheckedChunk {
  const pictures = new Map<string, { readonly hash: string; readonly byteLength: number }>();
  let broken = false;
  for (const record of chunk.records) {
    if (record.kind !== TERRAIN_PICTURE_RECORD) continue;
    const images = terrainPictureImages(record);
    if (images === null) { broken = true; break; }
    // The same picture with two lengths stays twice: one of them is wrong.
    for (const { hash, byteLength: length } of images) pictures.set(`${hash}:${length}`, { hash, byteLength: length });
  }
  return { contentHash: chunk.contentHash, byteLength, spaceId: BigInt(chunk.spaceId), cx: chunk.cx, cy: chunk.cy, assetRevision: chunk.assetRevision,
    picturesJson: broken ? 'null' : JSON.stringify([...pictures.values()]) };
}

/** A chunk that was handed in before there was a row for its check is read and checked here: slower, and the same answer. `keep` may write it down. */
export function checkedChunks(db: ChunkRows, keep?: (checked: CheckedChunk) => void): (contentHash: string) => CheckedChunk | undefined {
  return contentHash => {
    const row = db.world_chunk_checked.contentHash.find(contentHash);
    if (row !== null) return row;
    const blob = db.world_chunk_blob.contentHash.find(contentHash);
    if (blob === null) return undefined;
    const bytes = blob.bytes instanceof Uint8Array ? blob.bytes : Uint8Array.from(blob.bytes), chunk = validateShadowBlob(bytes);
    if (chunk.contentHash !== contentHash) throw new Error('chunk_hash_mismatch');
    const checked = checkedChunk(chunk, bytes.byteLength);
    keep?.(checked);
    return checked;
  };
}

/** Is it here? Without reading its bytes when it was checked. */
export const hasChunk = (db: ChunkRows, contentHash: string): boolean =>
  db.world_chunk_checked.contentHash.find(contentHash) !== null || db.world_chunk_blob.contentHash.find(contentHash) !== null;
export function keepChunk(db: ChunkTables, checked: CheckedChunk, bytes: number[]): void {
  db.world_chunk_blob.insert({ contentHash: checked.contentHash, bytes });
  db.world_chunk_checked.insert(checked);
}
/** For a chunk that is here already, from before there was a row for the check. */
export function keepCheck(db: ChunkTables, checked: CheckedChunk): void {
  if (db.world_chunk_checked.contentHash.find(checked.contentHash) === null && db.world_chunk_blob.contentHash.find(checked.contentHash) !== null) db.world_chunk_checked.insert(checked);
}
export function dropChunk(db: ChunkTables, contentHash: string): void {
  db.world_chunk_blob.contentHash.delete(contentHash);
  db.world_chunk_checked.contentHash.delete(contentHash);
}
