import { describe, expect, it } from 'vitest';
import type { FarmPainting, FarmSheet } from './farm-paint.js';
import { FARM_PICTURE_CACHE, FarmPictureStore } from './farm-picture-store.js';
import { createPwaServiceWorker } from '../pwa-service-worker.js';

/** The browser's store: a picture that is put again moves to the end. */
class Shelf {
  readonly rows = new Map<string, ArrayBuffer>();
  async open() { return this as unknown as Cache; }
  #url(key: string | { readonly url: string }): string { return typeof key === 'string' ? `https://game${key}` : key.url; }
  async keys() { return [...this.rows.keys()].map(url => ({ url })); }
  async match(key: string) { const row = this.rows.get(this.#url(key)); return row && new Response(row.slice(0)); }
  async put(key: string, answer: Response) { const bytes = await answer.arrayBuffer(); this.rows.delete(this.#url(key)); this.rows.set(this.#url(key), bytes); }
  async delete(key: { readonly url: string }) { return this.rows.delete(this.#url(key)); }
}
const painting = (shade: number): FarmPainting => ({ painter: 'wall', fps: 5, pieces: [{ layer: 'cap', level: 2, x: 1, y: 2, w: 1, h: 1, sheetX: 0, sheetY: 0 }], sheets: [sheet(shade)] });
const sheet = (shade: number, more: Partial<FarmSheet> = {}): FarmSheet => ({ width: 32, height: 32, data: new Uint8ClampedArray(32 * 32 * 4).map((_, at) => at % 4 === 3 ? at % 256 : shade), ...more });
const names = (shelf: Shelf): string[] => [...shelf.rows.keys()].map(url => url.split('/').at(-1)!);

describe('finished pictures of farms', () => {
  it('come back exactly as they were painted, half see-through pixels too', async () => {
    const shelf = new Shelf(), made = painting(77);
    await new FarmPictureStore(shelf).write('ground-1-a', made);
    expect(await new FarmPictureStore(shelf).read('ground-1-a')).toEqual(made);
    expect(await new FarmPictureStore(shelf).read('ground-1-b')).toBeNull();
    expect([...shelf.rows.values()][0]!.byteLength).toBeLessThan(sheet(77).data.length / 2);
  });
  it('keep every sheet: light, what a tree covers, and the names of roofs that are not theirs', async () => {
    const shelf = new Shelf(), made: FarmPainting = { painter: 'wood', pieces: painting(1).pieces, sheets: [sheet(5, { outline: 'AAAA' }), sheet(9, { glowOf: 0 }), { roof: 'pine' }] };
    await new FarmPictureStore(shelf).write('wood-1-a', made);
    expect(await new FarmPictureStore(shelf).read('wood-1-a')).toEqual(made);
  });
  it('lose the oldest first, and one that is used is young again', async () => {
    const shelf = new Shelf(), first = new FarmPictureStore(shelf, 16);
    for (let at = 0; at < 16; at += 1) await first.write(`p${at}`, painting(at));
    const later = new FarmPictureStore(shelf, 16);
    await later.read('p0');
    await expect.poll(() => names(shelf).at(-1)).toBe('p0');
    for (let at = 16; at < 32; at += 1) await later.write(`p${at}`, painting(at));
    expect(names(shelf)).toEqual(Array.from({ length: 16 }, (_, at) => `p${at + 16}`));
  });
  it('are painted again where the browser keeps nothing, or what it kept is damaged', async () => {
    const shelf = new Shelf(), none = new FarmPictureStore(undefined);
    await none.write('a', painting(1));
    expect(await none.read('a')).toBeNull();
    shelf.rows.set('https://game/farm-pictures/a', new ArrayBuffer(9));
    expect(await new FarmPictureStore(shelf).read('a')).toBeNull();
    const full = new FarmPictureStore({ open: async () => ({ keys: async () => [], match: async () => undefined, put: async () => { throw new Error('QuotaExceededError'); } }) as unknown as Cache });
    await expect(full.write('a', painting(1))).resolves.toBeUndefined();
    expect(await new FarmPictureStore({ open: async () => { throw new Error('SecurityError'); } }).read('a')).toBeNull();
  });
  it('outlive a new version of the game: its service worker clears only caches of its own name', () => {
    expect(createPwaServiceWorker('x')).toContain("name.startsWith('orchard-')");
    expect(FARM_PICTURE_CACHE.startsWith('orchard-')).toBe(false);
  });
});
