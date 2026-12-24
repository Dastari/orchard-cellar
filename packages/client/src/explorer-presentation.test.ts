import { describe, expect, it, vi } from 'vitest';
import { celestialLightingAtCalendar } from '@orchard/engine/celestial-lighting';
import {
  DiscoveryWatch, drawEntranceMarker, drawWhisperArrow, minimapEntrancePoint, nightEyesSky, StandingStill, whisperArrowAlpha,
} from './explorer-presentation.js';

const canvas = () => {
  const fillRect = vi.fn();
  return { fillRect, context: { save() {}, restore() {}, fillRect, fillStyle: '', globalAlpha: 1 } as unknown as CanvasRenderingContext2D };
};

describe('explorer skill presentation', () => {
  it('lifts the night sky for every lighting model and keeps the untrained sky untouched', () => {
    const night = celestialLightingAtCalendar({ continuousDay: 3.5, clockHours: 0, lunarProgress: 0.5, lunarIllumination: 0 });
    expect(nightEyesSky(night, 0)).toBe(night);
    const lifted = nightEyesSky(night, 3);
    for (const channel of ['r', 'g', 'b'] as const) {
      expect(lifted.combined[channel]).toBeGreaterThan(night.combined[channel] + 30);
      expect(lifted.diffuse[channel]).toBeGreaterThan(night.diffuse[channel] + 30);
    }
    expect(lifted.sun).toBe(night.sun);
  });
  it('places near entrances exactly and holds far ones at the edge in their direction', () => {
    const rect = { x: 100, y: 50, width: 80, height: 80 };
    expect(minimapEntrancePoint(rect, 2, 5, -10)).toEqual({ x: 150, y: 70 });
    expect(minimapEntrancePoint(rect, 2, 60, 0)).toEqual({ x: 176, y: 90 });
    const corner = minimapEntrancePoint(rect, 2, 36, 36); expect(corner.x - 140).toBeCloseTo(corner.y - 90); expect(Math.hypot(corner.x - 140, corner.y - 90)).toBeCloseTo(36);
  });
  it('shows the whisper arrow only after a still second', () => {
    const still = new StandingStill();
    expect([still.observe({ x: 1, y: 1 }, 0), still.observe({ x: 1, y: 1 }, 1500), still.observe({ x: 2, y: 1 }, 1600)]).toEqual([0, 1500, 0]);
    expect([0, 1000, 1200, 5000].map(whisperArrowAlpha)).toEqual([0, 0, 0.5, 0.85]);
    const { context, fillRect } = canvas();
    drawWhisperArrow(context, 0, 0, 2, 1, 0, 0);
    expect(fillRect).not.toHaveBeenCalled();
    drawWhisperArrow(context, 10.2, 10.7, 2.3, 3, 4, 0.5);
    expect(fillRect.mock.calls.flat().every(Number.isInteger)).toBe(true);
  });
  it('draws entrance doors on whole pixels', () => {
    const { context, fillRect } = canvas();
    drawEntranceMarker(context, { x: 1.4, y: 2.6 }, 'underground');
    expect(fillRect.mock.calls.flat().every(Number.isInteger)).toBe(true);
  });
  it('announces a discovery once, not the total on connecting or a quest reward', () => {
    const watch = new DiscoveryWatch();
    expect([undefined, 40n, 52n, 52n, 152n, 164n, 188n].map(value => watch.observe(value, [12n, 24n])))
      .toEqual([null, null, 12n, null, null, 12n, 24n]);
  });
});
