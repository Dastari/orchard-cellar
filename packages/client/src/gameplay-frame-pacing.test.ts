import { describe, expect, it, vi } from 'vitest';
import { RenderMetrics } from '@orchard/engine/metrics';
import { GameplayFramePacing } from './gameplay-frame-pacing.js';

describe('F3 gameplay pacing', () => {
  it('counts only submitted frames, skips duplicate callbacks and exposes long intervals', () => {
    const metrics = new RenderMetrics(), pacing = new GameplayFramePacing(metrics);
    pacing.enabled = true;
    for (const time of [0, 16, 32, 32, 48, 64, 150]) {
      metrics.recordRafTimestamp(time);
      if (time !== 16 && time !== 48) metrics.record(2, 10);
    }
    expect(pacing.lines(200, () => [])).toEqual(['FPS 20.0  P95 86.0MS  OVER 50MS 1/3']);
    pacing.reset();
    metrics.recordRafTimestamp(5000);
    metrics.record(1, 10);
    expect(pacing.lines(5001, () => [])).toEqual(['SAMPLING FPS']);
  });

  it('limits diagnostic collection to four updates per second and disconnects on close', () => {
    const metrics = new RenderMetrics(), pacing = new GameplayFramePacing(metrics);
    const stop = vi.fn(), observe = vi.spyOn(metrics, 'observeFrames').mockReturnValue(stop);
    const details = vi.fn(() => ['lighting']);
    expect(pacing.lines(0, details)).toEqual([]);
    pacing.enabled = true;
    pacing.enabled = true;
    for (let t = 0; t < 1000; t += 10) expect(pacing.lines(t, details)).toContain('lighting');
    expect(details).toHaveBeenCalledTimes(4);
    expect(observe).toHaveBeenCalledTimes(1);
    pacing.enabled = false;
    expect(pacing.lines(1000, details)).toEqual([]);
    expect(stop).toHaveBeenCalledOnce();
  });
});
