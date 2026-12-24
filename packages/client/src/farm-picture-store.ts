import type { FarmPainting } from './farm-paint.js';

/**
 * Finished pictures of farms, kept by the browser under the name that says everything about how they look (farm-paint.ts), so land that was painted once is
 * there at once on the next visit. Without such a place, or when it is full, farms are painted again. The service worker clears caches named `orchard-…`.
 */
export const FARM_PICTURE_CACHE = 'farm-pictures-v1';
/** A square takes about 40 kB and a view of a farm about twelve of them, so this is some forty farms in 20 MB. The oldest go first. */
const MOST = 480, LOOK_EVERY = 16;
const ADDRESS = '/farm-pictures/';
type Head = Pick<FarmPainting, 'pieces' | 'width' | 'height'>;

export class FarmPictureStore {
  readonly #cache: Promise<Cache | null>;
  /** Names in the older half when this store was opened: one that is used moves to the end. */
  #old: ReadonlySet<string> = new Set();
  #writes = 0;
  constructor(caches: Pick<CacheStorage, 'open'> | undefined, private readonly most = MOST) {
    this.#cache = caches === undefined || typeof CompressionStream === 'undefined' ? Promise.resolve(null) : caches.open(FARM_PICTURE_CACHE).then(async cache => {
      const names = (await cache.keys()).map(({ url }) => url);
      this.#old = new Set(names.slice(0, Math.floor(names.length / 2)));
      return cache;
    }).catch(() => null);
  }

  async read(name: string): Promise<FarmPainting | null> {
    const cache = await this.#cache, address = ADDRESS + name;
    try {
      const kept = await cache?.match(address);
      if (cache === null || kept === undefined) return null;
      const packed = await kept.arrayBuffer(), painting = unpack(await through(packed, new DecompressionStream('deflate-raw')));
      if ([...this.#old].some(url => url.endsWith(address))) void cache.put(address, new Response(packed)).catch(() => {});
      return painting;
    } catch { return null; }
  }

  async write(name: string, painting: FarmPainting): Promise<void> {
    try {
      const cache = await this.#cache;
      if (cache === null) return;
      await cache.put(ADDRESS + name, new Response(await through(pack(painting), new CompressionStream('deflate-raw'))));
      if ((this.#writes += 1) % LOOK_EVERY !== 0) return;
      const names = await cache.keys();
      for (const oldest of names.slice(0, Math.max(0, names.length - this.most))) await cache.delete(oldest);
    } catch { /* No room: the farm is painted again next time. */ }
  }
}

const through = (bytes: BufferSource, stream: CompressionStream | DecompressionStream): Promise<ArrayBuffer> => new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
/** The length of the head, the head, the pixels. */
function pack({ pieces, width, height, data }: FarmPainting): Uint8Array<ArrayBuffer> {
  const head = new TextEncoder().encode(JSON.stringify({ pieces, width, height } satisfies Head)), all = new Uint8Array(4 + head.length + data.length);
  new DataView(all.buffer).setUint32(0, head.length);
  all.set(head, 4); all.set(data, 4 + head.length);
  return all;
}
function unpack(all: ArrayBuffer): FarmPainting {
  const long = new DataView(all).getUint32(0), head = JSON.parse(new TextDecoder().decode(new Uint8Array(all, 4, long))) as Head, data = new Uint8ClampedArray(all, 4 + long);
  if (data.length !== head.width * head.height * 4) throw new Error('farm_picture_length');
  return { ...head, data };
}
