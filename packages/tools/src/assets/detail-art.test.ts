import { describe, expect, it } from 'vitest';
import { assertDetailSize, composeDetailBand, detailBandPeers, detailBands, loadDetailArt, packDetailPages } from './detail-art.js';
import { loadAssets } from './load.js';

const solid = (width: number, height: number, value: number) => new Uint8Array(width * height * 4).fill(value);
describe('detail art pages', () => {
  it('keeps all detail for packed seasons and shadow variants, even when a sheet is shared', () => {
    const shared = { 2: [[0, 32, 'a', [1]], [32, 32, 'b', [0]]], 4: [[0, 64, 'c']] };
    const pages = { legacy: {}, shared, winter: { 2: [[0, 32, 'd']] }, clear: { 4: [[0, 32, 'e']] } };
    expect(packDetailPages(pages, { spring: 'shared', summer: 'shared', winter: 'winter', fall: 'plain' }, { summer: 'clear' }))
      .toEqual({ shared, winter: pages.winter, clear: pages.clear });
    expect(pages).toHaveProperty('legacy');
  });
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
  it('takes the ground shadow out of a page without shadows, and nothing else', () => {
    const strip = solid(2, 2, 255); strip.set([0, 0, 0, 0x64], 4);
    const art = { 2: new Map([['a', { width: 2, height: 2, rgba: strip }]]), 4: new Map() }, place = [{ name: 'a', sourceIndex: 0, x: 0, y: 0, width: 1, height: 1 }];
    const band = (clearShadow?: (name: string) => boolean) => composeDetailBand({ width: 1, rgba: solid(1, 1, 9) }, { y: 0, height: 1 }, place, art, 2, clearShadow && { clearShadow })!;
    expect([...band().subarray(4, 8)]).toEqual([0, 0, 0, 0x64]);
    expect([...band(name => name === 'a')]).toEqual([255, 255, 255, 255, 0, 0, 0, 0, ...new Array<number>(8).fill(255)]);
    expect([...band(name => name === 'b').subarray(4, 8)]).toEqual([0, 0, 0, 0x64]);
  });
  it('keeps the native drawing of an asset that a season recolours', () => {
    const art = { 2: new Map([['a', { width: 2, height: 2, rgba: solid(2, 2, 200) }], ['b', { width: 2, height: 2, rgba: solid(2, 2, 100) }]]), 4: new Map() };
    const place = [{ name: 'a', sourceIndex: 0, x: 0, y: 0, width: 1, height: 1 }, { name: 'b', sourceIndex: 0, x: 1, y: 0, width: 1, height: 1 }];
    const page = { width: 2, rgba: solid(2, 1, 7) }, native = (name: string) => name === 'a';
    expect([...composeDetailBand(page, { y: 0, height: 1 }, place, art, 2, { native })!.subarray(0, 16)]).toEqual([...new Array<number>(8).fill(7), ...new Array<number>(8).fill(100)]);
    expect(composeDetailBand(page, { y: 0, height: 1 }, place, art, 2, { native: () => true })).toBeNull();
  });
  it('names the other bands of an asset, so it can switch as a whole', () => {
    const at = (name: string, y: number) => ({ name, sourceIndex: 0, x: 0, y, width: 1, height: 1 }), bands = [0, 1, 2, 3].map(y => ({ y, height: 1 }));
    const place = [at('water', 0), at('water', 2), at('rock', 1), at('old', 0), at('old', 3)], redrawn = new Set(['water', 'rock']);
    expect(bands.map((_, index) => detailBandPeers(bands, index, place, redrawn))).toEqual([[2], [], [0], []]);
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
  it('accepts every shipped drawing: hard edges, and one shade of ground shadow', async () => {
    const art = await loadDetailArt(await loadAssets());
    expect(art[2].size).toBeGreaterThanOrEqual(1420);
    expect([...art[4].keys()].filter(name => !art[2].has(name))).toEqual([]);
    for (const [name, png] of art[2]) for (let i = 3; i < png.rgba.length; i += 4) {
      const alpha = png.rgba[i]!, colour = png.rgba[i - 3]! | png.rgba[i - 2]! | png.rgba[i - 1]!;
      if (alpha !== 0 && alpha !== 255 && (alpha !== 0x64 || colour !== 0)) throw new Error(`${name}: soft edge`);
    }
  });
});
