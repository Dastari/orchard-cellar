import { afterEach, describe, expect, it, vi } from 'vitest';
import { TERRAIN_ELEVATION_LIMIT } from '@orchard/sim/terrain-elevation';
import { TileLightmap } from './lighting.js';
import { litHouseLights } from './window-lights.js';
import type { TerrainArray } from './terrain.js';

afterEach(() => vi.unstubAllGlobals());
describe('receiver local RGB fields', () => {
  it('keeps moving camera buffers stable and clears the final light exactly once', () => {
    const upload = vi.fn();
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ putImageData: upload }) }) });
    vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
    const terrain = { width: 128, height: 128 } as TerrainArray;
    const map = new TileLightmap();
    const light = { worldX: 160, worldY: 160, radiusTiles: 5, color: { r: 255, g: 100, b: 50 } };
    const move = (offset: number, lit: boolean) => map.prepare(terrain, 96 + offset, 96 + offset, 2, 256, 264,
      { r: 0, g: 0, b: 0 }, lit ? [light] : [], null, 'unified', true);
    for (let i = 0; i < 32; i++) move(i, true);
    expect(map.fieldRebuilds).toBe(1); // 64 px scrolling guard band avoids rebuilds within one snap.
    move(32, true); // Crossing x=128 (next 64 px snap) rebuilds once.
    expect(map.fieldRebuilds).toBe(2);
    expect(upload).not.toHaveBeenCalled(); // Receiver-only frames never consume the legacy overlay.
    expect(map.sampleReceiverLight(160, 160, 0).r).toBeGreaterThan(200);
    move(32, false);
    const revision = map.receiverRevision;
    for (let i = 33; i < 80; i++) move(i, false);
    expect(map.receiverRevision).toBe(revision);
    expect(map.sampleReceiverLight(160, 160, 0).r).toBe(0);
    move(48, true);
    expect(map.sampleReceiverLight(160, 160, 0).r).toBeGreaterThan(200);
  });

  it('keeps planes and face colours separate and drops stale fields on resize/reset', () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ putImageData: vi.fn() }) }) });
    vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
    const terrain = { width: 16, height: 16 } as TerrainArray;
    const map = new TileLightmap();
    const lights = [
      { worldX: 48, worldY: 48, receiverDirectionWorldY: 64, radiusTiles: 6, color: { r: 250, g: 100, b: 10 }, elevationLayer: 0 },
      { worldX: 48, worldY: 48, receiverDirectionWorldY: 64, radiusTiles: 6, color: { r: 10, g: 80, b: 240 }, elevationLayer: 1 },
    ];
    map.prepare(terrain, 0, 0, 1, 128, 128, { r: 0, g: 0, b: 0 }, lights, null, 'unified', true);
    const ground = map.sampleReceiverLight(48, 48, 0), upper = map.sampleReceiverLight(48, 48, 1);
    expect(ground.r).toBeGreaterThan(200); expect(ground.b).toBeLessThan(20);
    expect(upper.b).toBeGreaterThan(200); expect(upper.r).toBeLessThan(20);
    const face = map.sampleReceiverLight(48, 48, 0, 'south');
    expect(face.r).toBeGreaterThan(face.b * 10);
    expect(map.sampleReceiverLight(48, 48, 2)).toEqual({ r: 0, g: 0, b: 0 });
    map.prepare(terrain, 0, 0, 1, 192, 192, { r: 0, g: 0, b: 0 }, [lights[0]!], null, 'unified', true);
    expect(map.sampleReceiverLight(48, 48, 1)).toEqual({ r: 0, g: 0, b: 0 });
    map.reset();
    expect(map.sampleReceiverLight(48, 48, 0)).toEqual({ r: 0, g: 0, b: 0 });
  });
  it('lights a lamp on every step of a mountain', () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ putImageData: vi.fn() }) }) });
    vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
    const map = new TileLightmap(), levels = Array.from({ length: TERRAIN_ELEVATION_LIMIT + 1 }, (_, level) => level);
    const lamps = levels.map((elevationLayer) => ({ worldX: 48 + elevationLayer * 8, worldY: 48, radiusTiles: 4, color: { r: 250, g: 120, b: 30 }, elevationLayer }));
    map.prepare({ width: 16, height: 16 } as TerrainArray, 0, 0, 1, 256, 128, { r: 0, g: 0, b: 0 }, lamps, null, 'unified', true);
    for (const level of levels) expect(map.sampleReceiverLight(48 + level * 8, 48, level).r).toBeGreaterThan(200);
  });

  it('lights a tile-aligned self-lit building and Ada’s workshop clearly on their own front face without a street lamp', () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ putImageData: vi.fn() }) }) });
    vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
    const terrain = { width: 32, height: 32 } as TerrainArray;
    const footX = 10 * 16 + 8, footY = 11 * 16;
    const smithyMap = new TileLightmap();
    smithyMap.prepare(terrain, 0, 0, 1, 320, 320, { r: 20, g: 20, b: 32 }, [{
      worldX: footX, worldY: footY - 18, receiverDirectionWorldY: footY, radiusTiles: 6,
      color: { r: 255, g: 160, b: 80 }, strengthPerMille: 1000, intensityPerMille: 2400, profile: 'flame',
    }], null, 'unified', true);
    // Half-texel bilinear sampling at the building's own foot must not cut its self-light in half,
    // while a south-facing receiver one tile further south stays dark from behind.
    expect(smithyMap.sampleReceiverLight(footX, footY, 0, 'south').r).toBeGreaterThanOrEqual(240);
    expect(smithyMap.sampleReceiverLight(footX, footY + 16, 0, 'south').r).toBe(0);

    const workshopMap = new TileLightmap();
    workshopMap.prepare(terrain, 0, 0, 1, 320, 320, { r: 20, g: 20, b: 32 },
      litHouseLights('building_willow_workshop', footX, footY, 18.5), null, 'unified', true);
    expect(workshopMap.sampleReceiverLight(footX, footY, 0, 'south').r).toBeGreaterThan(200);
    expect(workshopMap.sampleReceiverLight(footX + 36, footY + 16, 0, 'flat').r).toBeGreaterThan(200);
  });

  it('lights a standing thing by the light around its foot, not by its foot alone (BUG-248)', () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ putImageData: vi.fn() }) }) });
    vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
    const lamp = { worldX: 160, worldY: 160, radiusTiles: 8, color: { r: 200, g: 160, b: 100 }, strengthPerMille: 1000, intensityPerMille: 3000 };
    const map = new TileLightmap();
    map.prepare({ width: 32, height: 32 } as TerrainArray, 0, 0, 1, 400, 400, { r: 0, g: 0, b: 0 }, [lamp], null, 'unified', true);
    const foot = (x: number, y: number) => map.sampleReceiverLight(x, y, 0, 'south').r;
    const thing = (x: number, y: number) => map.sampleStandingLightInto({ r: 0, g: 0, b: 0 }, x, y, 0).r;
    const ground = (x: number, y: number) => map.sampleReceiverLight(x, y, 0).r;
    // South of a lamp the side to the viewer has nothing of it, but the ground there is lit: no longer black, and not bright either.
    expect(ground(160, 184)).toBeGreaterThan(150);
    expect(foot(160, 184)).toBe(0);
    expect(thing(160, 184)).toBeGreaterThan(40);
    expect(thing(160, 184)).toBeLessThan(ground(160, 184) / 2);
    // Before the lamp it stays nearly as bright as it was.
    expect(thing(160, 136)).toBeGreaterThanOrEqual(foot(160, 136) * 0.75);
    // From things before the lamp to things behind it there is no more jump from all to nothing.
    const steps = (light: (x: number, y: number) => number) => Math.max(...[140, 148, 156, 164, 172, 180].map((y) => Math.abs(light(196, y) - light(196, y + 8))));
    expect(steps(thing)).toBeLessThan(steps(foot));
    // Where there is no light there is none to take.
    expect(ground(160, 368)).toBe(0);
    expect(thing(160, 368)).toBe(0);
    expect(map.sampleStandingLightInto({ r: 9, g: 9, b: 9 }, 160, 160, 3)).toEqual({ r: 0, g: 0, b: 0 });
    expect(map.sampleStandingLightInto({ r: 9, g: 9, b: 9 }, -400, 160, 0)).toEqual({ r: 0, g: 0, b: 0 });
  });
});
