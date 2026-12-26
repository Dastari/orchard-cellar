import { expect, it } from 'vitest';
import { drawFlyingDart, isFlyingDart } from './flying-dart.js';

function drawn(kind: string, progress = .5) {
  const calls: string[] = [], at: number[][] = []; let depth = 0, fill = '#123456', turned = 0;
  const context = { save: () => { depth += 1; }, restore: () => { depth -= 1; }, translate: (x: number, y: number) => { at.push([x, y]); }, scale: () => 0, rotate: (angle: number) => { turned = angle; }, getTransform: () => ({}), setTransform: () => 0,
    fillRect: (...cell: number[]) => { calls.push(`${cell.join(',')} ${fill}`); }, get fillStyle() { return fill; }, set fillStyle(value: string) { fill = value; }, globalCompositeOperation: 'source-over', globalAlpha: 1 };
  drawFlyingDart(context as unknown as CanvasRenderingContext2D, { kind, x: 10, y: 40, velocityX: 0, velocityY: 5, progress }, 0, 0, 2);
  return { calls, at: at[0], depth, fill, turned };
}
it('has a tail of its own for each dart, flies tip first and leaves the canvas as it was', () => {
  const cells = (kind: string) => drawn(kind).calls.map(call => call.split(' ')[0]).join(' ');
  expect(new Set(['dart_plain', 'dart_sleep', 'dart_poison'].map(cells)).size).toBe(3);
  const one = drawn('dart_sleep'); expect(one.calls.length).toBeGreaterThan(30); expect(one.depth).toBe(0); expect(one.fill).toBe('#123456'); expect(one.turned).toBeCloseTo(Math.PI / 2);
  expect(drawn('dart_sleep', 0).at![1]!).toBeLessThan(drawn('dart_sleep', 1).at![1]!);
});
it('draws the waxed dart as a plain one', () => { expect(isFlyingDart('dart_waxed')).toBe(true); expect(drawn('dart_waxed').calls).toEqual(drawn('dart_plain').calls); });
it('draws nothing it does not know', () => { expect(isFlyingDart('arrow')).toBe(false); expect(drawn('arrow').calls).toEqual([]); });
