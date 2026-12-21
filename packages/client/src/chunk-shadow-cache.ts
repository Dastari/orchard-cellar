/**
 * Optional persistent chunk blob cache. Failure never prevents a verified network
 * fetch: every method resolves (a failed read is a miss, a failed write is dropped),
 * and without IndexedDB the runtime simply keeps its verified chunks in memory.
 */
export interface ChunkBlobWriteEntry {
  readonly hash: string;
  readonly bytes: Uint8Array;
  readonly spaceId?: number;
}

export interface ChunkBlobCache {
  get(hash: string): Promise<Uint8Array | undefined>;
  getMany?(hashes: readonly string[]): Promise<ReadonlyMap<string, Uint8Array>>;
  put(hash: string, bytes: Uint8Array, spaceId?: number): Promise<void>;
  putMany?(entries: readonly ChunkBlobWriteEntry[]): Promise<void>;
  delete(hash: string): Promise<void>;
  /** Removes every entry of `spaceId` whose hash is not in `keep` (current plus previous manifest). */
  prune?(spaceId: number, keep: ReadonlySet<string>): Promise<void>;
}

export const CHUNK_CACHE_DATABASE = 'orchard-world-chunks-v2';
/** v1 kept blobs and LRU times in one store, so eviction had to getAll() every blob. */
const LEGACY_CHUNK_CACHE_DATABASE = 'orchard-world-chunks-v1';
export const CHUNK_CACHE_MAX_BYTES = 64 * 1024 * 1024;
export const CHUNK_CACHE_MAX_ENTRIES = 256;

/** Small metadata row: eviction and pruning inspect these without loading blobs. */
interface ChunkBlobMeta { hash: string; spaceId: number; byteLength: number; touched: number }
interface ChunkBlobRow { hash: string; bytes: ArrayBuffer }

function completion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error('chunk_cache_aborted'));
  });
}

export class IndexedDbChunkCache implements ChunkBlobCache {
  readonly #database: Promise<IDBDatabase | undefined>;
  #closed = false;
  #lastTouch = 0;
  /** LRU refreshes from reads, applied in the next write transaction so reads stay readonly. */
  readonly #touches = new Map<string, number>();
  /** Coalesces concurrent puts into a single readwrite transaction while a commit is active. */
  #pendingWrites: { hash: string; owned: ArrayBuffer; spaceId: number }[] = [];
  #pendingWaiters: (() => void)[] = [];
  #flushing = false;
  /** Operations that fell back to a miss or a dropped write. */
  failures = 0;
  constructor(factory: IDBFactory, readonly maxBytes = CHUNK_CACHE_MAX_BYTES, readonly maxEntries = CHUNK_CACHE_MAX_ENTRIES) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || !Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new Error('invalid_persistent_chunk_budget');
    this.#database = new Promise(resolve => {
      let settled = false;
      const settle = (database: IDBDatabase | undefined) => {
        if (settled) { database?.close(); return; }
        settled = true;
        if (database && this.#closed) { database.close(); resolve(undefined); return; }
        if (!database) this.failures++;
        resolve(database);
      };
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(CHUNK_CACHE_DATABASE, 1);
      } catch { settle(undefined); return; }
      request.onupgradeneeded = () => {
        const database = request.result;
        database.createObjectStore('blobs', { keyPath: 'hash' });
        database.createObjectStore('meta', { keyPath: 'hash' }).createIndex('touched', 'touched');
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        settle(request.result);
      };
      request.onerror = () => settle(undefined);
      // Another tab holds an older schema open: run memory-only rather than wait.
      request.onblocked = () => settle(undefined);
    });
    try {
      const legacy = factory.deleteDatabase(LEGACY_CHUNK_CACHE_DATABASE);
      legacy.onerror = legacy.onblocked = () => undefined;
    } catch { /* best effort */ }
  }
  close(): void {
    this.#closed = true;
    void this.#database.then(database => database?.close());
  }
  #touch(): number {
    this.#lastTouch = Math.max(Date.now(), this.#lastTouch + 1);
    return this.#lastTouch;
  }
  async #open(): Promise<IDBDatabase | undefined> {
    const database = await this.#database;
    return this.#closed ? undefined : database;
  }
  async get(hash: string): Promise<Uint8Array | undefined> {
    const database = await this.#open();
    if (!database) return undefined;
    let inconsistent = false;
    try {
      const transaction = database.transaction(['blobs', 'meta'], 'readonly');
      const blobs = transaction.objectStore('blobs'), meta = transaction.objectStore('meta');
      let result: Uint8Array | undefined;
      const blobRequest = blobs.get(hash), metaRequest = meta.get(hash);
      metaRequest.onsuccess = () => {
        const row = blobRequest.result as ChunkBlobRow | undefined, info = metaRequest.result as ChunkBlobMeta | undefined;
        if (!row && !info) return;
        if (!row || !info || row.bytes.byteLength !== info.byteLength) { inconsistent = true; return; }
        result = new Uint8Array(row.bytes);
        this.#touches.set(hash, this.#touch());
      };
      await completion(transaction);
      if (inconsistent) await this.delete(hash);
      return result;
    } catch { this.failures++; return undefined; }
  }
  async getMany(hashes: readonly string[]): Promise<ReadonlyMap<string, Uint8Array>> {
    const result = new Map<string, Uint8Array>();
    if (hashes.length === 0) return result;
    const database = await this.#open();
    if (!database) return result;
    const unique = new Set(hashes);
    const inconsistent: string[] = [];
    try {
      const transaction = database.transaction(['blobs', 'meta'], 'readonly');
      const blobs = transaction.objectStore('blobs'), meta = transaction.objectStore('meta');
      for (const hash of unique) {
        const blobRequest = blobs.get(hash), metaRequest = meta.get(hash);
        metaRequest.onsuccess = () => {
          const row = blobRequest.result as ChunkBlobRow | undefined, info = metaRequest.result as ChunkBlobMeta | undefined;
          if (!row && !info) return;
          if (!row || !info || row.bytes.byteLength !== info.byteLength) { inconsistent.push(hash); return; }
          result.set(hash, new Uint8Array(row.bytes));
          this.#touches.set(hash, this.#touch());
        };
      }
      await completion(transaction);
      for (const hash of inconsistent) await this.delete(hash);
      return result;
    } catch { this.failures++; return result; }
  }
  async put(hash: string, bytes: Uint8Array, spaceId = 0): Promise<void> {
    if (bytes.byteLength > this.maxBytes) return;
    const owned = bytes.slice().buffer;
    await this.#enqueueWrites([{ hash, owned, spaceId }]);
  }
  async putMany(entries: readonly ChunkBlobWriteEntry[]): Promise<void> {
    const valid: { hash: string; owned: ArrayBuffer; spaceId: number }[] = [];
    for (const entry of entries) {
      if (entry.bytes.byteLength > this.maxBytes) continue;
      valid.push({ hash: entry.hash, owned: entry.bytes.slice().buffer, spaceId: entry.spaceId ?? 0 });
    }
    if (valid.length === 0) return;
    await this.#enqueueWrites(valid);
  }
  #enqueueWrites(entries: readonly { hash: string; owned: ArrayBuffer; spaceId: number }[]): Promise<void> {
    return new Promise(resolve => {
      for (const entry of entries) this.#pendingWrites.push(entry);
      this.#pendingWaiters.push(resolve);
      if (!this.#flushing) {
        this.#flushing = true;
        void this.#drainWrites();
      }
    });
  }
  async #drainWrites(): Promise<void> {
    try {
      while (this.#pendingWrites.length > 0) {
        const batch = this.#pendingWrites;
        const waiters = this.#pendingWaiters;
        this.#pendingWrites = [];
        this.#pendingWaiters = [];
        try {
          await this.#commitWriteBatch(batch);
        } finally {
          for (const done of waiters) done();
        }
      }
    } finally {
      this.#flushing = false;
      if (this.#pendingWrites.length > 0) {
        this.#flushing = true;
        void this.#drainWrites();
      }
    }
  }
  async #commitWriteBatch(batch: readonly { hash: string; owned: ArrayBuffer; spaceId: number }[]): Promise<void> {
    const database = await this.#open();
    if (!database) return;
    // Preserve last-write-wins order when the same hash appears multiple times in a batch.
    const incomingMap = new Map<string, { hash: string; owned: ArrayBuffer; spaceId: number }>();
    for (const entry of batch) {
      incomingMap.delete(entry.hash);
      incomingMap.set(entry.hash, entry);
    }
    const incoming = [...incomingMap.values()];
    try {
      const transaction = database.transaction(['blobs', 'meta'], 'readwrite');
      const blobs = transaction.objectStore('blobs'), meta = transaction.objectStore('meta');
      const write = (older: ChunkBlobMeta[]) => {
        const existingHashes = new Set<string>();
        const ordered: { hash: string; byteLength: number; existing: boolean; entry?: { hash: string; owned: ArrayBuffer; spaceId: number } }[] = [];
        let count = 0, size = 0;
        for (const row of older) {
          existingHashes.add(row.hash);
          if (incomingMap.has(row.hash)) continue;
          ordered.push({ hash: row.hash, byteLength: row.byteLength, existing: true });
          count++; size += row.byteLength;
        }
        for (const entry of incoming) {
          ordered.push({ hash: entry.hash, byteLength: entry.owned.byteLength, existing: false, entry });
          count++; size += entry.owned.byteLength;
        }
        let cursor = 0;
        while (cursor < ordered.length && (size > this.maxBytes || count > this.maxEntries)) {
          const victim = ordered[cursor++]!;
          size -= victim.byteLength; count--;
          if (victim.existing || existingHashes.has(victim.hash)) {
            blobs.delete(victim.hash); meta.delete(victim.hash);
          }
        }
        for (let i = cursor; i < ordered.length; i++) {
          const item = ordered[i]!;
          if (!item.entry) continue;
          blobs.put({ hash: item.entry.hash, bytes: item.entry.owned } satisfies ChunkBlobRow);
          meta.put({ hash: item.entry.hash, spaceId: item.entry.spaceId, byteLength: item.entry.owned.byteLength, touched: this.#touch() } satisfies ChunkBlobMeta);
        }
      };
      const evict = () => {
        // One event instead of one per resident chunk. Read only the small metadata
        // index in LRU order, with one extra row to detect a larger writer's budget.
        const index = meta.index('touched');
        const request = index.getAll(undefined, CHUNK_CACHE_MAX_ENTRIES + 1);
        request.onsuccess = () => {
          if (request.result.length <= CHUNK_CACHE_MAX_ENTRIES) {
            write(request.result);
            return;
          }
          // Never compute eviction from a truncated list.
          const older: ChunkBlobMeta[] = [];
          const scan = index.openCursor();
          scan.onsuccess = () => {
            const cursor = scan.result;
            if (!cursor) { write(older); return; }
            older.push(cursor.value);
            cursor.continue();
          };
        };
      };
      // Apply batched read touches first; the index read runs after their writes, so it sees them.
      const touches = [...this.#touches]; this.#touches.clear();
      if (touches.length === 0) evict();
      touches.forEach(([touchedHash, touched], index) => {
        const request = meta.get(touchedHash);
        request.onsuccess = () => {
          const info = request.result as ChunkBlobMeta | undefined;
          if (info && info.touched < touched) meta.put({ ...info, touched } satisfies ChunkBlobMeta);
          if (index === touches.length - 1) evict();
        };
      });
      await completion(transaction);
    } catch { this.failures++; }
  }
  async delete(hash: string): Promise<void> {
    const database = await this.#open();
    if (!database) return;
    try {
      const transaction = database.transaction(['blobs', 'meta'], 'readwrite');
      transaction.objectStore('blobs').delete(hash); transaction.objectStore('meta').delete(hash);
      await completion(transaction);
    } catch { this.failures++; }
  }
  async prune(spaceId: number, keep: ReadonlySet<string>): Promise<void> {
    const database = await this.#open();
    if (!database) return;
    try {
      const transaction = database.transaction(['blobs', 'meta'], 'readwrite');
      const blobs = transaction.objectStore('blobs'), meta = transaction.objectStore('meta');
      const indexed = new Set<string>();
      const visit = (row: ChunkBlobMeta) => {
        if (row.spaceId === spaceId && !keep.has(row.hash)) {
          meta.delete(row.hash);
          blobs.delete(row.hash);
        } else indexed.add(row.hash);
      };
      // A swap starts this transaction immediately before further pinned reads.
      // Batch metadata and keys only. An older or larger cache can exceed the
      // usual cap, so never sweep against a truncated metadata set.
      const limit = CHUNK_CACHE_MAX_ENTRIES + 1;
      const sweep = () => {
        const keys = blobs.getAllKeys(undefined, limit);
        keys.onsuccess = () => {
          if (keys.result.length < limit) {
            for (const key of keys.result) if (!indexed.has(String(key))) blobs.delete(key);
            return;
          }
          const scan = blobs.openKeyCursor();
          scan.onsuccess = () => {
            const cursor = scan.result;
            if (!cursor) return;
            if (!indexed.has(String(cursor.primaryKey))) blobs.delete(cursor.primaryKey);
            cursor.continue();
          };
        };
      };
      const rows = meta.getAll(undefined, limit);
      rows.onsuccess = () => {
        if (rows.result.length < limit) {
          rows.result.forEach(visit);
          sweep();
          return;
        }
        const scan = meta.openCursor();
        scan.onsuccess = () => {
          const cursor = scan.result;
          if (!cursor) { sweep(); return; }
          visit(cursor.value);
          cursor.continue();
        };
      };
      await completion(transaction);
    } catch { this.failures++; }
  }
}

/** The browser cache, or undefined (memory only) when IndexedDB is missing or denied. */
export function browserChunkBlobCache(): IndexedDbChunkCache | undefined {
  try {
    return typeof indexedDB === 'undefined' ? undefined : new IndexedDbChunkCache(indexedDB);
  } catch { return undefined; }
}
