import { deflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { groundPictureArrivals } from '@orchard/engine/ground-pictures';
import { chunkBlobPath } from '@orchard/sim/chunk-runtime';
import { terrainPictureHash } from '@orchard/sim/terrain-pictures';
import { SEA_PICTURES_KEY, seaPicturesWanted, GROUND_PICTURES_KEY, TerrainPictureLoader, groundPicturesWanted, terrainPictureBytes } from './terrain-picture-loader.js';

/** Enough of a PNG for the name check: the sign, the size and some bytes that differ. */
function png(mark: number): Uint8Array {
  const bytes = Buffer.alloc(60); Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  bytes.writeUInt32BE(13, 8); bytes.write('IHDR', 12, 'latin1'); bytes.writeUInt32BE(512, 16); bytes.writeUInt32BE(512, 20); deflateSync(Buffer.from([mark])).copy(bytes, 40);
  return new Uint8Array(bytes);
}
const settled = (): Promise<void> => new Promise(done => { setTimeout(done, 0); });

describe('pictures of painted ground', () => {
  const bytes = png(1), hash = terrainPictureHash(bytes), picture = { width: 512 } as unknown as CanvasImageSource;

  it('loads a picture once, says when it is here and hands it out from then on', async () => {
    const load = vi.fn(async () => bytes), loader = new TerrainPictureLoader({ load, decode: async () => picture }), before = groundPictureArrivals();
    expect([loader.image(hash), loader.image(hash)]).toEqual(['pending', 'pending']);
    await settled();
    expect(loader.image(hash)).toBe(picture);
    expect(load).toHaveBeenCalledTimes(1);
    expect(groundPictureArrivals()).toBe(before + 1);
  });

  it('tries three times, then gives up, and asks again later', async () => {
    let now = 0;
    const load = vi.fn(async (): Promise<Uint8Array> => { throw new Error('offline'); }), loader = new TerrainPictureLoader({ load, decode: async () => picture, now: () => now, wait: async () => undefined });
    loader.image(hash); await settled();
    expect(load).toHaveBeenCalledTimes(3);
    expect(loader.image(hash)).toBeNull();
    now = 61_000; load.mockImplementation(async () => bytes);
    expect(loader.image(hash)).toBe('pending'); await settled();
    expect(loader.image(hash)).toBe(picture);
  });

  it('never shows bytes that are not the picture asked for', async () => {
    const decode = vi.fn(async () => picture), loader = new TerrainPictureLoader({ load: async () => png(2), decode, wait: async () => undefined });
    loader.image(hash); await settled();
    expect(loader.image(hash)).toBeNull();
    expect(decode).not.toHaveBeenCalled();
  });

  it('forgets old pictures, but none that was asked for a moment ago', async () => {
    let now = 0;
    const all = Array.from({ length: 101 }, (_, mark) => png(mark)), names = all.map(terrainPictureHash), byName = new Map(names.map((name, at) => [name, all[at]!]));
    const loader = new TerrainPictureLoader({ load: async name => byName.get(name)!, decode: async () => picture, now: () => now });
    for (const name of names.slice(0, 100)) loader.image(name);
    for (let turn = 0; turn < 30; turn += 1) await settled();
    expect(loader.size).toBe(100);
    now = 60_000; loader.image(names[0]!); loader.image(names[100]!);
    for (let turn = 0; turn < 3; turn += 1) await settled();
    expect(loader.size).toBeLessThanOrEqual(64);
    expect(loader.image(names[0]!)).toBe(picture);
  });

  it('loads the ground nearest to the player first, also when they have jumped away meanwhile', async () => {
    const all = Array.from({ length: 12 }, (_, mark) => png(mark)), names = all.map(terrainPictureHash), loaded: number[] = [], free: (() => void)[] = [];
    let near: { tileX: number; tileY: number } | null = { tileX: 8, tileY: 8 };
    const loader = new TerrainPictureLoader({ load: name => new Promise(done => { const at = names.indexOf(name); loaded.push(at); free.push(() => { done(all[at]!); }); }), decode: async () => picture, near: () => near });
    const next = async (): Promise<number> => { free.shift()!(); await settled(); return loaded.at(-1)!; };
    // Six go at once. The others wait: 6 far, 7 close by, 8 under the feet, 9 and 11 at the place of the jump, 10 beside it.
    for (let at = 0; at < 6; at += 1) loader.image(names[at]!, { squareX: 0, squareY: 0 });
    for (const [at, squareX, squareY] of [[6, 9, 0], [7, 1, 0], [8, 0, 0], [9, 20, 20], [10, 21, 20], [11, 20, 20]] as const) loader.image(names[at]!, { squareX, squareY });
    expect(loaded).toEqual([0, 1, 2, 3, 4, 5]);
    expect([await next(), await next()]).toEqual([8, 7]);
    near = { tileX: 328, tileY: 328 };
    expect([await next(), await next(), await next()]).toEqual([9, 11, 10]);
    near = null; expect(await next()).toBe(6);
  });

  it('keeps the order of asking while nobody knows where the player is', async () => {
    const names = Array.from({ length: 9 }, (_, mark) => terrainPictureHash(png(mark))), loaded: string[] = [];
    const loader = new TerrainPictureLoader({ load: async name => { loaded.push(name); return png(names.indexOf(name)); }, decode: async () => picture });
    names.forEach((name, at) => loader.image(name, { squareX: 9 - at, squareY: 0 })); for (let turn = 0; turn < 4; turn += 1) await settled();
    expect(loaded).toEqual(names);
  });

  it('asks the world only where the origin does not have the picture', async () => {
    const world = vi.fn(async () => bytes), fetchBlob = vi.fn(async (path: string): Promise<Uint8Array> => { if (path === chunkBlobPath(0, hash)) throw new Error('chunk_fetch_404'); return bytes; });
    expect(await terrainPictureBytes(world, fetchBlob)(hash)).toEqual(bytes);
    expect(world).toHaveBeenCalledWith(hash);
    fetchBlob.mockRejectedValue(new Error('chunk_fetch_500'));
    await expect(terrainPictureBytes(world, fetchBlob)(hash)).rejects.toThrow('chunk_fetch_500');
    expect(world).toHaveBeenCalledTimes(1);
  });

  it('has one switch back to tiles, for a build and for a browser', () => {
    const storage = (value: string | null) => ({ getItem: (key: string) => key === GROUND_PICTURES_KEY ? value : null });
    expect([groundPicturesWanted(undefined, storage(null)), groundPicturesWanted('off', storage(null)), groundPicturesWanted(undefined, storage('off'))]).toEqual([true, false, false]);
  });
});

it('has a switch for the painted sea alone', () => {
  const storage = (value: string | null) => ({ getItem: (key: string) => key === SEA_PICTURES_KEY ? value : null });
  expect([seaPicturesWanted(undefined, storage(null)), seaPicturesWanted('off', storage(null)), seaPicturesWanted(undefined, storage('off'))]).toEqual([true, false, false]);
});
