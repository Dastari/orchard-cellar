import { expect, it, vi, afterEach } from 'vitest';
import { TileLightmap } from '../packages/engine/src/lighting.js';
import type { TerrainArray } from '../packages/engine/src/terrain.js';

afterEach(() => {
  vi.unstubAllGlobals();
});
// CPU preparation only. Canvas upload, GPU composition and asset lookup excluded.
it.each(['stationary', 'moving'])('prepares dynamic light fields with a %s camera', (mode) => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ putImageData() {} }) }) });
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  );
  const terrain = { width: 512, height: 512 } as TerrainArray;
  const map = new TileLightmap();
  const lights = Array.from({ length: 24 }, (_, i) => ({
    worldX: 400 + (i % 6) * 100,
    worldY: 160 + Math.floor(i / 6) * 110,
    radiusTiles: 6,
    elevationLayer: 0,
    color: { r: 250, g: 120, b: 50 },
  }));
  const times: number[] = [];
  for (let i = 0; i < 110; i++) {
    const x = 128 + (mode === 'moving' ? i * 2 : 0);
    const t = performance.now();
    map.prepare(terrain, x, 64, 1, 960, 540, { r: 0, g: 0, b: 0 }, lights, null, 'unified', true);
    if (i >= 10) times.push(performance.now() - t);
  }
  expect(map.sampleReceiverLight(400, 160, 0).r).toBeGreaterThan(0);
  if (mode === 'moving') expect(map.fieldRebuilds).toBeGreaterThan(1);
  else expect(map.fieldRebuilds).toBe(1);
  times.sort((a, b) => a - b);
  if (process.env.ORCHARD_VILLAGE_BENCH === '1')
    console.log(
      JSON.stringify({
        lightmap: mode,
        p50Ms: times[49],
        p95Ms: times[94],
        rebuildsIncludingWarmup: map.fieldRebuilds,
      }),
    );
});
