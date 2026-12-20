import { Exploration } from './exploration.js';

// Persist only touched 32x32 pages. Keys include world, space and character.
// Storage may be denied or evicted; the active session still explores normally.
export class ExplorationJournal {
  private entry?: { key: string; memory: Exploration; ready: boolean; pendingFlush: boolean };
  private db?: Promise<IDBDatabase>;
  private timer?: number;

  open(key: string, width: number, height: number) {
    if (this.entry?.key === key) return this.entry.memory;
    this.flush();
    const entry = (this.entry = {
      key,
      memory: new Exploration(width, height),
      ready: false,
      pendingFlush: false,
    });
    if (typeof indexedDB !== 'undefined') {
      void this.load(entry).catch(() => {
        /* keep the in-memory atlas */
      });
    }
    return entry.memory;
  }

  private database() {
    return (this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('orchard-exploration', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('pages');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }));
  }
  private async load(entry: NonNullable<ExplorationJournal['entry']>) {
    const db = await this.database();
    const store = db.transaction('pages').objectStore('pages');
    const cursor = store.openCursor(IDBKeyRange.bound([entry.key, 0], [entry.key, Number.MAX_SAFE_INTEGER]));
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) {
        entry.ready = true;
        if (entry.pendingFlush) this.save(entry, db);
        return;
      }
      entry.memory.restore((c.key as [string, number])[1], c.value);
      c.continue();
    };
  }
  schedule() {
    if (!this.entry?.ready || !this.entry.memory.dirty.size || this.timer !== undefined) return;
    this.timer = window.setTimeout(() => this.flush(), 5000);
  }
  flush() {
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    this.timer = undefined;
    const e = this.entry;
    if (e && !e.ready) e.pendingFlush = true;
    if (e?.ready && e.memory.dirty.size)
      void this.database()
        .then((db) => this.save(e, db))
        .catch(() => {});
  }
  private save(entry: NonNullable<ExplorationJournal['entry']>, db: IDBDatabase) {
    const { memory, key } = entry;
    if (!memory.dirty.size) return;
    const ids = [...memory.dirty];
    const tx = db.transaction('pages', 'readwrite');
    tx.onabort = () => {
      for (const id of ids) memory.dirty.add(id);
    };
    const pages = tx.objectStore('pages');
    for (const id of ids) pages.put(memory.page(id), [key, id]);
    memory.dirty.clear();
  }
}
