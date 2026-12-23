import { describe, expect, it, vi } from 'vitest';
import { SURVIVAL_BIOMES } from '@orchard/sim';
import type { LoadedAsset } from '@orchard/ui';
import {
  drawAnimatedTerrain,
  loopingAnimationFrame,
  oceanSurfaceAllowedAt,
  waterfallUsesRaisedCompositionAt,
  windGrassFrame,
  type AnimatedTerrainArt,
} from './animated-terrain.js';
import { invalidateTerrainElevationCaches, type TerrainArray } from './terrain.js';
import { cellFlags } from '@orchard/sim/cell-flags';

function waterTerrain(): TerrainArray {
  const width = 5;
  const height = 5;
  return {
    spaceId: 0,
    seed: 1,
    version: 1,
    width,
    height,
    biomes: new Uint8Array(width * height),
    blocked: cellFlags(Array.from({ length: width * height }, () => true)),
    horseJumpableTerrain: cellFlags(Array.from({ length: width * height }, () => false)),
    elevations: new Int16Array(width * height),
    dirtCliffRoles: new Uint8Array(width * height),
    dirtTerraces: new Uint8Array(width * height),
  };
}

describe('animated terrain', () => {
  it('loops authored frames at their declared frame rate', () => {
    expect(loopingAnimationFrame(0, 8, 6)).toBe(0);
    expect(loopingAnimationFrame(125, 8, 6)).toBe(1);
    expect(loopingAnimationFrame(749, 8, 6)).toBe(5);
    expect(loopingAnimationFrame(750, 8, 6)).toBe(0);
  });

  it('handles missing animation data safely', () => {
    expect(loopingAnimationFrame(1_000, 8, 0)).toBe(0);
  });

  it('rests on the base grass frame in calm weather and follows wind direction when active', () => {
    expect(windGrassFrame(500, 8, 8, 0.2, 1, 3)).toBe(0);
    const east = windGrassFrame(500, 8, 8, 1, 1, 3);
    const west = windGrassFrame(500, 8, 8, 1, -1, 3);
    expect(west).toBe(7 - east);
  });

  it('keeps ocean surface animation off every shoreline tile', () => {
    const terrain = waterTerrain();
    expect(oceanSurfaceAllowedAt(terrain, 2, 2)).toBe(true);
    terrain.biomes[2 * terrain.width + 3] = 4;
    expect(oceanSurfaceAllowedAt(terrain, 2, 2)).toBe(false);
  });

  it('leaves elevation-crossing waterfalls to the raised-terrain compositor', () => {
    const terrain = waterTerrain();
    const waterfall = SURVIVAL_BIOMES.indexOf('waterfall');
    for (let tileY = 0; tileY < 4; tileY += 1)
      terrain.biomes[tileY * terrain.width + 1] = waterfall;
    expect(waterfallUsesRaisedCompositionAt(terrain, 1, 0)).toBe(false);
    terrain.elevations[1] = 1;
    expect(waterfallUsesRaisedCompositionAt(terrain, 1, 0)).toBe(true);
    expect(waterfallUsesRaisedCompositionAt(terrain, 1, 3)).toBe(true);
  });

  it('preserves multi-tile waterfall overhangs across zoom while culling offscreen overlays and reusing chunk scans', () => {
    const width = 48;
    const height = 48;
    const plains = SURVIVAL_BIOMES.indexOf('plains');
    const waterfall = SURVIVAL_BIOMES.indexOf('waterfall');
    const rawBiomes = new Uint8Array(width * height).fill(plains);
    // Place a flat (non-raised) 3x5 waterfall anchored at (10, 8)
    for (let y = 8; y <= 12; y += 1) for (let x = 10; x <= 12; x += 1) rawBiomes[y * width + x] = waterfall;
    let biomeReads = 0;
    const biomes = new Proxy(rawBiomes, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) biomeReads += 1;
        return Reflect.get(target, prop, receiver);
      },
    });
    const terrain: TerrainArray = {
      spaceId: 0, seed: 1, version: 1, width, height, generator: 'island',
      biomes,
      blocked: new Uint8Array(width * height),
      horseJumpableTerrain: new Uint8Array(width * height),
      elevations: new Int16Array(width * height),
      dirtCliffRoles: new Uint8Array(width * height),
      dirtTerraces: new Uint8Array(width * height),
    };
    const makeAsset = (name: string, anim: string, w: number, h: number): LoadedAsset => ({
      assetId: 1, name, image: { name } as unknown as CanvasImageSource, anchor: [0, 0],
      collision: [], tags: [], placement: { layer: 'ground', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
      atlasRevision: 1,
      metadata: { image: `${name}.png`, animations: { [anim]: [{ x: 0, y: 0, width: w, height: h, durationTicks: 1 }] } },
    });
    const art: AnimatedTerrainArt = {
      waterfallFlow: makeAsset('waterfall', 'flow', 48, 80),
      waterRockFlow: makeAsset('rock', 'flow', 16, 16),
      grassTuft: makeAsset('grass', 'base', 16, 16),
      oceanSurfaceDecorations: [makeAsset('ocean', 'sway', 16, 16)],
    };
    const drawn: { name: string; x: number; y: number; w: number; h: number }[] = [];
    const context = {
      drawImage: (img: { name: string }, _sx: number, _sy: number, _sw: number, _sh: number, dx: number, dy: number, dw: number, dh: number) => {
        drawn.push({ name: img.name, x: dx, y: dy, w: dw, h: dh });
      },
    } as unknown as CanvasRenderingContext2D;

    // Waterfall at tileY=8 -> worldY [128, 208). Camera at y=207 overlaps by 1px!
    for (const scale of [1, 2, 3]) {
      drawn.length = 0;
      drawAnimatedTerrain(context, art, terrain, 144, 207, scale, 96, 96, 125, 0.8, 1);
      expect(drawn.some((call) => call.name === 'waterfall')).toBe(true);
      // Every drawn frame must intersect the viewport [0, 96*scale) x [0, 96*scale).
      for (const call of drawn) {
        expect(call.x + call.w).toBeGreaterThan(0);
        expect(call.x).toBeLessThan(96 * scale);
        expect(call.y + call.h).toBeGreaterThan(0);
        expect(call.y).toBeLessThan(96 * scale);
      }
      // 1px further south (cameraY=208): waterfall ends at y=208 -> culled!
      drawn.length = 0;
      drawAnimatedTerrain(context, art, terrain, 144, 208, scale, 96, 96, 125, 0.8, 1);
      expect(drawn.some((call) => call.name === 'waterfall')).toBe(false);
    }

    // Stationary frames reuse chunk cache with zero biome reads.
    biomeReads = 0;
    for (let frame = 0; frame < 15; frame += 1) {
      drawAnimatedTerrain(context, art, terrain, 144, 207, 2, 96, 96, frame * 16, 0.8, 1);
    }
    expect(biomeReads).toBe(0);

    // Seamless scrolling inside already-cached chunks stays at 0 reads; entering a new chunk scans only that chunk.
    for (let step = 0; step < 8; step += 1) {
      drawAnimatedTerrain(context, art, terrain, 144 + step * 2, 207, 2, 96, 96, step * 16, 0.8, 1);
    }
    expect(biomeReads).toBe(0);

    // In-place cache invalidation cleanly re-scans on next frame.
    invalidateTerrainElevationCaches(terrain);
    const drawSpy = vi.spyOn(context, 'drawImage');
    drawAnimatedTerrain(context, art, terrain, 144, 207, 2, 96, 96, 0, 0.8, 1);
    expect(biomeReads).toBeGreaterThan(0);
    expect(drawSpy).toHaveBeenCalled();

    // The ground of a farm that shows its small picture has no tufts of grass; everything else stays.
    const names = (bare?: ReadonlySet<string>) => {
      drawn.length = 0; drawAnimatedTerrain(context, art, terrain, 0, 0, 1, 400, 400, 0, 0, 1, bare);
      return drawn.map(({ name }) => name);
    };
    const all = names(), farm = new Set(Array.from({ length: 40 * 40 }, (_, n) => `${n % 40}:${Math.floor(n / 40)}`));
    expect(all).toContain('grass');
    expect(names(farm)).toEqual(all.filter(name => name !== 'grass'));
  });
});
