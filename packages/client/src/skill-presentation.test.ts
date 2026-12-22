import { describe, expect, it, vi } from 'vitest';
import { drawSkillGlint, PerfectGuardWatch, powerSwingGlintSize } from './skill-presentation.js';

describe('skill presentation', () => {
  it('shows the sword glint only while Power Swing is learned and ready, with a flash as it becomes ready', () => {
    expect(powerSwingGlintSize(false, 0n, 100n)).toBeNull();
    expect(powerSwingGlintSize(true, 71n, 100n)).toBeNull();
    expect(powerSwingGlintSize(true, 70n, 100n)).toBe(4);
    expect(powerSwingGlintSize(true, 0n, 100n)).toBeLessThan(3);
  });
  it('announces a perfect guard once and never one from before connecting', () => {
    const watch = new PerfectGuardWatch();
    expect([50n, 50n, 80n, 80n, undefined, 90n].map((tick) => watch.observe(tick))).toEqual([false, false, true, false, false, true]);
  });
  it('draws the glint on whole pixels', () => {
    const fillRect = vi.fn();
    drawSkillGlint({ save() {}, restore() {}, fillRect, fillStyle: '' } as unknown as CanvasRenderingContext2D, 10.4, 20.6, 2.2, 1, '#fff');
    expect(fillRect.mock.calls.flat().every(Number.isInteger)).toBe(true);
  });
});
