import { describe, expect, it } from 'vitest';
import { renderOperationCounters } from '@orchard/ui';
import { celestialLightingAtCalendar } from './celestial-lighting.js';
import { DirectionalShadowCache, type DirectionalCaster } from './directional-shadows.js';
import { CelestialReceiverScene } from './receiver-lighting.js';

const MIB = 1024 * 1024, WINDOW = [0, 0, 208, 128] as const, STEP = 4;
const morning = celestialLightingAtCalendar({ continuousDay: 1.125, clockHours: 9, lunarProgress: .5, lunarIllumination: .9 });
/** Outlines that are all different, like the houses, trees and stalls round a square. */
const crowd = (count: number): DirectionalCaster[] => Array.from({ length: count }, (_, nth) => {
  const width = 40 + nth % 7 * 8, height = 56 + nth % 5 * 12, opaque = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (Math.abs(x - width / 2) < (y + 6 + nth % 11) / height * width / 2) opaque[y * width + x] = 1;
  return { owner: nth, worldX: nth * 97 % 832, worldY: 64 + nth * 61 % 480, baseHeightSubunits: 0, heightSubunits: Math.round(height / 4), contact: true,
    footprint: { left: -8, top: -6, right: 8, bottom: 2 }, silhouette: { width, height, opaque, anchorX: width / 2, anchorY: height } };
});
/** What every level of the ground looks like, one after the other. */
const levels = (scene: CelestialReceiverScene, casters: readonly DirectionalCaster[], heights: readonly number[]): number[][] => {
  scene.prepareSplit(morning, casters, [], 1);
  return heights.map((height) => [...scene.rasterizeCached(1, ...WINDOW, height, STEP).pixels]);
};

describe('a view with more shadows than their limit', () => {
  it('lights a crowded square that needs more than the 8 MiB of kept shapes', () => {
    const cache = new DirectionalShadowCache(), casters = crowd(75), before = renderOperationCounters.shadowLevelsGivenWay;
    const lit = levels(new CelestialReceiverScene(4, cache), casters, [0, 2]);
    // 1280 x 720 at the usual zoom needs up to 19.5 MiB by the fountain; the light went out there at 8.
    expect(cache.budgetBytes).toBe(8 * MIB); expect(cache.bytes).toBeGreaterThan(12 * MIB); expect(cache.bytes).toBeLessThan(30 * MIB);
    expect(renderOperationCounters.shadowLevelsGivenWay).toBe(before);
    expect(new Set(lit[0]).size).toBeGreaterThan(8); expect(lit[1]).not.toEqual(lit[0]);
  });
  it('lets a level give way above the limit, and draws the same light', () => {
    const casters = crowd(12), heights = [0, 2, 4, 6, 8], before = renderOperationCounters.shadowLevelsGivenWay;
    const plenty = levels(new CelestialReceiverScene(4), casters, heights); expect(renderOperationCounters.shadowLevelsGivenWay).toBe(before);
    const tight = levels(new CelestialReceiverScene(4, new DirectionalShadowCache(MIB / 2)), casters, heights);
    expect(renderOperationCounters.shadowLevelsGivenWay).toBeGreaterThan(before); expect(tight).toEqual(plenty);
  });
  it('gives up only when a single level is above the limit, with a reason the game knows', () => {
    expect(() => levels(new CelestialReceiverScene(4, new DirectionalShadowCache(MIB / 4)), crowd(40), [0])).toThrow(/^directional_receiver_plane_budget_exceeded$/u);
  });
});
