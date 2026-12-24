import { describe, expect, it } from 'vitest';
import { outlineReader, pictureOutline } from './picture-outline.js';

/** A picture of 3 x 2 tiles with 32 pixels each. */
const WIDTH = 96, HEIGHT = 64;
const paint = (closed: (x: number, y: number) => boolean): Uint8ClampedArray => Uint8ClampedArray.from({ length: WIDTH * HEIGHT * 4 }, (_, at) => (at % 4 === 3 ? closed((at >> 2) % WIDTH, Math.floor((at >> 2) / WIDTH)) ? 255 : 0 : 9));

describe('outline of a painted picture', () => {
  it('tells for every quarter tile whether at least half of it is closed', () => {
    const inside = (x: number, y: number): boolean => (x - 50) ** 2 + (y - 30) ** 2 < 26 ** 2, read = outlineReader(pictureOutline(paint(inside), WIDTH, HEIGHT, 32), 3, 2)!;
    for (let y = 0; y < 8; y += 1) for (let x = 0; x < 12; x += 1) {
      let closed = 0;
      for (let j = 0; j < 8; j += 1) for (let i = 0; i < 8; i += 1) if (inside(x * 8 + i, y * 8 + j)) closed += 1;
      expect(read(x, y), `${x},${y}`).toBe(closed >= 32);
    }
    expect([read(-1, 0), read(12, 0), read(0, 8)]).toEqual([false, false, false]);
  });
  it('needs none for a picture without gaps, and two bytes a tile for any other', () => {
    expect(pictureOutline(paint(() => true), WIDTH, HEIGHT, 32)).toBeUndefined();
    expect(pictureOutline(paint(x => x > 0), WIDTH, HEIGHT, 32)).toBeUndefined();
    expect(pictureOutline(paint(() => false), WIDTH, HEIGHT, 32)).toBe('A'.repeat(16));
  });
  it('is not read when it belongs to a picture of another size, or is damaged', () => {
    const outline = pictureOutline(paint(x => x < 40), WIDTH, HEIGHT, 32)!;
    expect(outlineReader(outline, 3, 2)).not.toBeNull();
    for (const [text, columns] of [[outline, 4], [undefined, 3], [outline.slice(1), 3], [`${outline.slice(1)}!`, 3]] as const) expect(outlineReader(text, columns, 2)).toBeNull();
  });
});
