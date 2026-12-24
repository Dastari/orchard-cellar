import { describe, expect, it } from 'vitest';
import { halveMiniature, layMiniature, MINIATURE_HEAD, MINIATURE_HEIGHT, MINIATURE_WIDTH, paintFarmMiniature, shrinkForMiniature, type MiniaturePicture } from './farm-miniature-pixels.js';

/** A block of one colour, `width` by `height` native tiles, standing on its anchor. */
function block(width: number, height: number, colour: readonly [number, number, number], density = 1) {
  const w = width * 16 * density, h = height * 16 * density, rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([...colour, 255], i);
  return { width: w, height: h, density, anchorX: width * 8, anchorY: height * 16, rgba };
}
const solid = ({ width, height, rgba }: MiniaturePicture) => { let left = width, right = -1, bottom = -1; for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (rgba[(y * width + x) * 4 + 3] === 255) { left = Math.min(left, x); right = Math.max(right, x); bottom = y; } return { left, right, bottom }; };

describe('one drawing made small', () => {
  it('has only solid, clear and shadow pixels, so it stays sharp', () => {
    const { rgba } = shrinkForMiniature(block(5, 4, [180, 90, 40]), 'building', 3);
    expect([...new Set(rgba.filter((_, i) => i % 4 === 3))].sort((a, b) => a - b)).toEqual([0, 100, 255]);
  });
  it('stands with its foot on the anchor, a little larger than true and with a dark edge', () => {
    const picture = shrinkForMiniature(block(4, 4, [180, 90, 40]), 'building', 3), { left, right, bottom } = solid(picture);
    expect(right - left + 1).toBeGreaterThanOrEqual(4 * 3 * 1.4);
    expect(bottom + picture.top).toBeGreaterThanOrEqual(-1);
    expect(bottom + picture.top).toBeLessThanOrEqual(1);
    const o = (Math.floor(-picture.top / 2) * picture.width + left) * 4;
    expect(picture.rgba[o]!).toBeLessThan(90);
  });
  it('is the same from native and from redrawn pixels of the same drawing', () => {
    expect(shrinkForMiniature(block(2, 2, [80, 160, 60], 2), 'thing', 3)).toEqual(shrinkForMiniature(block(2, 2, [80, 160, 60]), 'thing', 3));
  });
  it('lets baked ground shadows go', () => {
    const source = block(1, 1, [0, 0, 0]); for (let i = 3; i < source.rgba.length; i += 4) source.rgba[i] = 90;
    expect(shrinkForMiniature(source, 'thing', 3).rgba.every(value => value === 0)).toBe(true);
  });
});
describe('the whole farm', () => {
  const alpha = (rgba: Uint8ClampedArray, x: number, y: number) => rgba[((y + MINIATURE_HEAD) * MINIATURE_WIDTH + x) * 4 + 3];
  it('leaves the ground clear except for soil and the path from the gate', () => {
    const rgba = paintFarmMiniature(new Set([20 * 32 + 3]), []);
    expect(rgba).toHaveLength(MINIATURE_WIDTH * MINIATURE_HEIGHT * 4);
    expect(alpha(rgba, 3 * 3 + 1, 20 * 3 + 1)).toBe(255);
    expect(alpha(rgba, 30, 30)).toBe(0);
    for (const y of [28 * 3, 95, 96, 127]) expect(alpha(rgba, 49, y)).toBe(255);
    expect(alpha(rgba, 40, 110)).toBe(0);
  });
  it('cuts what reaches over its edge and keeps one shadow where two fall together', () => {
    const picture = shrinkForMiniature(block(6, 6, [180, 90, 40]), 'building', 3);
    expect(() => paintFarmMiniature(new Set(), [{ picture, x: 0, y: 0 }, { picture, x: 31, y: 31 }])).not.toThrow();
    const target = new Uint8ClampedArray(4), shadow = { width: 1, height: 1, left: 0, top: 0, rgba: new Uint8ClampedArray([0, 0, 0, 100]) };
    layMiniature(target, 1, 1, shadow, 0, 0); layMiniature(target, 1, 1, shadow, 0, 0);
    expect(target[3]).toBe(100);
  });
  it('halves without half-clear edges', () => {
    const rgba = new Uint8ClampedArray(4 * 2 * 4); rgba.set([100, 50, 20, 255], 0); rgba.set([60, 50, 20, 255], 4); rgba.set([9, 9, 9, 255], 8);
    expect([...halveMiniature(rgba, 4, 2)]).toEqual([80, 50, 20, 255, 0, 0, 0, 0]);
  });
});
