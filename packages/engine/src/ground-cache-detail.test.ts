import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canvasDensity, registerArtDetail, setWorldArtBudget } from '@orchard/ui';
import { GroundChunkCache, groundCacheCapacityForViewport } from './ground-cache.js';
import { setWorldDetail } from './world-detail.js';
import type { OverworldArt } from './overworld-art.js';
import type { TerrainArray } from './terrain.js';

const art = {} as OverworldArt;
const terrain = { spaceId: 1, seed: 1, version: 0, width: 128, height: 128, generator: 'debug_flat', biomes: new Uint8Array(16384),
  blocked: new Uint8Array(0), horseJumpableTerrain: new Uint8Array(0), elevations: new Int16Array(16384), dirtTerraces: new Uint8Array(16384), dirtCliffRoles: new Uint8Array(16384) } as TerrainArray;
type Missing = (image: CanvasImageSource, sy: number, sh: number) => void;
type Render = (art: OverworldArt, terrain: TerrainArray, x: number, y: number, density?: number, missing?: Missing) => HTMLCanvasElement;
interface Chunk { readonly x: number; readonly y: number; readonly density: number; width: number; height: number }
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
let now = 0;
beforeEach(() => { vi.restoreAllMocks(); vi.spyOn(performance, 'now').mockImplementation(() => now); setWorldArtBudget(1e9); });

/** A cache whose chunks each use one tile sheet, chosen by `sheet`, so the tests decide what has arrived. */
function cacheWith(sheet: (x: number, y: number) => CanvasImageSource) {
  const cache = new GroundChunkCache(), painted: Chunk[] = [], shown: Chunk[] = [];
  vi.spyOn(cache as unknown as { renderChunk: Render }, 'renderChunk').mockImplementation((_art, _terrain, x, y, density = 1, missing) => {
    const chunk = { x, y, density, width: 512, height: 512 };
    if (density > 1 && !ready.has(sheet(x, y))) missing!(sheet(x, y), 0, 16);
    painted.push(chunk); return chunk as unknown as HTMLCanvasElement;
  });
  const context = { drawImage: (chunk: Chunk) => { shown.push(chunk); }, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) } as unknown as CanvasRenderingContext2D;
  const frame = (scale: number, tileX = 0, tileY = 0) => {
    setWorldDetail(context, scale, now); shown.length = 0;
    cache.draw(context, art, terrain, tileX * 16, tileY * 16, scale, 500 * scale, 250 * scale);
    return shown.map(chunk => chunk.density);
  };
  return { cache, painted, frame };
}
const ready = new Set<CanvasImageSource>();
function sheetOnTheWay() {
  const native = {} as CanvasImageSource; let arrive!: () => Promise<void>;
  registerArtDetail(native, { 2: [{ y: 0, height: 32, bytes: 1, load: () => new Promise(resolve => { arrive = async () => { ready.add(native); resolve({} as CanvasImageSource); await flush(); }; }) }] });
  return { native, arrive: () => arrive() };
}
const sheetHere = () => { const native = {} as CanvasImageSource; ready.add(native); return native; };

describe('ground painted from redrawn art', () => {
  it('paints exactly the chunks it always did at one pixel per pixel', () => {
    const { painted, frame } = cacheWith(sheetHere);
    expect(frame(1)).toEqual([1, 1]);
    for (let i = 0; i < 20; i++) frame(1);
    expect(painted).toHaveLength(2); expect(groundCacheCapacityForViewport(500, 250, 1)).toBe(64);
  });
  it('switches everything in sight in one frame, once the last tile sheet is here', async () => {
    const grass = sheetOnTheWay(), path = sheetOnTheWay(), { frame } = cacheWith(x => (x === 0 ? grass.native : path.native));
    expect(frame(2)).toEqual([1, 1]);
    // The first look asks for the sheets; a chunk with one missing is native as a whole.
    now += 1001; frame(2);
    await grass.arrive(); expect(frame(2)).toEqual([1, 1]);
    await path.arrive(); expect(frame(2)).toEqual([2, 2]);
  });
  it('has the ring outside the view ready before the player gets there, one chunk per frame', () => {
    const { painted, frame } = cacheWith(sheetHere);
    frame(2, 32, 32); expect(painted).toHaveLength(3);
    for (let i = 0; i < 30; i++) frame(2, 32, 32);
    expect(new Set(painted.map(({ x, y }) => `${x},${y}`)).size).toBe(painted.length); expect(painted).toHaveLength(12);
    painted.length = 0; expect(frame(2, 48, 32)).toEqual([2, 2]); expect(painted).toHaveLength(1);
  });
  it('waits with the ring while something in sight still misses art, and lets the ring wait on its own', async () => {
    const grass = sheetOnTheWay(), far = sheetOnTheWay(), { painted, frame } = cacheWith((_x, y) => (y === 0 ? grass.native : far.native));
    frame(2); now += 1001; frame(2); expect(painted.every(({ y }) => y === 0)).toBe(true);
    await grass.arrive(); expect(frame(2)).toEqual([2, 2]);
    for (let i = 0; i < 5; i++) { now += 1001; expect(frame(2)).toEqual([2, 2]); }
    await far.arrive(); for (let i = 0; i < 5; i++) frame(2);
    expect(frame(2, 0, 16)).toEqual([2, 2]);
  });
  it('starts over when the scale changes, in both directions', () => {
    const { frame } = cacheWith(sheetHere);
    expect(frame(2)).toEqual([2, 2]); expect(frame(1)).toEqual([1, 1]); expect(frame(3)).toEqual([2, 2]);
  });
  it('marks a dense chunk so its source rectangles stay native', () => {
    const scale = vi.fn(), context = new Proxy({ scale, getTransform: () => ({ a: 2, b: 0 }) } as Record<string, unknown>, {
      get: (target, key) => target[key as string] ?? (() => undefined), set: (target, key, value) => { target[key as string] = value; return true; } });
    const canvas = { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement, cache = new GroundChunkCache(64, () => canvas);
    const outside = { ...terrain, width: 0, height: 0 };
    (cache as unknown as { renderChunk: Render }).renderChunk(art, outside, 3, 3, 2, vi.fn());
    expect([canvas.width, canvas.height, canvasDensity(canvas)]).toEqual([512, 512, 2]); expect(scale).toHaveBeenCalledExactlyOnceWith(2, 2);
  });
});
