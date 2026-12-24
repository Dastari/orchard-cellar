import type { DbConnection } from '@orchard/world-bindings';
import { validateRuntimeManifest, verifyRuntimeChunk } from '@orchard/sim/chunk-runtime';
import { TERRAIN_PICTURE_MAX_BYTES } from '@orchard/sim/terrain-pictures';
import { worldChunkHash } from '@orchard/sim/world-chunk';
import type { LiveMapPublicationPort } from './publication.js';
import type { ChunkMapBlobReader } from './map-head.js';
import { materializeLiveMapPublicationInWorker } from './publication-worker-client.js';

/** The game origin's atlas index, same-origin through the Studio proxy (vite.config.ts `studioProxy`). */
export const STUDIO_GAME_ATLAS_INDEX_PATH = '/game/atlas.packs.json';
const TOPSIDE_SPACE = 0n;

/** The game origin's chunk blobs, same-origin through the Studio proxy (`/game/world/` → `/world/`). */
export const STUDIO_GAME_WORLD_PREFIX = '/game/world/';

/**
 * Reads published chunk blobs for Studio (S7b-4): from the game origin first, and from the world
 * database (`readWorldChunkBlob`) when the origin does not have one yet (a fresh Studio publication).
 * The caller verifies the bytes against its manifest.
 */
export function studioChunkBlobReader(connection: DbConnection, fetchImpl: typeof fetch = fetch): ChunkMapBlobReader {
  const read = blobReader(fetchImpl);
  return (head, signal) => read(head, head.byteLength, () => connection.procedures.readWorldChunkBlob({ spaceId: BigInt(head.spaceId), cx: head.cx, cy: head.cy, contentHash: head.contentHash }), signal);
}
/** Reads a picture of the live map by its hash, from the same two places. The caller verifies the bytes. */
export function studioTerrainPictureReader(connection: DbConnection, fetchImpl: typeof fetch = fetch): (hash: string) => Promise<Uint8Array> {
  const read = blobReader(fetchImpl);
  return async contentHash => Uint8Array.from(await read({ spaceId: Number(TOPSIDE_SPACE), contentHash }, TERRAIN_PICTURE_MAX_BYTES, () => connection.procedures.readTerrainPicture({ contentHash })));
}
type WorldAnswer = Awaited<ReturnType<DbConnection['procedures']['readWorldChunkBlob']>>;
function blobReader(fetchImpl: typeof fetch) {
  return async (head: { readonly spaceId: number; readonly contentHash: string }, most: number, fromWorld: () => Promise<WorldAnswer>, signal?: AbortSignal): Promise<Uint8Array> => {
    const response = await fetchImpl(`${STUDIO_GAME_WORLD_PREFIX}${head.spaceId}/${head.contentHash}.bin`, { cache: 'force-cache', credentials: 'omit', signal: signal === undefined ? AbortSignal.timeout(15_000) : AbortSignal.any([signal, AbortSignal.timeout(15_000)]) });
    if (response.ok) {
      const reader = response.body?.getReader();
      if (reader === undefined) throw new Error('chunk_response_empty');
      const chunks: Uint8Array[] = [];
      let length = 0;
      try {
        for (;;) {
          const next = await reader.read();
          if (next.done) break;
          length += next.value.byteLength;
          if (length > most) { await reader.cancel(); throw new Error('chunk_response_too_large'); }
          chunks.push(next.value);
        }
      } finally { reader.releaseLock(); }
      const bytes = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return bytes;
    }
    if (response.status !== 404) throw new Error(`chunk_fetch_${response.status}`);
    return new Promise<Uint8Array>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('chunk_database_read_timeout')), 15_000);
      fromWorld().then(bytes => { clearTimeout(timer); resolve(bytes); }, (error: unknown) => { clearTimeout(timer); reject(error); });
    });
  };
}

/** Every blob of a publication, checked against its manifest. The browser has them already from loading the map, so this costs next to nothing. */
export async function publishedChunkBlobs(manifestJson: string, readBlob: ChunkMapBlobReader, concurrency = 8): Promise<readonly Uint8Array[]> {
  const manifest = validateRuntimeManifest(JSON.parse(manifestJson)), blobs: Uint8Array[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < manifest.chunks.length) {
      const at = next++, head = manifest.chunks[at]!, bytes = await readBlob({ spaceId: manifest.spaceId, ...head });
      verifyRuntimeChunk(bytes, manifest, head.cx, head.cy);
      blobs[at] = bytes;
    }
  }));
  return blobs;
}

/** The live world port for a Studio chunk publication over a connected Studio session. */
export function studioChunkPublicationPort(connection: DbConnection, fetchImpl: typeof fetch = fetch): LiveMapPublicationPort {
  return {
    publishedChunks: () => new Promise((resolve, reject) => {
      const handle = connection.subscriptionBuilder()
        .onApplied(() => {
          const shadow = connection.db.worldChunkShadow.spaceId.find(TOPSIDE_SPACE);
          const contentHashes = new Set([...connection.db.worldChunkHead.iter()]
            .filter(head => head.spaceId === TOPSIDE_SPACE).map(head => head.contentHash));
          let assetRevision: string | null = null;
          if (shadow !== null && shadow !== undefined) {
            try { assetRevision = String((JSON.parse(shadow.manifestJson) as { assetRevision?: unknown }).assetRevision ?? ''); } catch { assetRevision = ''; }
          }
          const manifestJson = shadow?.manifestJson;
          resolve({ revision: shadow === null || shadow === undefined ? 0 : Number(shadow.revision), contentHashes, assetRevision,
            blobs: async () => manifestJson === undefined ? [] : publishedChunkBlobs(manifestJson, studioChunkBlobReader(connection, fetchImpl)) });
          if (handle.isActive()) handle.unsubscribe();
        })
        .onError(() => reject(new Error('chunk_publication_unavailable')))
        .subscribe([
          `SELECT * FROM world_chunk_shadow WHERE space_id = ${TOPSIDE_SPACE}`,
          `SELECT * FROM world_chunk_head WHERE space_id = ${TOPSIDE_SPACE}`,
        ]);
    }),
    atlasIndex: async () => {
      const response = await fetchImpl(STUDIO_GAME_ATLAS_INDEX_PATH, { cache: 'no-store', credentials: 'omit' });
      if (!response.ok) throw new Error('atlas_index_unavailable');
      return response.text();
    },
    assetRevisionOf: source => worldChunkHash(new TextEncoder().encode(source)),
    materialize: materializeLiveMapPublicationInWorker,
    stageBlob: async bytes => { await connection.reducers.stageWorldChunkBlob({ bytes }); },
    commit: async input => { await connection.reducers.publishLiveMapWithChunks(input); },
  };
}
