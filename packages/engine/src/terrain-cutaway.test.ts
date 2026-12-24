import { describe, expect, it, vi } from 'vitest';
import type { TerrainArray } from './terrain-array.js';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from './webgl/hooks.js';
import type { WebGLWorldPassBackend } from './webgl/world-pass-webgl.js';
import {
  createTerrainCutawayMask,
  drawWithTerrainCutaway,
  terrainCutawayCenterY,
  terrainCutawayOverlapsRect,
  terrainCutawayReceiverOccludes,
  terrainCutawayStippleCoverage,
  terrainLevelsOver,
  type TerrainCutawayFocus,
} from './terrain-cutaway.js';

const localFocus: TerrainCutawayFocus = {
  worldX: 100,
  projectedFootY: 120,
  depth: {
    footY: 120,
    depthOffset: 0,
    elevationLayer: 0,
    depthPhase: 'entity',
    tie: 'player:local',
  },
};

describe('local-player terrain cutaway', () => {
  it('only receives terrain that the shared painter order places over the local player', () => {
    expect(terrainCutawayReceiverOccludes({
      footY: 121,
      elevationLayer: 0,
      depthPhase: 'boundary',
      tie: 'near-wall-face',
    }, localFocus)).toBe(true);
    expect(terrainCutawayReceiverOccludes({
      footY: 119,
      elevationLayer: 0,
      depthPhase: 'boundary',
      tie: 'far-wall-face',
    }, localFocus)).toBe(false);
    // The ground of a hill covers the player when the hill begins in front of them, not when it lies behind.
    for (const [mapY, covers] of [[128, true], [112, false]] as const) expect(terrainCutawayReceiverOccludes({
      footY: 80,
      mapY,
      elevationLayer: 1,
      depthPhase: 'surface',
      tie: 'mountain-cap',
    }, localFocus)).toBe(covers);
  });

  it('uses a body-centred ellipse and rejects non-overlapping terrain', () => {
    expect(terrainCutawayCenterY(localFocus)).toBe(107);
    expect(terrainCutawayOverlapsRect(localFocus, {
      left: 96, top: 96, right: 112, bottom: 112,
    })).toBe(true);
    expect(terrainCutawayOverlapsRect(localFocus, {
      left: 130, top: 96, right: 146, bottom: 112,
    })).toBe(false);
  });

  it('keeps a sparse centre and increasingly solid stipple toward the rim', () => {
    expect(terrainCutawayStippleCoverage(0.2)).toBe(0.125);
    expect(terrainCutawayStippleCoverage(0.6)).toBe(0.25);
    expect(terrainCutawayStippleCoverage(0.75)).toBe(0.5);
    expect(terrainCutawayStippleCoverage(0.95)).toBe(0.75);
  });

  it('hands the dissolve to the GPU as one receiver draw without building clip paths', () => {
    const context = {} as CanvasRenderingContext2D, draw = vi.fn();
    const withCutaway = vi.fn((_field: unknown, submit: () => void) => submit());
    registerWebGLWorldBackend(context, { withCutaway } as unknown as WebGLWorldPassBackend);
    try {
      const mask = createTerrainCutawayMask(context, { ...localFocus, visibility: 0.5 }, 4, 8, 2);
      expect(mask).toMatchObject({ centerX: 100, centerY: 107, radiusX: 18, radiusY: 24, cameraX: 4, cameraY: 8, scale: 2, baseAlpha: 0.61, stippleAlpha: 0.39 });
      drawWithTerrainCutaway(context, mask, draw);
      expect(withCutaway).toHaveBeenCalledWith(mask, draw); expect(draw).toHaveBeenCalledOnce();
    } finally { unregisterWebGLWorldBackend(context); }
  });

  it('counts the steps of a hill that lie over somebody behind it', () => {
    const width = 8, height = 24, elevations = new Int8Array(width * height), row = (tileY: number, level: number) => elevations.fill(level, tileY * width, (tileY + 1) * width);
    // Five sheer steps from row 12, and one low step in the last rows.
    for (let tileY = 12; tileY < 18; tileY += 1) row(tileY, 5);
    row(23, 1);
    const terrain = { width, height, elevations } as unknown as TerrainArray;
    const levels = (tileY: number): number => terrainLevelsOver(terrain, 40, (tileY + 1) * 16, 0);
    expect([levels(11), levels(5), levels(22), levels(19)]).toEqual([5, 1, 1, 1]);
  });
});
