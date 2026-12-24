import { describe, expect, it } from 'vitest';
import { parseTerrainPicture, terrainPictureHash, terrainPictureImages, terrainPictureRecord, type TerrainPicture } from './terrain-pictures.js';
import { canonicalChunkJson, type ChunkJson } from './world-chunk.js';

const hash = 'ab'.repeat(32), roof = 'cd'.repeat(32), glow = 'ef'.repeat(32);
const picture: TerrainPicture = {
  squareX: 29, squareY: -1, painter: 'cliffs', version: 2, key: 'cliffs-2:0f3a', density: 32, fps: 8,
  images: [{ hash, byteLength: 26_000, width: 512, height: 640 }, { hash: roof, byteLength: 430_000, width: 1_024, height: 1_024 }, { hash: glow, byteLength: 900, width: 512, height: 640, glowOf: 0 }],
  pieces: [
    { layer: 'foot', level: 1, x: 0, y: 3, w: 5, h: 2, sheetX: 0, sheetY: 0, solid: true },
    { layer: 'stand', level: 2, x: 15, y: 15, w: 1, h: 1, sheetX: 9, sheetY: 19, foot: 500 },
    { layer: 'fall', level: 2, x: 4, y: 4, w: 2, h: 1, sheetX: 0, sheetY: 5, frames: 8 },
    { layer: 'stand', level: 1, x: 0, y: 0, w: 2, h: 2, sheetX: 30, sheetY: 30, image: 1 },
  ],
};
const changed = (edit: (value: Record<string, ChunkJson>) => void): ReturnType<typeof parseTerrainPicture> => {
  const record = JSON.parse(JSON.stringify(terrainPictureRecord(picture, 0))) as { tileX: number; tileY: number; value: Record<string, ChunkJson> };
  edit(record.value); return parseTerrainPicture(record);
};

describe('painted terrain in a chunk', () => {
  it('comes back from a chunk as it went in', () => {
    const record = terrainPictureRecord(picture, 7);
    expect(record).toMatchObject({ kind: 'terrain.picture', ordinal: 7, tileX: 464, tileY: -16 });
    expect(parseTerrainPicture(JSON.parse(canonicalChunkJson(record)) as typeof record)).toEqual(picture);
  });
  it('leaves tiles standing where a record is newer or damaged', () => {
    expect(changed(() => undefined)).not.toBeNull();
    expect(changed(value => { value['schema'] = 2; })).toBeNull();
    expect(changed(value => { value['pieces'] = (value['pieces'] as number[]).slice(1); })).toBeNull();
    expect(changed(value => { const pieces = [...value['pieces'] as number[]]; pieces[2] = 12; value['pieces'] = pieces; })).toBeNull(); // out of the square
    expect(changed(value => { const pieces = [...value['pieces'] as number[]]; pieces[6] = 12; value['pieces'] = pieces; })).toBeNull(); // out of the sheet
    expect(changed(value => { const pieces = [...value['pieces'] as number[]]; pieces[11] = 2; value['pieces'] = pieces; })).toBeNull(); // cut from a glow
    expect(changed(value => { value['images'] = []; })).toBeNull();
    expect(() => terrainPictureRecord({ ...picture, images: picture.images.slice(0, 1) }, 0)).toThrow('terrain_picture_invalid');
  });
  it('carries the outline of a picture, and takes none that is not as long as the picture is large', () => {
    // 16 x 20 tiles, two bytes each, in letters of six bits.
    const outline = 'A'.repeat(Math.ceil(16 * 20 * 2 / 3) * 4), [first, ...rest] = picture.images, outlined = { ...picture, images: [{ ...first!, outline }, ...rest] };
    expect(parseTerrainPicture(terrainPictureRecord(outlined, 0))).toEqual(outlined);
    for (const wrong of [outline.slice(4), outline.replace('A', '='), 7]) expect(changed(value => { (value['images'] as Record<string, ChunkJson>[])[0]!['outline'] = wrong; })).toBeNull();
  });
  it('says which pictures it needs, also in a version this code does not know', () => {
    const value = { schema: 9, images: [{ hash, byteLength: 5, something: true }] };
    expect(terrainPictureImages({ value })).toEqual([{ hash, byteLength: 5 }]);
    for (const images of [undefined, [], [{ hash: 'short', byteLength: 5 }], [{ hash, byteLength: 2 ** 21 }], Array.from({ length: 9 }, () => ({ hash, byteLength: 5 }))]) {
      expect(terrainPictureImages({ value: { schema: 9, ...(images === undefined ? {} : { images }) } })).toBeNull();
    }
  });
  it('names a picture by its bytes and takes nothing but a PNG of a sensible size', () => {
    const png = (width: number, height: number, length = 60): Uint8Array => { const bytes = new Uint8Array(length); bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]); const view = new DataView(bytes.buffer); view.setUint32(16, width); view.setUint32(20, height); return bytes; };
    expect(terrainPictureHash(png(512, 64))).toMatch(/^[a-f0-9]{64}$/u);
    expect(terrainPictureHash(png(512, 64))).not.toBe(terrainPictureHash(png(512, 96)));
    expect(() => terrainPictureHash(png(4_096, 64))).toThrow('terrain_picture_size');
    expect(() => terrainPictureHash(png(512, 64, 2 ** 20 + 1))).toThrow('terrain_picture_too_large');
    expect(() => terrainPictureHash(new Uint8Array(60))).toThrow('terrain_picture_not_png');
    expect(() => terrainPictureHash(new Uint8Array(3))).toThrow('terrain_picture_not_png');
  });
});
