/** Pictures of painted terrain (wiki: Roadmap/Cliffs), stored beside the map chunks that name them. */
import { SenderError } from 'spacetimedb/server';
import { terrainPictureHash } from '@orchard/sim/terrain-pictures';
import type { CheckedChunk } from './content/checked-chunks.js';
import { planChunkStage } from './content/chunk-shadow-runtime.js';
import type { WorldReducerContext } from './index.js';

type PictureTables = Pick<WorldReducerContext['db'], 'terrain_picture' | 'terrain_picture_blob'>;
/** Pictures in one call, so that a whole island does not need hundreds of transactions. */
export const TERRAIN_PICTURE_BATCH = 64;

/** Keeps pictures for a publication to come. What no publication takes up within the hour goes when the same person hands in pictures again. */
export function stageTerrainPictures(ctx: { readonly db: PictureTables; readonly sender: WorldReducerContext['sender']; readonly timestamp: WorldReducerContext['timestamp'] }, pictures: readonly (Uint8Array | readonly number[])[]): void {
  if (pictures.length === 0 || pictures.length > TERRAIN_PICTURE_BATCH) throw new SenderError('terrain_picture_batch');
  const { terrain_picture: rows, terrain_picture_blob: blobs } = ctx.db, fresh = new Map<string, Uint8Array>();
  for (const picture of pictures) {
    const bytes = Uint8Array.from(picture);
    try { fresh.set(terrainPictureHash(bytes), bytes); } catch (error) { throw new SenderError(error instanceof Error ? error.message : 'terrain_picture_invalid'); }
  }
  const waiting = [...rows.by_staged_by.filter(ctx.sender)].filter(({ published }) => !published);
  const known = new Map([...fresh.keys()].map(hash => [hash, rows.contentHash.find(hash)]));
  let incoming = 0;
  for (const [hash, bytes] of fresh) if (known.get(hash) === null) incoming += bytes.byteLength;
  // Handed in again: not for the bin, whatever its age.
  const plan = planChunkStage(waiting.filter(({ contentHash }) => !fresh.has(contentHash)).map(({ contentHash, stagedAt, byteLength }) => ({ contentHash, stagedAtMicros: stagedAt.microsSinceUnixEpoch, byteLength })),
    new Set(), ctx.timestamp.microsSinceUnixEpoch, incoming + waiting.reduce((sum, { contentHash, byteLength }) => sum + (fresh.has(contentHash) ? byteLength : 0), 0));
  if (!plan.allowed) throw new SenderError('terrain_picture_quota');
  for (const { contentHash } of plan.expired) { rows.contentHash.delete(contentHash); blobs.contentHash.delete(contentHash); }
  for (const [contentHash, bytes] of fresh) {
    const row = known.get(contentHash) ?? null;
    if (row === null) {
      blobs.insert({ contentHash, bytes: bytes as unknown as number[] });
      rows.insert({ contentHash, byteLength: bytes.byteLength, stagedBy: ctx.sender, stagedAt: ctx.timestamp, published: false });
    } else if (!row.published) rows.contentHash.update({ ...row, stagedBy: ctx.sender, stagedAt: ctx.timestamp });
  }
}

/** Looks at every chunk of a publication: each picture it names must be here. `commit` then makes them readable, for good, so a chunk that is
 * `shown` now (a head of the space names it) has all of its own. */
export function publishedTerrainPictures(db: PictureTables, shown: ReadonlySet<string> = new Set()): { readonly look: (chunk: Pick<CheckedChunk, 'contentHash' | 'picturesJson'>) => void; readonly commit: () => void } {
  const seen = new Map<string, number>(), waiting: string[] = [];
  return {
    look: chunk => {
      if (shown.has(chunk.contentHash)) return;
      const images = JSON.parse(chunk.picturesJson) as readonly { readonly hash: string; readonly byteLength: number }[] | null;
      if (images === null) throw new SenderError('terrain_picture_record');
      for (const { hash, byteLength } of images) {
        let length = seen.get(hash);
        if (length === undefined) {
          const row = db.terrain_picture.contentHash.find(hash);
          if (row === null) throw new SenderError('terrain_picture_missing');
          seen.set(hash, length = row.byteLength);
          if (!row.published) waiting.push(hash);
        }
        if (length !== byteLength) throw new SenderError('terrain_picture_record');
      }
    },
    commit: () => {
      for (const hash of waiting) { const row = db.terrain_picture.contentHash.find(hash); if (row !== null) db.terrain_picture.contentHash.update({ ...row, published: true }); }
    },
  };
}

/** A picture some published map shows. One that only waits for a publication stays unseen. */
export function readPublishedTerrainPicture(db: PictureTables, contentHash: string): ReturnType<typeof bytesOf> {
  if (db.terrain_picture.contentHash.find(contentHash)?.published !== true) throw new SenderError('terrain_picture_not_published');
  return bytesOf(db, contentHash);
}
function bytesOf(db: PictureTables, contentHash: string) {
  const blob = db.terrain_picture_blob.contentHash.find(contentHash);
  if (blob === null) throw new SenderError('terrain_picture_missing');
  return blob.bytes;
}
