// Browser entry point for benchmark-streaming-browser.ts.
import { chunkBlobPath, verifyRuntimeChunk } from '@orchard/sim/chunk-runtime';
import { decodeWorldChunk, encodeWorldChunk, type WorldChunkManifest } from '@orchard/sim/world-chunk';
import { CHUNK_CACHE_DATABASE, CHUNK_CACHE_MAX_BYTES, CHUNK_CACHE_MAX_ENTRIES, IndexedDbChunkCache } from '../packages/client/src/chunk-shadow-cache.js';
import { ChunkShadowLoader, fetchChunkBlob } from '../packages/client/src/chunk-shadow-loader.js';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function inventory() {
  const db = await read(indexedDB.open(CHUNK_CACHE_DATABASE));
  try {
    const tx = db.transaction(['meta', 'blobs']);
    const [rows, keys] = await Promise.all([
      read(tx.objectStore('meta').getAll(undefined, CHUNK_CACHE_MAX_ENTRIES + 1)),
      read(tx.objectStore('blobs').getAllKeys(undefined, CHUNK_CACHE_MAX_ENTRIES + 1)),
    ]);
    const bytes = rows.reduce((sum, row) => sum + row.byteLength, 0);
    check(rows.length === keys.length && rows.every((row, i) => row.hash === keys[i]), 'orphaned cache record');
    check(bytes <= CHUNK_CACHE_MAX_BYTES && rows.length <= CHUNK_CACHE_MAX_ENTRIES, 'persistent budget exceeded');
    return { entries: rows.length, bytes };
  } finally { db.close(); }
}

export async function run(manifest: WorldChunkManifest, reload: boolean) {
  const report: { phase: string; ms?: number[]; fetches?: number; verifiedHits?: number; entries: number; bytes: number }[] = [];
  let cache = new IndexedDbChunkCache(indexedDB);
  let requests: string[] = [];
  function connect() {
    return new ChunkShadowLoader(manifest, async (path, maxBytes) => {
      requests.push(path);
      return fetchChunkBlob(path, maxBytes);
    }, cache);
  }
  let loader = connect();
  async function move(phase: string, centers: number[], misses: number) {
    const ms = [];
    let installs = 0;
    requests = [];
    for (const x of centers) {
      const { store } = loader;
      const before = store.installs;
      const start = performance.now();
      await loader.updateView((x - 1) * 64, 320, (x + 2) * 64 - 1, 511, true);
      ms.push(+(performance.now() - start).toFixed(2));
      installs += store.installs - before;
      const window = manifest.chunks.filter(h => Math.abs(h.cx - x) <= 2 && Math.abs(h.cy - 6) <= 2);
      check(window.length === 25 && window.every(h => store.peekChunk(h.cx, h.cy)?.contentHash === h.contentHash), phase + ' wrong terrain');
      check(store.pinnedReady && store.residentCount === 25 && store.residentBytes <= store.maxBytes, phase + ' resident budget');
    }
    check(installs === (centers.length === 1 ? 25 : centers.length * 5), phase + ' unexpected install count');
    check(requests.length === misses && !cache.failures && !loader.failedKeys.size, phase + ' unexpected misses or failures');
    report.push({ phase, ms, fetches: requests.length, verifiedHits: installs - requests.length, ...await inventory() });
  }
  function reconnect() {
    check(!cache.failures, 'cache failure before disconnect');
    loader.dispose();
    cache.close();
    cache = new IndexedDbChunkCache(indexedDB);
    loader = connect();
  }
  try {
    if (!reload) {
      await move('cold', [2], 25);
      await move('outbound', [3,4,5,6,7,8,9,10], 40);
      await move('return', [9,8,7,6,5,4,3,2], 0);
      reconnect();
      await move('reconnect', [2], 0);
      return report;
    }
    await move('reload', [2], 0);
    const head = manifest.chunks.find(h => h.cx === 2 && h.cy === 6)!;
    const bytes = await cache.get(head.contentHash);
    check(bytes, 'missing warm entry');
    const chunk = verifyRuntimeChunk(bytes, manifest, head.cx, head.cy);
    // Same length: the loader must reject a bad digest even when metadata looks fine.
    const corrupted = bytes.slice();
    corrupted[corrupted.length - 1] = corrupted[corrupted.length - 1]! ^ 1;
    await cache.put(head.contentHash, corrupted, manifest.spaceId);
    check((await cache.get(head.contentHash))?.at(-1) === corrupted.at(-1), 'corruption fixture missing');
    reconnect();
    await move('repair', [2], 1);
    check(requests[0] === chunkBlobPath(manifest.spaceId, head.contentHash), 'wrong repair fetch');
    reconnect();
    await move('repaired-reconnect', [2], 0);

    // One archived island fits in the default cache. Simulate successive publications
    // of one real chunk with different asset revisions, preserving valid content addresses.
    let size = 0;
    const variants: string[] = [];
    for (let i = 0; i <= CHUNK_CACHE_MAX_ENTRIES; i++) {
      const variant = encodeWorldChunk({ ...chunk, assetRevision: i.toString(16).padStart(64, '0') });
      const { contentHash } = decodeWorldChunk(variant);
      variants.push(contentHash);
      size = variant.byteLength;
      await cache.put(contentHash, variant, manifest.spaceId);
    }
    const full = await inventory();
    check(!cache.failures && full.entries === Math.min(CHUNK_CACHE_MAX_ENTRIES, Math.floor(CHUNK_CACHE_MAX_BYTES / size)), 'incorrect LRU capacity');
    const oldest = variants.length - full.entries;
    check(!await cache.get(head.contentHash) && !await cache.get(variants[oldest - 1]!)
      && await cache.get(variants[oldest]!) && await cache.get(variants.at(-1)!), 'incorrect LRU eviction order');
    report.push({ phase: 'full', ...full });
    reconnect();
    await move('after-eviction', [2], 25);
    await move('full-outbound', [3,4,5,6,7,8,9,10], 40);
    await move('full-return', [9,8,7,6,5,4,3,2], 0);
    const keep = new Set(manifest.chunks.map(h => h.contentHash));
    // A manifest swap starts a write transaction without awaiting it. Time
    // the next pinned read too, since it queues behind both object stores.
    const swap = async () => {
      const start = performance.now();
      const [, retained] = await Promise.all([cache.prune(manifest.spaceId, keep), cache.get(head.contentHash)]);
      const elapsed = +(performance.now() - start).toFixed(2);
      check(retained && retained.byteLength === head.byteLength, 'swap lost the pinned entry');
      return elapsed;
    };
    const first = await swap();
    report.push({ phase: 'prune-and-read', ms: [first], ...await inventory() });
    const repeated = [];
    for (let i = 0; i < 12; i++) repeated.push(await swap());
    report.push({ phase: 'retained-swap-and-read', ms: repeated, ...await inventory() });
    check(!cache.failures && (await inventory()).entries === 65, 'stale entries after prune');
    reconnect();
    await move('pruned-reconnect', [2], 0);
    return report;
  } finally { loader.dispose(); cache.close(); }
}
