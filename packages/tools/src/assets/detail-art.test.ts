import { describe, expect, it } from 'vitest';
import { assertDetailSize, composeDetailBand, detailBands, loadDetailArt } from './detail-art.js';
import { loadAssets } from './load.js';

const solid = (width: number, height: number, value: number) => new Uint8Array(width * height * 4).fill(value);
describe('detail art pages', () => {
  it('keeps the native layout: redrawn frames in place, the rest of the page enlarged as is', () => {
    const rgba = solid(4, 2, 10); rgba.set([1, 2, 3, 255], (1 * 4 + 1) * 4);
    const strip = solid(8, 4, 0); for (let i = 0; i < strip.length; i += 4) strip.set(((i / 4) % 8) < 4 ? [20, 20, 20, 255] : [30, 30, 30, 255], i);
    const page = composeDetailBand({ width: 4, rgba }, { y: 0, height: 2 }, [{ name: 'a', sourceIndex: 1, x: 2, y: 0, width: 2, height: 2 }],
      { 2: new Map([['a', { width: 8, height: 4, rgba: strip }]]), 4: new Map() }, 2)!;
    const pixel = (x: number, y: number) => [...page.subarray((y * 8 + x) * 4, (y * 8 + x) * 4 + 4)];
    expect(page.length).toBe(8 * 4 * 4);
    expect(pixel(4, 0)).toEqual([30, 30, 30, 255]); expect(pixel(7, 3)).toEqual([30, 30, 30, 255]);
    for (const [x, y] of [[2, 2], [3, 2], [2, 3], [3, 3]] as const) expect(pixel(x, y)).toEqual([1, 2, 3, 255]);
    expect(pixel(0, 0)).toEqual([10, 10, 10, 10]);
  });
  it('writes no band without detail', () => {
    const none = { 2: new Map(), 4: new Map() }, place = [{ name: 'a', sourceIndex: 0, x: 0, y: 0, width: 1, height: 1 }];
    expect(composeDetailBand({ width: 1, rgba: solid(1, 1, 0) }, { y: 0, height: 1 }, place, none, 2)).toBeNull();
  });
  it('cuts bands between rows of frames, never through a frame', () => {
    const at = (y: number, height: number) => ({ name: 'a', sourceIndex: 0, x: 0, y, width: 16, height });
    const rows = [...Array.from({ length: 40 }, (_, row) => at(row * 16, 16)), at(640, 300), at(660, 16)];
    const bands = detailBands(940, rows);
    expect(bands).toEqual([{ y: 0, height: 256 }, { y: 256, height: 256 }, { y: 512, height: 128 }, { y: 640, height: 300 }]);
    for (const row of rows) expect(bands.some(band => row.y >= band.y && row.y + row.height <= band.y + band.height)).toBe(true);
  });
  it('names a drawing of the wrong size', () => {
    expect(() => assertDetailSize({ name: 'a', size: [16, 16] }, 2, 2, { width: 32, height: 32 })).toThrow('a.hd2.png is 32x32; 2 frames need 64x32');
  });
  it('accepts every shipped drawing, each in both steps', async () => {
    const art = await loadDetailArt(await loadAssets());
    expect(art[2].size).toBeGreaterThanOrEqual(594);
    expect([...art[4].keys()].filter(name => !art[2].has(name))).toEqual([]);
    for (const [name, png] of art[2]) for (let i = 3; i < png.rgba.length; i += 4) if (png.rgba[i] !== 0 && png.rgba[i] !== 255) throw new Error(`${name}: soft edge`);
  });
});
