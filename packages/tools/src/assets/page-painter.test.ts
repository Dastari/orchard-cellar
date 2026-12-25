import { describe, expect, it, vi } from 'vitest';
import { PagePainter, type PlacedFrame } from './page-painter.js';
import * as pixels from './pixels.js';
import type { AssetSource, PaletteSource } from './types.js';

const palette = { name: 'test', colors: { g: '#208040', b: '#604020', w: '#f0f8ff80', r: '#c01010' }, markerDefaults: { M: 'r' } } as unknown as PaletteSource;
const asset = (name: string, extra: object = {}): AssetSource => ({ name, category: 'props', size: [3, 2], anchor: [0, 0], frames: {}, ...extra }) as unknown as AssetSource;
const tree = asset('tree'), chest = asset('chest', { markers: { q: 'g' }, sourcePalette: { 'é': '#010203', g: '#0a0b0c' } });
const page: readonly PlacedFrame[] = [
  { asset: tree, grid: ['gb', 'M.g', 'bbb'], frame: { x: 0, y: 0 } }, // a short row and one row too many
  { asset: chest, grid: ['géq', 'bbb'], frame: { x: 3, y: 1 } },
  { asset: tree, grid: ['ggg', 'ggg'], frame: { x: 6, y: 3 } }, // half outside the page
];
const summer = {}, winter = { g: 'w', r: 'b' };

/** The plain way: every pixel asks for its colour by itself. */
function plain(width: number, height: number, remap: Record<string, string>): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  for (const { asset: { size, markers, sourcePalette }, grid, frame } of page) for (let y = 0; y < size[1]; y += 1) for (let x = 0; x < size[0]; x += 1) {
    if (frame.x + x >= width || frame.y + y >= height) continue;
    rgba.set(pixels.resolveColor(grid[y]?.[x] ?? '.', palette, remap, markers ?? {}, sourcePalette ?? {}), ((frame.y + y) * width + frame.x + x) * 4);
  }
  return rgba;
}

describe('painting atlas pages', () => {
  it('gives every pixel the colour it had when each was looked up by itself', () => {
    const painter = new PagePainter(palette), warm = painter.paint(8, 4, page, summer);
    expect(warm).toEqual(plain(8, 4, summer));
    expect(painter.repaint(warm, 8, page, summer, winter)).toEqual(plain(8, 4, winter));
    expect(warm).toEqual(plain(8, 4, summer));
    expect(painter.repaint(warm, 8, page, summer, {})).toEqual(warm);
  });

  it('looks each colour of a picture up once in a season', () => {
    const look = vi.spyOn(pixels, 'resolveColor');
    const painter = new PagePainter(palette), warm = painter.paint(8, 4, page, summer);
    painter.repaint(warm, 8, page, summer, winter);
    painter.paint(8, 4, page, summer);
    // Four characters of each picture, at most once in each of the two seasons.
    expect(look.mock.calls.length).toBeGreaterThanOrEqual(4 + 4);
    expect(look.mock.calls.length).toBeLessThanOrEqual(2 * (4 + 4));
    look.mockRestore();
  });

  it('names a character that has no colour', () => {
    expect(() => new PagePainter(palette).paint(8, 4, [{ asset: tree, grid: ['?'], frame: { x: 0, y: 0 } }], summer)).toThrow('Unknown palette character ?');
  });
});
