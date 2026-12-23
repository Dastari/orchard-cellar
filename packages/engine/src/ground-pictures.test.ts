import { afterEach, describe, expect, it } from 'vitest';
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';
import { groundPictureAt, groundPicturesOn, groundPicturesVersion, PaintedGroundSquare, setGroundPictures, terrainPictureKey, waterUnder, type GroundPictureStore } from './ground-pictures.js';
import type { TerrainArray } from './terrain-array.js';
import { SURVIVAL_BIOMES } from '@orchard/sim';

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
  });

  it('draws each tile from its place in the packed picture, sharp at two pixels and averaged at one', () => {
    const calls: unknown[][] = [];
    const context = { imageSmoothingEnabled: false, drawImage(...args: unknown[]) { calls.push([this.imageSmoothingEnabled, ...args.slice(1)]); } } as unknown as CanvasRenderingContext2D;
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
