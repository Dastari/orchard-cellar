/// <reference lib="webworker" />
/**
 * Materialises a Studio chunk publication off the main thread (tens of seconds and about a gigabyte
 * for the whole island). One request per worker; the blobs are transferred back.
 */
import { liveIslandTerrain } from '@orchard/engine/live-map-runtime';
import { worldChunkHash } from '@orchard/sim/world-chunk';
import { setRepaintBase } from './repaint.js';
import { LIVE_ISLAND_PUBLICATION_MAP_ID, type LiveMapPublicationInput } from './publication.js';
import { materializeLiveMapPublication, publicationRegistry } from './publication-materialize.js';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (event: MessageEvent<LiveMapPublicationInput>) => {
  try {
    if (event.data.repaint) {
      const { head, contentRows } = event.data;
      const base = liveIslandTerrain({
        ...head, mapId: LIVE_ISLAND_PUBLICATION_MAP_ID,
        contentHash: worldChunkHash(new TextEncoder().encode(head.documentJson)),
      }, publicationRegistry(contentRows));
      if (!base) throw new Error('terrain_picture_base_missing');
      setRepaintBase(base);
    }
    const publication = materializeLiveMapPublication(event.data, phase => self.postMessage({ kind: 'phase', phase }));
    const buffers = [...publication.blobs.map(blob => blob.bytes), ...(publication.images ?? [])];
    self.postMessage({ kind: 'done', publication }, buffers.map(bytes => bytes.buffer as ArrayBuffer));
  } catch (error) {
    self.postMessage({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
  } finally {
    setRepaintBase(undefined);
  }
};
