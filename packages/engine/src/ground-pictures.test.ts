import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';
import { groundGlowAt, groundPictureArrived, groundPictureAt, groundPicturesOn, groundPicturesVersion, PaintedGroundSquare, setGroundPictures, terrainPictureKey, waterUnder, type GroundPictureStore } from './ground-pictures.js';
import type { TerrainArray } from './terrain-array.js';
import { SURVIVAL_BIOMES } from '@orchard/sim';
import { GroundChunkCache } from './ground-cache.js';
import { groundTiles } from './map-painting/ground-pictures.js';
import type { OverworldArt } from './overworld-art.js';
import { canvasRevision } from './webgl/hooks.js';

const picture: TerrainPicture = { squareX: 2, squareY: 3, painter: 'ground', version: 2, key: 'k', density: 32, images: [{ hash: 'a', byteLength: 1, width: 512, height: 512 }], pieces: [
  { layer: 'ground', level: 0, x: 0, y: 0, w: 16, h: 2, sheetX: 0, sheetY: 4, solid: true }, { layer: 'ground', level: 0, x: 3, y: 5, w: 2, h: 1, sheetX: 0, sheetY: 0 }] };
const terrain = { groundPictures: new Map([[terrainPictureKey(2, 3), picture]]) }, image = {} as CanvasImageSource;
const store = (answer: ReturnType<GroundPictureStore['image']>): GroundPictureStore => ({ image: () => answer });
afterEach(() => { setGroundPictures(null); });

describe('painted ground of a square', () => {
  it('is ignored while pictures are off, waits for a picture on its way and falls back when there is none', () => {
    expect(groundPictureAt(terrain, 2, 3)).toBeNull();
    const before = groundPicturesVersion();
    setGroundPictures(store('pending'));
    expect([groundPicturesOn(), groundPicturesVersion()]).toEqual([true, before + 1]);
    expect(groundPictureAt(terrain, 2, 3)).toBe('pending');
    expect(groundPictureAt(terrain, 3, 2)).toBeNull();
    setGroundPictures(store(null));
    expect(groundPictureAt(terrain, 2, 3)).toBeNull();
    setGroundPictures(store(image));
    expect(groundPictureAt(terrain, 2, 3)).toBeInstanceOf(PaintedGroundSquare);
    // The store hears which square it is for, so that it can bring the nearest first.
    const asked = vi.fn(() => image); setGroundPictures({ image: asked }); groundPictureAt(terrain, 2, 3);
    expect(asked).toHaveBeenCalledWith(picture.images[0]!.hash, { squareX: 2, squareY: 3 });
  });

  it('draws each tile from its place in the packed picture, sharp at two pixels and averaged at one', () => {
    const calls: unknown[][] = [];
    const context = { imageSmoothingEnabled: false, drawImage(this: { imageSmoothingEnabled: boolean }, ...args: unknown[]) { calls.push([this.imageSmoothingEnabled, ...args.slice(1)]); } } as unknown as CanvasRenderingContext2D;
    const square = new PaintedGroundSquare(picture, [image]);
    square.drawTile(context, 5, 1, 16, 2); square.drawTile(context, 4, 5, 16, 1); square.drawTile(context, 9, 9, 16, 2);
    expect(calls).toEqual([[false, 160, 160, 32, 32, 80, 16, 16, 16], [true, 32, 0, 32, 32, 64, 80, 16, 16]]);
    expect(context.imageSmoothingEnabled).toBe(false);
    expect([square.open(5, 1), square.open(4, 5), square.open(9, 9)]).toEqual([false, true, true]);
  });

  it('knows the water below a bank: its own, else that of the nearest tile', () => {
    const at = (names: string[]): TerrainArray => ({ width: 3, height: 1, biomes: Uint8Array.from(names, name => SURVIVAL_BIOMES.indexOf(name as never)) }) as unknown as TerrainArray;
    const row = at(['freshwater', 'meadow', 'water']);
    expect(waterUnder(row, 0, 0)).toBe('fresh');
    expect(waterUnder(row, 2, 0)).toBe('sea');
    // Beyond the map lies the sea.
    expect(waterUnder(at(['meadow', 'meadow', 'meadow']), 1, 0)).toBe('sea');
  });
});

describe('fire in painted ground', () => {
  it('has a picture of its own for the night, laid out like the square and made once', () => {
    const calls: unknown[][] = [], light = {} as CanvasImageSource, lit: TerrainPicture = { ...picture, images: [...picture.images, { hash: 'b', byteLength: 1, width: 512, height: 512, glowOf: 0 }] };
    const canvas = () => ({ getContext: () => ({ drawImage: (...args: unknown[]) => { calls.push(args); } }) }) as unknown as HTMLCanvasElement;
    const at = (shown: TerrainPicture) => groundGlowAt({ groundPictures: new Map([['2,3', shown]]) }, 2, 3, 2, canvas);
    expect(at(lit)).toBeNull();
    setGroundPictures({ image: hash => (hash === 'b' ? light : image) });
    expect(at(picture)).toBeNull();
    const made = at(lit);
    expect(calls).toEqual([[light, 0, 128, 512, 64, 0, 0, 512, 64], [light, 0, 0, 64, 32, 96, 160, 64, 32]]);
    expect(at(lit)).toBe(made);
    // Marked as finished, or the graphics card would get it again on every draw.
    expect(canvasRevision(made!)).toBe(0);
  });
});

describe('a chunk of painted ground', () => {
  /** One meadow chunk drawn over and over; answers which sheets it was baked from last. `tile` stands for every sheet of ground tiles. */
  function meadow(change: Partial<TerrainArray> = {}) {
    const tile = {} as CanvasImageSource, brook = {} as CanvasImageSource, solid: TerrainPicture = { ...picture, squareX: 0, squareY: 0, pieces: [{ layer: 'ground', level: 0, x: 0, y: 0, w: 16, h: 16, sheetX: 0, sheetY: 0, solid: true }] };
    const asset = { image: tile, anchor: [8, 15], metadata: { frameWidth: 16, frameHeight: 16, animations: { base: [{ x: 0, y: 0, width: 16, height: 16 }] } } };
    const terrainAssets = new Proxy({}, { get: () => asset }), art = new Proxy({} as OverworldArt, { get: (_, name) => name === 'terrainAssets' ? terrainAssets : name === 'freshwater' ? { ...asset, image: brook } : asset });
    const ground = { spaceId: 1, seed: 1, version: 0, width: 16, height: 16, generator: 'debug_flat', biomes: new Uint8Array(256).fill(SURVIVAL_BIOMES.indexOf('meadow')), blocked: new Uint8Array(256),
      horseJumpableTerrain: new Uint8Array(256), elevations: new Int16Array(256), dirtTerraces: new Uint8Array(256), dirtCliffRoles: new Uint8Array(256), groundPictures: new Map([['0,0', solid]]), ...change } as TerrainArray;
    let baked: CanvasImageSource[] = [], bakes = 0;
    const canvas = () => {
      baked = []; bakes += 1;
      const own = baked, context = new Proxy({ getTransform: () => ({ a: 1, b: 0 }), drawImage: (source: CanvasImageSource) => { own.push(source); } } as Record<string, unknown>, {
        get: (target, key) => target[key as string] ?? (() => undefined), set: (target, key, value) => { target[key as string] = value; return true; } });
      return { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement;
    };
    const cache = new GroundChunkCache(64, canvas), screen = { drawImage: () => undefined, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) } as unknown as CanvasRenderingContext2D;
    return { tile, brook, draw: () => { cache.draw(screen, art, ground, 0, 0, 1, 200, 200); return { sheets: new Set(baked), count: baked.length, bakes }; } };
  }

  it('has nothing of the ground tiles under a closed picture', () => {
    const { draw } = meadow();
    setGroundPictures(store(image));
    expect(draw()).toEqual({ sheets: new Set([image]), count: 256, bakes: 1 });
    expect(draw().bakes).toBe(1);
  });

  it('keeps the own ground of a quay where the picture leaves the sea open', () => {
    const biomes = new Uint8Array(256).fill(SURVIVAL_BIOMES.indexOf('meadow')); biomes[5 * 16 + 5] = SURVIVAL_BIOMES.indexOf('paving');
    const ground = (x: number, y: number, w: number, h: number) => ({ layer: 'ground', level: 0, x, y, w, h, sheetX: x, sheetY: y, solid: true }) as const;
    const gap = { ...picture, squareX: 0, squareY: 0, pieces: [ground(0, 0, 16, 5), ground(0, 5, 5, 1), ground(6, 5, 10, 1), ground(0, 6, 16, 10)] };
    const { tile, draw } = meadow({ biomes, groundPictures: new Map([['0,0', gap]]) });
    setGroundPictures(store(image));
    const { sheets } = draw();
    expect(sheets).toEqual(new Set([image, tile]));
  });

  it('shows the brook under planks, not the paving the map has there', () => {
    const biomes = new Uint8Array(256).fill(SURVIVAL_BIOMES.indexOf('meadow')); for (let y = 0; y < 16; y += 1) biomes[y * 16 + 5] = SURVIVAL_BIOMES.indexOf(y === 5 ? 'paving' : 'freshwater');
    const open: TerrainPicture = { ...picture, squareX: 0, squareY: 0, pieces: [{ layer: 'ground', level: 0, x: 0, y: 0, w: 5, h: 16, sheetX: 0, sheetY: 0, solid: true }, { layer: 'ground', level: 0, x: 6, y: 0, w: 10, h: 16, sheetX: 6, sheetY: 0, solid: true }] };
    const { tile, brook, draw } = meadow({ biomes, groundPictures: new Map([['0,0', open]]), cellParts: new Map([[5 * 16 + 5, [{ slot: 'water', exact: { frame: 4 } }] as never]]) });
    setGroundPictures(store(image));
    const { sheets } = draw();
    expect([sheets.has(brook), sheets.has(tile)]).toEqual([true, false]);
  });

  it('lets a river run on under a bridge three rows wide, also in the middle row', () => {
    const biomes = new Uint8Array(256).fill(SURVIVAL_BIOMES.indexOf('meadow')), cellParts = new Map<number, readonly { slot: string; exact: { frame: number } }[]>();
    for (let y = 0; y < 16; y += 1) for (let x = 4; x < 9; x += 1) { const boards = y >= 5 && y <= 7; biomes[y * 16 + x] = SURVIVAL_BIOMES.indexOf(boards ? 'paving' : 'freshwater'); if (boards) cellParts.set(y * 16 + x, [{ slot: 'water', exact: { frame: 4 } }]); }
    const { kind } = groundTiles({ width: 16, height: 16, biomes, elevations: new Int16Array(256), dirtTerraces: new Uint8Array(256), authoredFarmland: new Uint8Array(256), cellParts } as never, false);
    expect([5, 6, 7].map((y) => kind(6, y))).toEqual(Array(3).fill(kind(6, 2)));
    expect(kind(6, 2)).not.toBe(kind(1, 1));
  });

  it('lays a field with its corners on the picture, and the same field on tiles', () => {
    const authoredFarmland = new Uint8Array(256);
    for (const [x, y] of [[4, 4], [5, 4], [6, 4], [4, 5], [5, 5], [4, 6]] as const) authoredFarmland[y * 16 + x] = 1;
    const { tile, draw } = meadow({ authoredFarmland });
    setGroundPictures(store(image));
    const painted = draw();
    expect(painted.sheets).toEqual(new Set([image, tile]));
    setGroundPictures(null);
    expect(draw().count).toBeGreaterThanOrEqual(painted.count);
  });

  it('shows tiles until the picture is here, takes it then, and goes back to tiles when pictures are switched off', () => {
    const { tile, draw } = meadow(); let answer: CanvasImageSource | 'pending' = 'pending';
    setGroundPictures({ image: () => answer });
    expect(draw()).toMatchObject({ sheets: new Set([tile]), bakes: 1 });
    // Another picture has come: this chunk is not baked again for it.
    groundPictureArrived();
    expect(draw().bakes).toBe(1);
    answer = image; groundPictureArrived();
    expect(draw()).toMatchObject({ sheets: new Set([image]), bakes: 2 });
    setGroundPictures(null);
    expect(draw()).toMatchObject({ sheets: new Set([tile]), bakes: 3 });
  });
});
