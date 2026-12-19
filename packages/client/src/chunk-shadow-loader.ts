import { BoundedChunkTerrainStore } from '@orchard/engine/bounded-chunk-terrain-store';
import { chunkBlobPath, chunkKey, verifyRuntimeChunk } from '@orchard/sim/chunk-runtime';
import type { WorldChunkManifest } from '@orchard/sim/world-chunk';
import type { ChunkBlobCache } from './chunk-shadow-cache.js';

export class ChunkShadowLoader {
  readonly store: BoundedChunkTerrainStore;
  #generation = 0;
  #disposed = false;
  readonly #inflight = new Map<string, Promise<void>>();
  readonly #failed = new Set<string>();
  /** `cx:cy` of chunks whose last load failed (a fetch or verification error) and have not
   * been installed since: they read as solid void (S4f spawn readiness does not wait for them). */
  get failedKeys(): ReadonlySet<string> { return this.#failed; }
  /** Called after each install (chunk mode `on`: the first serve waits only for the spawn ring, S4f). */
  onInstall: (() => void) | undefined;
  constructor(manifest: WorldChunkManifest, readonly fetchBlob: (path: string, maxBytes: number) => Promise<Uint8Array>, readonly cache?: ChunkBlobCache) {
    this.store = new BoundedChunkTerrainStore(manifest);
  }
  dispose(): void { this.#disposed = true; this.#generation++; }
  /** `nearestFirst` (chunk mode `on`, S4f) fetches the view's centre chunks, then outwards;
   * otherwise the manifest order, as before. */
  async updateView(minX: number, minY: number, maxX: number, maxY: number, nearestFirst = false): Promise<void> {
    if (this.#disposed) return;
    this.store.pinView(minX,minY,maxX,maxY); const generation = ++this.#generation;
    if (this.store.pinnedReady) return;
    const keys = new Set(this.store.pinnedKeys);
    const queue = this.store.manifest.chunks.filter(head => keys.has(chunkKey(head.cx,head.cy)));
    if (nearestFirst) {
      const centreX = (minX + maxX) / 2 / 64 - 0.5, centreY = (minY + maxY) / 2 / 64 - 0.5;
      const distance = (head: { cx: number; cy: number }) => Math.max(Math.abs(head.cx - centreX), Math.abs(head.cy - centreY));
      queue.sort((a, b) => distance(a) - distance(b));
    }
    let cursor = 0;
    // One update at a time is enforced by the controller. A superseded view stops scheduling.
    const worker = async () => {
      while (cursor < queue.length && !this.#disposed && generation === this.#generation) {
        while (this.#inflight.size >= 2) await Promise.race(this.#inflight.values());
        if (this.#disposed || generation !== this.#generation) return;
        const head = queue[cursor++]!;
        if (this.store.chunkAt(head.cx,head.cy)) continue;
        let pending = this.#inflight.get(head.contentHash);
        if (!pending) {
          pending = this.load(head.cx,head.cy,head.contentHash,head.byteLength);
          this.#inflight.set(head.contentHash,pending);
          void pending.finally(() => this.#inflight.delete(head.contentHash)).catch(() => undefined);
        }
        await pending;
      }
    };
    await Promise.all([worker(),worker()]);
  }
  private async load(cx: number,cy: number,hash: string,size: number): Promise<void> {
    try { await this.loadVerified(cx,cy,hash,size); }
    catch (error) { this.#failed.add(chunkKey(cx,cy)); throw error; }
  }
  private async loadVerified(cx: number,cy: number,hash: string,size: number): Promise<void> {
    const key = chunkKey(cx,cy);
    // install verifies the hash, coordinates, schema and revision before mutating the store.
    // Superseded loads still need verification before they can enter persistent storage.
    const accept = (bytes: Uint8Array) => {
      if (this.#disposed || !this.store.pinnedKeys.includes(key)) {
        verifyRuntimeChunk(bytes,this.store.manifest,cx,cy);
        return false;
      }
      this.store.install(bytes,cx,cy);
      return true;
    };
    let installed: boolean | undefined;
    try {
      const cached = await this.cache?.get(hash);
      if (cached) installed = accept(cached);
    } catch { try { await this.cache?.delete(hash); } catch { /* optional cache */ } }
    let fetched: Uint8Array | undefined;
    if (installed === undefined) {
      fetched = await this.fetchBlob(chunkBlobPath(this.store.manifest.spaceId,hash),size);
      installed = accept(fetched);
    }
    this.#failed.delete(key);
    if (installed) this.onInstall?.();
    // Notify spawn readiness before persistence, but retain the two-worker write bound.
    if (fetched) {
      try { await this.cache?.put(hash,fetched,this.store.manifest.spaceId); } catch { /* memory copy remains usable */ }
    }
  }
}
/** Stream rather than arrayBuffer: a bad static endpoint cannot allocate an unbounded response. */
export async function fetchChunkBlob(path: string,maxBytes: number): Promise<Uint8Array> {
  const abort = new AbortController(), timeout = setTimeout(() => abort.abort(), 15_000);
  try {
    const response = await fetch(path, { cache: 'force-cache', credentials: 'omit', signal: abort.signal });
    if (!response.ok || !response.body) throw new Error(`chunk_fetch_${response.status}`);
    const reader = response.body.getReader(), parts: Uint8Array[] = []; let length = 0;
    try {
      for (;;) {
        const next = await reader.read(); if (next.done) break;
        length += next.value.byteLength;
        if (length > maxBytes) throw new Error('chunk_response_too_large');
        parts.push(next.value);
      }
    } finally { await reader.cancel(); }
    const bytes = new Uint8Array(length); let offset = 0;
    for (const part of parts) { bytes.set(part,offset); offset += part.length; }
    return bytes;
  } finally { clearTimeout(timeout); }
}

/** A published blob read from the world database (`readWorldChunkBlob`), for a head of the manifest. */
export type ChunkBlobFallback = (head: { readonly spaceId: number; readonly cx: number; readonly cy: number; readonly contentHash: string }) => Promise<Uint8Array>;

/**
 * Static world S7b: `fetchBlob` for one manifest that reads a blob from the world database when the
 * origin does not serve it (404 only: a Studio publication commits its blobs to the database, and the
 * host installs them into `/world/` later). Every other failure is the origin's, unchanged. The caller
 * verifies the bytes against the manifest exactly as it verifies a served blob.
 */
export function withDatabaseBlobFallback(fetchBlob: (path: string, maxBytes: number) => Promise<Uint8Array>, manifest: WorldChunkManifest,
  fallback: ChunkBlobFallback, timeoutMs = 15_000): (path: string, maxBytes: number) => Promise<Uint8Array> {
  return async (path, maxBytes) => {
    try {
      return await fetchBlob(path, maxBytes);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'chunk_fetch_404') throw error;
      const head = manifest.chunks.find(entry => chunkBlobPath(manifest.spaceId, entry.contentHash) === path);
      if (head === undefined) throw error;
      let bytes: Uint8Array;
      try {
        // Bounded like an origin fetch: a call on a lost connection must not hold a loader slot.
        let timer: ReturnType<typeof setTimeout> | undefined;
        bytes = await Promise.race([
          fallback({ spaceId: manifest.spaceId, cx: head.cx, cy: head.cy, contentHash: head.contentHash }),
          new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('chunk_blob_read_timeout')), timeoutMs); }),
        ]).finally(() => clearTimeout(timer));
      } catch (databaseError) {
        // Still the origin's miss for the caller's status and retry; the database refusal is the cause.
        throw new Error(error.message, { cause: databaseError });
      }
      if (bytes.byteLength > maxBytes) throw new Error('chunk_response_too_large', { cause: error });
      return bytes;
    }
  };
}
