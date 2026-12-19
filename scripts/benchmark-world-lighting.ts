// Run with node --import tsx scripts/benchmark-world-lighting.ts on each revision.
// Native Skia Canvas, one synchronous world pass. Excludes browser presentation.
import { createHash } from 'node:crypto';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { celestialLightingAtCalendar } from '../packages/engine/src/celestial-lighting.js';
import { TileLightmap } from '../packages/engine/src/lighting.js';
import { WorldLightingRenderer } from '../packages/engine/src/world-lighting-renderer.js';
import type { TerrainArray } from '../packages/engine/src/terrain.js';

let uploads = 0, surfaces = 0, resizes = 0;
Object.assign(globalThis, { ImageData, document: { createElement() {
  const canvas = createCanvas(1, 1);
  surfaces++;
  for (const prop of ['width', 'height']) {
    const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(canvas), prop)!;
    Object.defineProperty(canvas, prop, { get: descriptor.get!, set(value) { resizes++; descriptor.set!.call(canvas, value); } });
  }
  const ctx = canvas.getContext('2d'), put = ctx.putImageData.bind(ctx);
  ctx.putImageData = ((...args: Parameters<typeof put>) => { uploads++; put(...args); }) as typeof put;
  return canvas;
} } });
const terrain = { width: 256, height: 256, baseDatum: 0 } as TerrainArray;
const width = 960, height = 540, frames = 120;
const output = createCanvas(width, height).getContext('2d');
const context = output as unknown as CanvasRenderingContext2D;
const tile = createCanvas(128, 32);
tile.getContext('2d').fillStyle = '#b2d281';
tile.getContext('2d').fillRect(0, 1, 128, 28);
const fixed = Array.from({ length: 96 }, (_, i) => ({
  owner: i + 1, worldX: 180 + i % 16 * 54, worldY: 180 + Math.floor(i / 16) * 80,
  baseHeightSubunits: 0, heightSubunits: 8, contact: true,
  footprint: { left: -6, right: 6, top: -4, bottom: 2 },
}));
const calendar = (clockHours: number) => celestialLightingAtCalendar({
  continuousDay: 30, clockHours, lunarProgress: 0.5, lunarIllumination: 1,
});
const crowd = fixed.slice(0, 48).map(caster => ({ ...caster, owner: caster.owner + 300,
  worldX: caster.worldX + 20, worldY: caster.worldY + 20 }));
for (const scenario of ['idle', 'crowd', 'pan', 'dusk', 'torch', 'runs']) {
  const world = new WorldLightingRenderer(terrain), map = new TileLightmap();
  const times: number[] = [], cpu: number[] = [], digest = createHash('sha256');
  const base = calendar(scenario === 'torch' ? 22 : 12);
  let builds = 0, merges = 0, layouts = 0;
  for (let frame = -24; frame < frames; frame++) {
    const x = 128 + (scenario === 'pan' ? frame * 4 : 0);
    // Isolate RGB changes from wall-clock-dependent geometry crossfades.
    const colours = calendar(18 + frame / 60);
    const sky = scenario === 'dusk' ? { ...colours, sun: { ...base.sun, illumination: colours.sun.illumination },
      moon: { ...base.moon, illumination: colours.moon.illumination } } : base;
    const lights = [{ worldX: 480 + (scenario === 'torch' ? frame / 2 : 0), worldY: 320,
      radiusTiles: 7, color: { r: 255, g: 154, b: 64 }, profile: 'flame' as const }];
    const moving = scenario === 'crowd' ? crowd : [{ ...fixed[0]!, owner: 200, worldX: lights[0]!.worldX, worldY: 320 }];
    if (!frame) {
      uploads = surfaces = resizes = 0;
      layouts = world.scene.diagnostics.stampLayouts;
      builds = map.fieldRebuilds; merges = world.scene.diagnostics.rgbMerges;
    }
    output.fillStyle = '#87a172'; output.fillRect(0, 0, width, height);
    const usage = process.threadCpuUsage();
    const start = performance.now();
    map.prepare(terrain, x, 128, 1, width, height, sky.combined, lights, null, 'unified', true);
    world.begin(sky, fixed, moving, map, x, 128, width, height, 1);
    world.compositeGround(context, 1);
    world.compositeFlameGlows(context, lights, 1);
    if (scenario === 'runs') for (let i = 0; i < 96; i++) {
      const left = i % 8 * 120, top = Math.floor(i / 8) * 36;
      const source = world.groundSource({ image: tile as unknown as CanvasImageSource, x: 0, y: 0,
        width: 32 + i % 6 * 16, height: 16 }, x + left, 128 + top, 0);
      context.drawImage(source.image, left, top);
    }
    // Flush deferred drawing each frame before stopping the timer.
    output.getImageData(0, 0, 1, 1);
    if (frame >= 0) {
      times.push(performance.now() - start);
      const { user, system } = process.threadCpuUsage(usage);
      cpu.push((user + system) / 1000);
      if (frame % 20 === 0 || frame === frames - 1) digest.update(output.getImageData(0, 0, width, height).data);
    }
  }
  times.sort((a, b) => a - b);
  cpu.sort((a, b) => a - b);
  const ms = (p: number, samples = times) => +samples[Math.ceil(p * frames) - 1]!.toFixed(3);
  console.log({ scenario, p50: ms(.5), p95: ms(.95), cpu50: ms(.5, cpu), cpu95: ms(.95, cpu), uploads, surfaces, resizes,
    builds: map.fieldRebuilds - builds, merges: world.scene.diagnostics.rgbMerges - merges,
    layouts: Number.isFinite(layouts) ? world.scene.diagnostics.stampLayouts - layouts : 'unavailable',
    pixels: digest.digest('hex').slice(0, 16) });
  world.reset(); map.reset();
}
