import { describe, expect, it } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { drawOverworldArrow, type OverworldArt } from '@orchard/engine/overworld-art';
import { terrainProjectedDepthAtFoot, type TerrainArray } from '@orchard/engine/terrain-sampling';
import { bowProjectileOrigin, bowShotForTarget, encodedBowTargetAim, normalizedBowAim } from '@orchard/sim/ranged';
import { FIXED_UNITS_PER_PIXEL as unit } from '@orchard/sim/state';
import { bowAimFromCursor } from './bow-aim.js';

describe('bow cursor landing and presentation', () => {
  it.each([1, 2, 2.5, 4])('lands on the selected screen pixel at zoom %s', zoom => {
    const terrain: TerrainArray = {
      spaceId: 0, seed: 1, version: 1, width: 20, height: 20,
      biomes: new Uint8Array(400).fill(4), blocked: new Uint8Array(400),
      horseJumpableTerrain: new Uint8Array(400), elevations: new Int16Array(400).fill(2),
      dirtCliffRoles: new Uint8Array(400), dirtTerraces: new Uint8Array(400),
    };
    const depth = terrainProjectedDepthAtFoot(terrain, 152, 154);
    expect(depth).toBeGreaterThan(0);
    const origin = { x: 72, y: 154 };
    const cursor = { x: (152 - 11) * zoom, y: (154 - depth - 15) * zoom };
    const delta = bowAimFromCursor(terrain, origin, cursor, 11, 15, zoom);
    expect(delta).toEqual({ x: 80, y: 0 });
    const encoded = encodedBowTargetAim(delta.x, delta.y)!;
    const shot = bowShotForTarget(encoded.x, encoded.y)!;
    const start = bowProjectileOrigin({ x: 72 * unit, y: 161 * unit },
      normalizedBowAim(encoded.x, encoded.y)!, false);
    expect(Math.abs((start.x + shot.velocityX * shot.lifetimeTicks) / unit - 152)).toBeLessThan(1);
    expect(shot.velocityY).toBe(0);
  });

  it('shows the shaft on a cold atlas for flight, recovery and impact, without leaking the transform', () => {
    const ctx = createCanvas(64, 64).getContext('2d');
    const art = { itemArrow: { metadata: { animations: {} } } } as unknown as OverworldArt;
    for (const hit of [false, true]) {
      ctx.clearRect(0, 0, 64, 64);
      drawOverworldArrow(ctx as unknown as CanvasRenderingContext2D, art, 18, 20, 0, 1, 2, 4, 2, hit);
      const pixel = ctx.getImageData(31, 30, 1, 1).data;
      expect(pixel[0]).toBeGreaterThan(200);
      expect(pixel[3]).toBe(255);
      expect(ctx.getTransform().isIdentity).toBe(true);
    }
  });
});
