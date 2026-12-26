import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCanvas, ImageData as NapiImageData, type Canvas } from '@napi-rs/canvas';
import { BasicObjectLight } from './basic-object-light.js';
import { drawOverworldArrow, drawOverworldStone, type OverworldArt } from './overworld-art.js';
import { ReceiverFrameCache, withWorldReceiverLight } from './receiver-frame-source.js';
import { WebGLCanvasAdapter, type CanvasSink } from './webgl/canvas-adapter.js';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from './webgl/hooks.js';
import type { WebGLWorldPassBackend } from './webgl/world-pass-webgl.js';
import type { AssetFrameSource } from '@orchard/ui';

function arrowArt(): OverworldArt {
  const sprite = createCanvas(16, 16);
  const ctx = sprite.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(4, 7, 8, 2);
  return {
    itemArrow: {
      image: sprite as unknown as HTMLImageElement,
      anchor: [8, 8],
      metadata: {
        animations: {
          base: [{ x: 0, y: 0, width: 16, height: 16 }],
        },
      },
    },
  } as unknown as OverworldArt;
}

function maxRgb(canvas: Canvas): number {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let peak = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! === 0) continue;
    peak = Math.max(peak, data[i]!, data[i + 1]!, data[i + 2]!);
  }
  return peak;
}

afterEach(() => vi.unstubAllGlobals());

describe('projectile night and receiver lighting (BUG-220)', () => {
  it('darkens flying, stuck and landed arrows and sling stones under dynamic night light, while lighting them in lamp light and preserving daylight', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    vi.stubGlobal('ImageData', NapiImageData);
    const cache = new ReceiverFrameCache();
    const art = arrowArt();
    const night = { r: 18, g: 24, b: 42 };
    const lamp = { r: 235, g: 170, b: 96 };
    const day = { r: 255, g: 255, b: 255 };

    for (const hit of [false, true]) {
      const noLightCanvas = createCanvas(48, 48);
      const dayCanvas = createCanvas(48, 48);
      const nightCanvas = createCanvas(48, 48);
      const lampCanvas = createCanvas(48, 48);
      const emissiveCanvas = createCanvas(48, 48);

      const noLightCtx = noLightCanvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      const dayCtx = dayCanvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      const nightCtx = nightCanvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      const lampCtx = lampCanvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      const emissiveCtx = emissiveCanvas.getContext('2d') as unknown as CanvasRenderingContext2D;
      for (const c of [noLightCtx, dayCtx, nightCtx, lampCtx, emissiveCtx]) c.imageSmoothingEnabled = false;

      drawOverworldArrow(noLightCtx, art, 12, 12, 10, 0, 0, 0, 2, hit);
      withWorldReceiverLight(dayCtx, cache, day, () =>
        drawOverworldArrow(dayCtx, art, 12, 12, 10, 0, 0, 0, 2, hit));
      withWorldReceiverLight(nightCtx, cache, night, () =>
        drawOverworldArrow(nightCtx, art, 12, 12, 10, 0, 0, 0, 2, hit));
      withWorldReceiverLight(lampCtx, cache, lamp, () =>
        drawOverworldArrow(lampCtx, art, 12, 12, 10, 0, 0, 0, 2, hit));
      withWorldReceiverLight(emissiveCtx, cache, night, () =>
        drawOverworldArrow(emissiveCtx, art, 12, 12, 10, 0, 0, 0, 2, hit, true));

      // By day and with no lighting, arrows look identical.
      expect([...dayCanvas.getContext('2d').getImageData(0, 0, 48, 48).data])
        .toEqual([...noLightCanvas.getContext('2d').getImageData(0, 0, 48, 48).data]);
      // In pitch night without a lamp, no channel exceeds the night receiver light.
      expect(maxRgb(nightCanvas)).toBeGreaterThan(0);
      expect(maxRgb(nightCanvas)).toBeLessThanOrEqual(night.b);
      // In a lamp pool, the arrow brightens warmly to match the lamp light.
      expect(maxRgb(lampCanvas)).toBeGreaterThan(180);
      expect(maxRgb(lampCanvas)).toBeLessThanOrEqual(lamp.r);
      // Only an emissive arrow keeps full brightness at night.
      expect(maxRgb(emissiveCanvas)).toBeGreaterThan(240);
    }

    // Sling stones follow the exact same receiver lighting rules.
    const stoneNoLight = createCanvas(32, 32);
    const stoneDay = createCanvas(32, 32);
    const stoneNight = createCanvas(32, 32);
    const stoneLamp = createCanvas(32, 32);
    drawOverworldStone(stoneNoLight.getContext('2d') as unknown as CanvasRenderingContext2D, 8, 8, 0, 0, 2);
    withWorldReceiverLight(stoneDay.getContext('2d') as unknown as CanvasRenderingContext2D, cache, day, () =>
      drawOverworldStone(stoneDay.getContext('2d') as unknown as CanvasRenderingContext2D, 8, 8, 0, 0, 2));
    withWorldReceiverLight(stoneNight.getContext('2d') as unknown as CanvasRenderingContext2D, cache, night, () =>
      drawOverworldStone(stoneNight.getContext('2d') as unknown as CanvasRenderingContext2D, 8, 8, 0, 0, 2));
    withWorldReceiverLight(stoneLamp.getContext('2d') as unknown as CanvasRenderingContext2D, cache, lamp, () =>
      drawOverworldStone(stoneLamp.getContext('2d') as unknown as CanvasRenderingContext2D, 8, 8, 0, 0, 2));

    expect([...stoneDay.getContext('2d').getImageData(0, 0, 32, 32).data])
      .toEqual([...stoneNoLight.getContext('2d').getImageData(0, 0, 32, 32).data]);
    expect(maxRgb(stoneNight)).toBeGreaterThan(0);
    expect(maxRgb(stoneNight)).toBeLessThanOrEqual(night.b);
    expect(maxRgb(stoneLamp)).toBeGreaterThan(140);
    cache.reset();
  });

  it('darkens arrows and sling stones in basic night lighting outside lamps and illuminates them inside lamp pools', () => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    vi.stubGlobal('OffscreenCanvas', undefined);
    const art = arrowArt();
    const canvas = createCanvas(320, 128);
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = '#3b6633';
    ctx.fillRect(0, 0, 320, 128);

    // Left: inside lamp pool (x=32, y=32). Right: deep night (x=128, y=32).
    drawOverworldArrow(ctx, art, 32, 32, 10, 0, 0, 0, 2, false);
    drawOverworldArrow(ctx, art, 128, 32, 10, 0, 0, 0, 2, true);
    drawOverworldStone(ctx, 128, 48, 0, 0, 2);

    const basic = new BasicObjectLight();
    const night = { r: 18, g: 24, b: 42 };
    basic.composite(ctx, 320, 128, 2, 0, 0, night, [
      { worldX: 32, worldY: 32, radiusTiles: 3, color: { r: 240, g: 180, b: 100 } },
    ]);

    const readMax = (x: number, y: number, w: number, h: number): number => {
      const { data } = canvas.getContext('2d').getImageData(x, y, w, h);
      let peak = 0;
      for (let i = 0; i < data.length; i += 4) peak = Math.max(peak, data[i]!, data[i + 1]!, data[i + 2]!);
      return peak;
    };
    expect(readMax(40, 48, 48, 32)).toBeGreaterThan(140);
    expect(readMax(232, 48, 48, 32)).toBeLessThanOrEqual(night.b);
    expect(readMax(248, 88, 16, 16)).toBeLessThanOrEqual(night.b);
  });

  it('tints both fill quads and sprite draws through the WebGL adapter under dynamic receiver lighting', () => {
    const fills: (readonly number[])[] = [];
    const associated: Array<{ readonly receiverRgb?: { r: number; g: number; b: number } }> = [];
    const sink: CanvasSink = {
      canvas: { width: 128, height: 128 } as HTMLCanvasElement,
      image: () => undefined,
      fill: (_x, _y, _w, _h, color) => { fills.push(color); },
      clear: () => undefined,
      vector: () => undefined,
      valid: () => undefined,
    };
    const adapter = new WebGLCanvasAdapter(sink);
    const context = adapter.context;
    const gpuBackend = {
      associateSource: (source: AssetFrameSource, options: { readonly receiverRgb?: { r: number; g: number; b: number } }) => {
        associated.push(options);
        return source;
      },
    } as unknown as WebGLWorldPassBackend;
    registerWebGLWorldBackend(context, gpuBackend);
    const cache = new ReceiverFrameCache();
    const art = arrowArt();
    const night = { r: 20, g: 26, b: 44 };

    withWorldReceiverLight(context, cache, night, () => {
      drawOverworldArrow(context, art, 24, 24, 10, 0, 0, 0, 2, true);
      drawOverworldStone(context, 40, 24, 0, 0, 2);
    });

    expect(fills.length).toBeGreaterThan(10);
    for (const color of fills) {
      expect(color[0]! * 255).toBeLessThanOrEqual(night.r + 1);
      expect(color[1]! * 255).toBeLessThanOrEqual(night.g + 1);
      expect(color[2]! * 255).toBeLessThanOrEqual(night.b + 1);
    }
    expect(associated).toEqual([{ receiverRgb: night }]);

    // Emissive arrow bypasses receiver tint on both sprite and fill quads.
    fills.length = 0;
    associated.length = 0;
    withWorldReceiverLight(context, cache, night, () => {
      drawOverworldArrow(context, art, 24, 24, 10, 0, 0, 0, 2, false, true);
    });
    expect(associated).toEqual([]);
    expect(Math.max(...fills.map((c) => c[0]! * 255))).toBeGreaterThan(240);
    unregisterWebGLWorldBackend(context);
  });
});
