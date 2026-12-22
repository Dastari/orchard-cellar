import { expect, it } from 'vitest';
import { uiFixed } from '../layout/box.js';
import { UiElement } from './element.js';
import { UiRoot } from './root.js';

/**
 * Middle cost of one run in main-thread processor time, which a busy machine cannot spend for us as it can a
 * wall clock. Linux counts that time in steps of about 1 ms, so every sample times `batch` runs together.
 */
const medianCpuMs = (rounds: number, batch: number, work: () => void): number => Array.from({ length: rounds }, () => {
  const before = process.threadCpuUsage();
  for (let run = 0; run < batch; run++) work();
  const { user, system } = process.threadCpuUsage(before);
  return (user + system) / 1_000 / batch;
}).sort((a, b) => a - b)[Math.floor(rounds / 2)]!;

it('arranges 2,000 nodes under 8ms and a changed leaf under 2ms', () => {
  const root = new UiRoot({ scale: 1 }); root.resize(1200, 1000);
  const leaves: UiElement[] = [];
  for (let row = 0; row < 20; row++) {
    const children = Array.from({ length: 99 }, () => new UiElement({ style: { width: uiFixed(8), height: uiFixed(8) } }));
    leaves.push(...children);
    root.mount(new UiElement({ style: { width: uiFixed(1000), height: uiFixed(40), gap: 2 }, children }));
  }
  // Warm JIT independently from the measured invalidated arrange.
  const invalidateAll = () => { for (const { element } of root.entries()) { element.layoutDirty = true; element.measureDirty = true; } };
  for (let i = 0; i < 12; i++) { invalidateAll(); root.arrange(); }
  let complete = root.arrange(), partial = complete, wide = false;
  const fullMs = medianCpuMs(5, 10, () => { invalidateAll(); complete = root.arrange(); });
  expect(complete.arranged).toBe(2001);
  const partialMs = medianCpuMs(5, 50, () => {
    wide = !wide; leaves[900]!.setStyle({ width: uiFixed(wide ? 10 : 8) }); partial = root.arrange();
  });
  expect(partial.arranged).toBeGreaterThan(0); expect(partial.arranged).toBeLessThan(105);
  console.info(`Kit arrange: 2000 nodes ${fullMs.toFixed(3)}ms; leaf change ${partialMs.toFixed(3)}ms`);
  expect(fullMs).toBeLessThan(8); expect(partialMs).toBeLessThan(2);
});
