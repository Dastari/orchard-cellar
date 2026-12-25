import { expect, it } from 'vitest';
import { drawThrownKnife, knifeAngle } from './thrown-knife.js';

it('leaves the hand and arrives with the tip ahead, and turns in between', () => {
  for (const [velocityX, velocityY] of [[10, 0], [-10, 0], [0, 10], [6, -6]] as const) {
    const way = Math.atan2(velocityY, velocityX), at = (progress: number) => knifeAngle({ velocityX, velocityY, progress, stuck: false });
    for (const end of [0, 1]) { expect(Math.cos(at(end))).toBeCloseTo(Math.cos(way)); expect(Math.sin(at(end))).toBeCloseTo(Math.sin(way)); }
    expect(new Set([.1, .3, .5, .7].map(progress => Math.round(at(progress) * 100))).size).toBeGreaterThan(2);
  }
});
it('stands in the ground with the tip down, and leans back to where it came from', () => {
  for (const velocityX of [-10, 0, 10]) { const angle = knifeAngle({ velocityX, velocityY: 0.001, progress: 1, stuck: true }); expect(Math.sin(angle)).toBeGreaterThan(.7); expect(Math.sign(Math.round(Math.cos(angle) * 10))).toBe(Math.sign(velocityX)); }
});
it('puts the canvas back as it was and draws no light of its own', () => {
  const calls: string[] = [], inks = new Set<string>(); let depth = 0, fill = '#123456';
  const context = { save: () => { depth += 1; }, restore: () => { depth -= 1; }, translate: () => 0, scale: () => 0, rotate: () => 0, getTransform: () => ({}), setTransform: () => 0, fillRect: () => { inks.add(fill); calls.push('rect'); }, get fillStyle() { return fill; }, set fillStyle(value: string) { fill = value; }, globalCompositeOperation: 'source-over' };
  drawThrownKnife(context as unknown as CanvasRenderingContext2D, { x: 10, y: 10, velocityX: 5, velocityY: 0, progress: 1, stuck: true }, 0, 0, 2);
  expect(calls.length).toBeGreaterThan(20); expect(depth).toBe(0); expect(fill).toBe('#123456'); expect(context.globalCompositeOperation).toBe('source-over');
});
