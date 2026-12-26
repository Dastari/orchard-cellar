import { describe, expect, it } from 'vitest';
import { renderOperationCounters } from '@orchard/ui';
import { celestialLightingAtCalendar } from './celestial-lighting.js';
import { ACTIVE_MASK_BUDGETS, DirectionalShadowCache, sampleDirectionalMask, type DirectionalCaster } from './directional-shadows.js';
import { contactCoverage } from './receiver-coverage.js';
import { CelestialReceiverScene, resolveReceiverLight } from './receiver-lighting.js';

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
    const cache = new DirectionalShadowCache(), casters = crowd(150), before = renderOperationCounters.shadowLevelsGivenWay;
    const lit = levels(new CelestialReceiverScene(4, cache), casters, [0, 2]);
    // 1280 x 720 at the usual zoom needs up to 19.5 MiB by the fountain; the light went out there at 8.
    expect(cache.budgetBytes).toBe(8 * MIB); expect(cache.bytes).toBeGreaterThan(12 * MIB); expect(cache.bytes).toBeLessThan(30 * MIB);
    expect(renderOperationCounters.shadowLevelsGivenWay).toBe(before);
    expect(new Set(lit[0]).size).toBeGreaterThan(8); expect(lit[1]).not.toEqual(lit[0]);
  });
  it('lets a level give way above the limit, and draws the same light', () => {
    const casters = crowd(24), heights = [0, 2, 4, 6, 8], before = renderOperationCounters.shadowLevelsGivenWay;
    const plenty = levels(new CelestialReceiverScene(4), casters, heights); expect(renderOperationCounters.shadowLevelsGivenWay).toBe(before);
    const tight = levels(new CelestialReceiverScene(4, new DirectionalShadowCache(MIB / 2)), casters, heights);
    expect(renderOperationCounters.shadowLevelsGivenWay).toBeGreaterThan(before); expect(tight).toEqual(plenty);
  });
  it('leaves out the shadows of the lowest things when a single level is above the limit, and never the light', () => {
    const casters = crowd(40), cache = new DirectionalShadowCache(MIB / 4), scene = new CelestialReceiverScene(4, cache), tight = levels(scene, casters, [0])[0]!;
    const { shadowsLeftOut } = scene.diagnostics; expect(shadowsLeftOut).toBeGreaterThan(0); expect(shadowsLeftOut).toBeLessThan(casters.length);
    expect(scene.retainedMaskBytes - cache.bytes).toBeLessThanOrEqual(cache.budgetBytes * ACTIVE_MASK_BUDGETS);
    // What is left is the light of the highest things alone; the soft contact at the feet of the others stays.
    const kept = [...casters].sort((a, b) => a.heightSubunits - b.heightSubunits).slice(shadowsLeftOut);
    const alone = levels(new CelestialReceiverScene(4), casters.map((caster) => kept.includes(caster) ? caster : { ...caster, silhouette: { width: 1, height: 1, opaque: new Uint8Array(1), anchorX: 0, anchorY: 0 } }), [0])[0]!;
    expect(tight).toEqual(alone);
    scene.prepareSplit(morning, casters, [], 1); expect([...scene.rasterizeCached(1, ...WINDOW, 0, STEP).pixels]).toEqual(tight);
  });
});

describe('a sun or moon that cannot be seen', () => {
  const at = (clockHours: number, lunarProgress: number, day = 1) => celestialLightingAtCalendar({ continuousDay: day + clockHours / 24, clockHours, lunarProgress,
    lunarIllumination: (1 + Math.cos(lunarProgress * 2 * Math.PI)) / 2 });
  it('needs no shapes for the moon by day or for a sun that has hardly risen, and one set for each that lights the ground', () => {
    const casters = crowd(6);
    // Half moon high in the morning sky; full moon still up at sunrise; the short time in summer when both light the ground.
    for (const [hour, moon, day, lights] of [[9, .25, 1, 1], [5.45, 0, 1, 0], [0, 0, 1, 1], [20.55, 0, 4, 2]] as const) {
      const cache = new DirectionalShadowCache(), scene = new CelestialReceiverScene(4, cache), sky = at(hour, moon, day);
      scene.prepareSplit(sky, casters, [], 1); scene.rasterizeCached(1, ...WINDOW, 0, STEP);
      expect(sky.moon.intensity, `moon at ${hour}`).toBeGreaterThan(0); expect(cache.builds, `at ${hour}`).toBe(casters.length * lights);
    }
  });
  it('gives exactly the light that both sets of shadows give, through a whole day and both twilights', () => {
    const casters = crowd(5), both = new DirectionalShadowCache();
    for (const moon of [0, .25, .75]) for (const hour of [0, 4.9, 5.1, 5.3, 5.5, 5.7, 7, 9, 12, 17, 19.3, 19.5, 19.6, 20, 20.2, 23]) {
      const sky = at(hour, moon), scene = new CelestialReceiverScene(4); scene.prepareSplit(sky, casters, [], 1);
      for (let y = 20; y < 420; y += 57) for (let x = 10; x < 420; x += 41) for (const receiver of ['flat', 'south', 'omni'] as const) {
        const dark = (source: typeof sky.sun) => Math.max(0, ...casters.map((caster) => { const mask = both.get(caster, source, 0, 4); return mask === null ? 0 : sampleDirectionalMask(mask, caster, x, y); }));
        const contact = receiver === 'flat' ? Math.max(0, ...casters.map((caster) => contactCoverage(caster, x, y, 0))) : 0, local = { r: 0, g: 0, b: 0 };
        expect(scene.sampleCombinedAt(x, y, 0, receiver, undefined, local)).toEqual(resolveReceiverLight(sky, receiver, 1 - dark(sky.sun), 1 - dark(sky.moon), local, contact).combined);
      }
    }
  });
  it('brings the shadows of a rising sun and a rising moon in without a jump', () => {
    for (const [from, to] of [[5.5, 5.8], [19.4, 19.7]] as const) {
      let now = 0, last: number[] | null = null, worst = 0;
      const scene = new CelestialReceiverScene(4, undefined, undefined, { budgetMs: 0, fadeMs: 600, fadeSteps: 8, clock: () => now }), casters = crowd(4);
      // Pictures 100 ms apart on a day of 46 minutes, the fastest day there is.
      for (let hour = from; hour < to; hour += 24 / (46 * 60 * 10)) {
        now += 100; scene.prepareSplit(at(hour, 0), casters, [], 1);
        const pixels = [...scene.rasterizeCached(1, 0, 0, 52, 32, 0, STEP).pixels];
        if (last !== null) for (let i = 0; i < pixels.length; i++) worst = Math.max(worst, Math.abs(pixels[i]! - last[i]!));
        last = pixels;
      }
      expect(scene.diagnostics.geometrySwaps).toBeGreaterThan(1); expect(worst, `from ${from}`).toBeLessThanOrEqual(24);
    }
  });
});
