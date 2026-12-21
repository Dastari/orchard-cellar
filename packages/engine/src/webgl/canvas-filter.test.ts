import { expect, it } from 'vitest';
import { canvasFilter } from './canvas-filter.js';

function apply(filter: string, rgb: readonly [number, number, number]): number[] {
  const steps = canvasFilter(filter)!; let value = [...rgb] as number[];
  for (let i = 0; i < steps.count; i++) {
    const m = steps.matrices.subarray(i * 9, i * 9 + 9);
    value = [0, 1, 2].map((row) => Math.max(0, Math.min(255, m[row]! * value[0]! + m[3 + row]! * value[1]! + m[6 + row]! * value[2]!)));
  }
  return value.map(Math.round);
}
it('evaluates the painter filters as clamped colour matrices', () => {
  expect(canvasFilter('none')).toBeNull();
  expect(apply('brightness(42%)', [200, 100, 50])).toEqual([84, 42, 21]);
  expect(apply('saturate(0)', [255, 0, 0])).toEqual([54, 54, 54]);
  // Brightness clamps before saturation sees it, as the Canvas chain does.
  expect(apply('brightness(2.15) saturate(0.25)', [200, 200, 200])).toEqual([255, 255, 255]);
  expect(apply('hue-rotate(0deg)', [12, 34, 56])).toEqual([12, 34, 56]);
  expect(apply('grayscale(0.7) sepia(1) hue-rotate(315deg) saturate(3)', [80, 160, 90]).every(Number.isFinite)).toBe(true);
});
it('reuses parsed filters and refuses ones it cannot reproduce', () => {
  expect(canvasFilter('brightness(1.15)')).toBe(canvasFilter('brightness(1.15)'));
  for (const filter of ['blur(2px)', 'brightness(1) blur(1px)', 'url(#x)', 'opacity(0.5)']) expect(() => canvasFilter(filter)).toThrow('webgl_unsupported_filter');
});
