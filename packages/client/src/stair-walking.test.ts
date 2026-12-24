import { describe, expect, it, vi } from 'vitest';
import {
  FIXED_UNITS_PER_PIXEL as UNIT, expandStairRun, movePlayer, movePlayerAtSpeedPermille, terrainPlaneCollisionBytesForElevationGrid,
  planRamp, planTrail, windingLine, type CollisionMap, type Direction, type PlayerState, type WayMap, type WayPlan,
} from '@orchard/sim';
import type { GroundChunkCache } from '@orchard/engine/ground-cache';
import type { OverworldArt } from '@orchard/engine/overworld-art';
import { enqueueRaisedTerrainDepth } from '@orchard/engine/raised-terrain-depth';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { compareWorldDepthItems } from '@orchard/engine/renderer';
import { terrainContactWorldYForPlayer, terrainProjectedDepthAtFoot, terrainProjectedElevationAtFoot, terrainShadowContactAtFoot, type TerrainArray } from '@orchard/engine/terrain';

const WIDTH = 16, HEIGHT = 16;
/** A plateau of `levels` levels with a stair three tiles wide in the middle; its bottom tile is row 10. */
function ground(levels: number) {
  const elevations = new Int16Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) elevations[y * WIDTH + x] = Math.max(0, Math.min(levels, 10 - y));
  const transitions = expandStairRun({ x: 6, y: 10, direction: 'up', fromLevel: 0, toLevel: levels, width: 3 });
  const collision: CollisionMap = { width: WIDTH, height: HEIGHT, blocked: new Uint8Array(WIDTH * HEIGHT), elevations, terrainTransitions: transitions,
    terrainMinimumElevation: 0, terrainPlaneBlocked: terrainPlaneCollisionBytesForElevationGrid(WIDTH, HEIGHT, elevations, transitions, 'stone_1') };
  const terrain: TerrainArray = { spaceId: 0, seed: 1, version: 1, width: WIDTH, height: HEIGHT, defaultCliffFamily: 'stone_1', biomes: new Uint8Array(WIDTH * HEIGHT).fill(4),
    blocked: new Uint8Array(WIDTH * HEIGHT), horseJumpableTerrain: new Uint8Array(WIDTH * HEIGHT), elevations, dirtCliffRoles: new Uint8Array(WIDTH * HEIGHT),
    dirtTerraces: new Uint8Array(WIDTH * HEIGHT), terrainTransitions: transitions };
  return { collision, terrain };
}
/** A sheer hill in front of row 24, with a natural way up on it. */
function withWay(levels: number, plan: (map: WayMap) => ReturnType<typeof planRamp>) {
  const size = 32, before = (x: number, y: number) => x > 1 && x < 30 && y > 1 && y < 24 ? levels : 0, way = plan({ width: size, height: size, elevationAt: before }) as WayPlan;
  const elevations = Int16Array.from({ length: size * size }, (_, at) => before(at % size, Math.floor(at / size))), { transitions } = way;
  for (const { tileX, tileY, elevation } of way.cells) elevations[tileY * size + tileX] = elevation;
  const collision: CollisionMap = { width: size, height: size, blocked: new Uint8Array(size * size), elevations, terrainTransitions: transitions, terrainMinimumElevation: 0,
    terrainPlaneBlocked: terrainPlaneCollisionBytesForElevationGrid(size, size, elevations, transitions, 'stone_1') };
  const terrain = { ...ground(1).terrain, width: size, height: size, biomes: new Uint8Array(size * size).fill(4), blocked: new Uint8Array(size * size), horseJumpableTerrain: new Uint8Array(size * size),
    elevations, dirtCliffRoles: new Uint8Array(size * size), dirtTerraces: new Uint8Array(size * size), terrainTransitions: transitions } as TerrainArray;
  return { collision, terrain };
}
const standing = (x: number, y: number): PlayerState => ({ position: { x: x * UNIT, y: y * UNIT }, facing: 'up', moving: false, location: 'overworld' } as unknown as PlayerState);
const contact = (player: PlayerState) => terrainContactWorldYForPlayer(player.position.y / UNIT);
const drawnY = (terrain: TerrainArray, player: PlayerState) => contact(player) - terrainProjectedDepthAtFoot(terrain, player.position.x / UNIT, contact(player));

describe('walking on stairs (BUG-149)', () => {
  it.each([1, 2, 3])('keeps the pace of level ground on a stair of %i levels, up and down', (levels) => {
    const { collision, terrain } = ground(levels);
    for (const [direction, from] of [['up', 200], ['down', 90]] as const) for (const speed of [1_000, 1_500]) {
      let player = standing(120, from), slowest = Infinity, fastest = 0, climbed = 0;
      for (let step = 0; step < 160; step += 1) {
        const before = drawnY(terrain, player), level = terrainProjectedElevationAtFoot(terrain, 120, contact(player));
        player = speed === 1_000 ? movePlayer(player, direction, collision) : movePlayerAtSpeedPermille(player, direction, collision, speed);
        if (player.position.y < 40 * UNIT || player.position.y > 230 * UNIT) break;
        const pace = Math.abs(drawnY(terrain, player) - before);
        slowest = Math.min(slowest, pace); fastest = Math.max(fastest, pace);
        climbed += Math.abs(terrainProjectedElevationAtFoot(terrain, 120, contact(player)) - level);
      }
      expect(climbed).toBeCloseTo(levels, 5);
      // One pixel a step on level ground. A step is whole sixteenths of a pixel on the map, one of which is up to an eighth on the screen;
      // a run is two such steps.
      expect(slowest).toBeGreaterThan(speed / 1_000 - 0.25);
      expect(fastest).toBeLessThan(speed / 1_000 + 0.25);
    }
  });

  it.each([1, 2, 3, 4])('keeps the same pace on a ramp one tile wide over %i steps', (levels) => {
    const { collision, terrain } = withWay(levels, (map) => planRamp(map, { tileX: 12, tileY: 24 }));
    let player = standing(200, 410), slowest = Infinity, fastest = 0;
    for (let step = 0; step < 90 + 32 * levels && player.position.y > 300 * UNIT; step += 1) {
      const before = drawnY(terrain, player);
      player = movePlayer(player, 'up', collision);
      const pace = Math.abs(drawnY(terrain, player) - before);
      slowest = Math.min(slowest, pace); fastest = Math.max(fastest, pace);
    }
    expect(terrainProjectedElevationAtFoot(terrain, 200, contact(player))).toBe(levels);
    expect(slowest).toBeGreaterThan(0.7); expect(fastest).toBeLessThan(1.3);
  });

  it('lifts a figure evenly along a trail, with its shadow under its feet', () => {
    const { collision, terrain } = withWay(1, (map) => planTrail(map, windingLine({ tileX: 6, tileY: 24 }, { steps: 1, across: 10 })));
    let player = standing(6 * 16 + 8, 23 * 16 + 8);
    for (let step = 0; step < 170; step += 1) {
      const before = drawnY(terrain, player), x = player.position.x;
      player = movePlayer(player, 'right', collision);
      if (player.position.x === x) break;
      expect(Math.abs(drawnY(terrain, player) - before)).toBeLessThanOrEqual(0.25 + 1e-9);
      const at = player.position.x / UNIT, y = contact(player), shadow = terrainShadowContactAtFoot(terrain, at, y);
      expect(y + shadow.offsetY - shadow.level * 16).toBeCloseTo(drawnY(terrain, player), 5);
    }
    expect(player.position.x / UNIT).toBeGreaterThan(16 * 16);
    expect(terrainProjectedElevationAtFoot(terrain, player.position.x / UNIT, contact(player))).toBe(1);
  });

  it('changes height only on the drawn steps, evenly, and the same across the whole width', () => {
    const { terrain } = ground(1), level = (y: number, x = 120) => terrainProjectedElevationAtFoot(terrain, x, y);
    // Bottom tile is row 10: the first step starts at 176, the grass above the last one at 150.
    for (const y of [176.01, 180, 200]) expect(level(y)).toBe(0);
    for (const y of [150, 148, 130]) expect(level(y)).toBe(1);
    expect(level(163)).toBeCloseTo(0.5, 5);
    for (let y = 151; y < 176; y += 1) {
      expect(level(y) - level(y + 1 > 176 ? 176 : y + 1)).toBeCloseTo(1 / 26, 5);
      for (const x of [96, 111, 112, 143]) expect(level(y, x)).toBe(level(y));
    }
    for (const x of [95, 144]) for (const y of [161, 170, 180, 200]) expect(level(y, x)).toBe(0);
  });

  it('lets a figure walk freely from side to side on the steps, without height or pull', () => {
    const { collision, terrain } = ground(1);
    let player = standing(120, 172);
    for (const direction of ['left', 'right'] as Direction[]) {
      const y = drawnY(terrain, player);
      for (let step = 0; step < 12; step += 1) {
        const before = player.position.x;
        player = movePlayer(player, direction, collision);
        expect(Math.abs(player.position.x - before)).toBe(UNIT);
        expect(drawnY(terrain, player)).toBe(y);
      }
    }
    const still = movePlayer(player, null, collision);
    expect(still.position).toEqual(player.position);
  });

  it('paints the stair under whoever stands in front of it or on any of its steps, and the shadow under the feet', () => {
    for (const levels of [1, 3]) {
      const { terrain } = ground(levels);
      const items: WorldDepthItem[] = [];
      const context = { save: vi.fn(), restore: vi.fn(), translate: vi.fn() } as unknown as CanvasRenderingContext2D;
      enqueueRaisedTerrainDepth(items, context, { terrainAssets: {} } as unknown as OverworldArt, terrain, { drawProjectedRun: vi.fn() } as unknown as GroundChunkCache, 0, 0, 1, 256, 256);
      const stairs = items.filter((item) => String(item.tie).startsWith(`0-terrain:${levels}:cap:${10 - levels}:7`));
      expect(stairs).toHaveLength(1);
      for (const y of [190, 177, 175, 168, 162, 155, 152 - 16 * (levels - 1), 140 - 16 * (levels - 1)]) {
        const elevation = terrainProjectedElevationAtFoot(terrain, 120, y);
        const actor = { footY: y - elevation * 16, elevationLayer: Math.ceil(Math.max(0, elevation - 0.001)), depthPhase: 'entity' as const, tie: 'player:1', draw: () => {} };
        expect(compareWorldDepthItems(stairs[0]!, actor)).toBeLessThan(0);
        const shadow = terrainShadowContactAtFoot(terrain, 120, y);
        expect(y + shadow.offsetY - shadow.level * 16).toBeCloseTo(actor.footY, 5);
      }
      // The ground in front of the stair, one row below, must not cover its lowest step.
      for (const run of items.filter((item) => String(item.tie).startsWith('0-surface') && item.elevationLayer === stairs[0]!.elevationLayer)) expect(run.footY).toBeLessThan(stairs[0]!.footY + 16);
    }
  });
});
