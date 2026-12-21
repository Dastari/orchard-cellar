import { afterEach, describe, expect, it, vi } from 'vitest';
import { celestialLightingAtCalendar } from './celestial-lighting.js';
import { TileLightmap } from './lighting.js';
import { WorldLightingRenderer } from './world-lighting-renderer.js';
import type { TerrainArray } from './terrain.js';
import { groundSpriteSource, groundSourceContext, withGroundSpriteSource } from './ground-light-source.js';
import { receiverFrameSource, ReceiverFrameCache, withWorldReceiverLight } from './receiver-frame-source.js';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from './webgl/hooks.js';
import type { WebGLSourceOptions, WebGLWorldPassBackend } from './webgl/world-pass-webgl.js';
import type { LightPlane } from './webgl/light-targets.js';
import type { AssetFrameSource } from '@orchard/ui';
import { setWorldAssetPresentation } from './world-asset-presentation.js';
const sky = celestialLightingAtCalendar({ continuousDay: 3.5, clockHours: 12, lunarProgress: 0, lunarIllumination: 1 });
afterEach(() => vi.unstubAllGlobals());
describe('GPU lighting inputs', () => {
  it('routes immutable receiver/ground sources and releases page textures on every cohort revision', () => {
    const create = vi.fn(() => { throw new Error('unexpected Canvas surface'); });
    vi.stubGlobal('document', { createElement: create });
    const context = { save: vi.fn(), restore: vi.fn() } as unknown as CanvasRenderingContext2D;
    const associateSource = vi.fn((source: AssetFrameSource, options: WebGLSourceOptions) => { void options; return source; }), releasePresentation = vi.fn();
    const field = {}, lightField = vi.fn<(level: number, plane: LightPlane, stamps: readonly unknown[]) => object>(() => field);
    const multiplyLightPlane = vi.fn(), multiplyStamp = vi.fn();
    registerWebGLWorldBackend(context, { associateSource, releasePresentation, lightField, multiplyLightPlane, multiplyStamp } as unknown as WebGLWorldPassBackend);
    const source = { image: {} as CanvasImageSource, x: 2, y: 3, width: 8, height: 8 };
    const frames = new ReceiverFrameCache(), color = { r: 50, g: 60, b: 70 };
    withWorldReceiverLight(context, frames, color, () => expect(receiverFrameSource(context, source)).toBe(source));
    expect(associateSource).toHaveBeenLastCalledWith(source, { receiverRgb: color }); expect(frames.bytes).toBe(0);
    const world = new WorldLightingRenderer({ width: 20, height: 20, baseDatum: 0 } as TerrainArray);
    const walker = { owner: 1, worldX: 20, worldY: 20, baseHeightSubunits: 0, heightSubunits: 8,
      footprint: { left: -3, top: -3, right: 3, bottom: 3 }, contact: true };
    world.begin(sky, [], [walker], new TileLightmap(), 0, 0, 64, 64, 1);
    world.drawReceiver(context, 0, 0, 0, 'flat', () => expect(groundSpriteSource(context, source, 12, 13)).toBe(source));
    expect(associateSource.mock.lastCall?.[1]).toEqual({ ground: { worldX: 12, worldY: 13, field } });
    const [level, plane, stamps] = lightField.mock.lastCall!;
    expect(level).toBe(0); expect(plane).toMatchObject({ width: 64, height: 64, step: 4 }); expect(stamps.length).toBeGreaterThan(0);
    // The ground composite shares the resolved plane and the same body shadows.
    world.compositeGround(context, 1);
    expect(multiplyLightPlane).toHaveBeenCalledOnce(); expect(multiplyLightPlane.mock.lastCall![1].pixels).toBe(plane.pixels);
    expect(multiplyStamp).toHaveBeenCalledTimes(stamps.length); expect(world.scene.diagnostics.rgbMerges).toBe(1);
    expect(create).not.toHaveBeenCalled();
    const pages = { revision: 1, source: () => source.image };
    for (let i = 0; i < 600; i++) setWorldAssetPresentation(context, pages, 'omit-baked-shadow');
    expect(releasePresentation).toHaveBeenCalledOnce(); pages.revision++;
    setWorldAssetPresentation(context, pages, 'omit-baked-shadow'); setWorldAssetPresentation(context);
    expect(releasePresentation).toHaveBeenCalledTimes(3);
    world.reset(); expect(world.bytes).toBe(0); unregisterWebGLWorldBackend(context);
  });
  it('restores a nested source context even when an inner callback throws', () => {
    const outer = {} as CanvasRenderingContext2D, inner = {} as CanvasRenderingContext2D;
    const source = { image: {} as CanvasImageSource, x: 0, y: 0, width: 1, height: 1 };
    withGroundSpriteSource(outer, () => {
      expect(groundSourceContext()).toBe(outer);
      withGroundSpriteSource(inner, () => { throw new Error('nested'); }, () => {
        expect(() => groundSpriteSource(inner, source, 0, 0)).toThrow('nested');
      });
      expect(groundSourceContext()).toBe(outer); return source;
    }, () => groundSpriteSource(outer, source, 0, 0));
    expect(groundSourceContext()).toBeUndefined();
  });
});
