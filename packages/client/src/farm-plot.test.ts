import { describe, expect, it, vi } from 'vitest';
import type { TopsideMapRecords } from '@orchard/engine/chunk-map-records';
import { PLOT_BLOCK_HEIGHT, PLOT_BLOCK_WIDTH, PLOT_CELL, PLOT_HEIGHT, PLOT_ROOM, PLOT_WIDTH, paintFarmPlot, shrinkForMiniature } from '@orchard/engine/farm-miniature-pixels';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { FARM_LAND_TIER } from '@orchard/sim/spaces';
import { farmMiniaturePlan } from './farm-miniature-plan.js';
import { drawFarmPlotTile, type FarmPlotPicture } from './farm-miniature.js';
import { clearFarmPlots, farmLandDoor, farmPlotGround, farmPlotTargets, farmUnder, openFarmPlotCover, type FarmPlotHome } from './farm-plot.js';

const home = (spaceId: number, overworldTileX: number, overworldTileY: number, sizeTier = FARM_LAND_TIER): FarmPlotHome => ({ spaceId, sizeTier, overworldTileX, overworldTileY, homeTileX: 97, homeTileY: 93 });
const homes = [home(10_000, 22, 30), home(10_002, 60, 30, 0)], plots = farmPlotTargets(homes).map(({ plot }) => plot);
const feet = (tileX: number, tileY: number) => ({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED });

describe('a farm on the land of the island, seen from the island', () => {
  it('is a plot of 5 by 5 tiles round its marker; a farm of before has none', () => {
    expect(farmPlotTargets(homes)).toEqual([{ spaceId: 10_000, plot: { tileX: 20, tileY: 28 }, house: { x: 17, y: 13 } }]);
    const ground = farmPlotGround(plots, new Set(['1:1']));
    expect([ground.size, ground.has('20:28'), ground.has('24:32'), ground.has('25:32'), ground.has('1:1')]).toEqual([26, true, true, false, true]);
  });
  it('is entered from every one of its tiles, and from no other', () => {
    for (const [x, y] of [[20, 28], [24, 28], [22, 30], [20, 32], [24, 32]] as const) expect(farmUnder(homes, feet(x, y))?.spaceId).toBe(10_000);
    for (const [x, y] of [[19, 30], [25, 30], [22, 27], [22, 33], [60, 30]] as const) expect(farmUnder(homes, feet(x, y))).toBeNull();
  });
  it('keeps the doors of its creatures out of the way of people, and no others', () => {
    const rows = new Map(homes.map(row => [row.spaceId, row])), door = (kind: string, fromSpace: number, toSpace: number) => farmLandDoor({ kind, fromSpace, toSpace }, rows);
    expect([door('homestead_enter:Wren', 0, 10_000), door('homestead_exit:Wren', 10_000, 0)]).toEqual([true, true]);
    expect([door('homestead_enter:Wren', 0, 10_002), door('homestead_exit:Wren', 10_002, 0), door('residence_enter:Wren', 10_000, 10_001), door('ferry', 0, 3)]).toEqual([false, false, false, false]);
  });
  it('has nothing of the map standing on it, and leaves the rest of the map alone', () => {
    const on = { tileX: 21, tileY: 30 }, beside = { tileX: 25, tileY: 30 };
    const records = { objects: [on, beside], landmarks: [beside], decorations: [on, beside, on], generatedSuppressions: ['a'] } as unknown as TopsideMapRecords;
    const clear = clearFarmPlots(records, plots)!;
    expect(clear).toMatchObject({ objects: [beside], landmarks: [beside], decorations: [beside], generatedSuppressions: ['a'] });
    expect(clear.landmarks).toBe(records.landmarks);
    expect(clearFarmPlots(records, [...plots])).toBe(clear); expect(clearFarmPlots(records, [])).toBe(records); expect(clearFarmPlots(null, plots)).toBeNull();
  });
});

const square = (size: number, rgb: readonly [number, number, number]) => shrinkForMiniature({ width: size, height: size, density: 1, anchorX: size / 2, anchorY: size, rgba: new Uint8ClampedArray(Array.from({ length: size * size }, () => [...rgb, 255]).flat()) }, 'building', PLOT_CELL);
describe('the small picture on the plot', () => {
  it('lays each thing on the island tile under it, whole, and shows only tiles that have something', () => {
    // A house at farm tile (8, 8): the first tile of island tile (1, 1), and larger than it.
    const { rgba, filled } = paintFarmPlot(new Set([0, 39 * 40 + 39]), [{ picture: square(80, [200, 30, 30]), x: 8, y: 8 }]);
    expect(rgba.length).toBe(PLOT_WIDTH * PLOT_HEIGHT * 4); expect(filled).toEqual([0, 6, 24]);
    let left = Infinity, right = -1, red = 0;
    for (let y = 0; y < PLOT_HEIGHT; y += 1) for (let x = 0; x < PLOT_WIDTH; x += 1) if (rgba[(y * PLOT_WIDTH + x) * 4]! > 120 && rgba[(y * PLOT_WIDTH + x) * 4 + 1]! < 60) { left = Math.min(left, x); right = Math.max(right, x); red += 1; }
    expect(Math.floor(left / PLOT_BLOCK_WIDTH)).toBe(1); expect(Math.floor(right / PLOT_BLOCK_WIDTH)).toBe(1); expect(red).toBeGreaterThan(200);
    // The soil of the first farm tile lies in the corner of its island tile.
    const at = (PLOT_ROOM.head * PLOT_WIDTH + PLOT_ROOM.side) * 4;
    expect([rgba[at + 3], rgba[at - 1], rgba[at + PLOT_CELL * 4 + 3]]).toEqual([255, 0, 0]);
  });
  it('is drawn tile by tile, each where its island tile lies', () => {
    const drawImage = vi.fn(), picture: FarmPlotPicture = { canvas: {} as HTMLCanvasElement, filled: new Set([6]), lamps: [] };
    drawFarmPlotTile({ drawImage } as unknown as CanvasRenderingContext2D, picture, 6, 336, 464, 300, 400, 2);
    expect(drawImage).toHaveBeenCalledWith(picture.canvas, PLOT_BLOCK_WIDTH / 2, PLOT_BLOCK_HEIGHT / 2, PLOT_BLOCK_WIDTH / 2, PLOT_BLOCK_HEIGHT / 2, 72 - PLOT_ROOM.side, 128 - PLOT_ROOM.head, PLOT_BLOCK_WIDTH, PLOT_BLOCK_HEIGHT);
  });
  it('shows the house at its door and the wood from the first day, without a fence', () => {
    const registry = bootstrapContentRegistry(), plan = farmMiniaturePlan('resource:rock_basalt/mature 34;resource:rock_large/mature 55;resource:tree_oak/mature 11D0;soil 9k', registry, { x: 17, y: 13 })!;
    expect(plan.pieces.filter(({ role }) => role === 'tree').map(({ x, y }) => [x, y])).toEqual([[39, 0], [1, 1]]);
    expect(plan.pieces.filter(({ role }) => role === 'thing').map(({ asset }) => asset)).toEqual(['resource_cf_hearth_basalt', 'prop_cf_poi_rock_small']);
    expect(plan.pieces.some(({ role }) => role === 'fence')).toBe(false);
    expect(plan.pieces.find(({ role }) => role === 'building')).toMatchObject({ x: 17, y: 12 });
    expect([...plan.soil]).toEqual([20 * 40 + 9]); expect(plan.lights[0]).toEqual({ x: 17, y: 13 });
    expect(farmMiniaturePlan('', registry, { x: 17, y: 13 })).not.toBeNull(); expect(farmMiniaturePlan('', registry)).toBeNull();
  });
});

describe('a tree in front of a plot', () => {
  const context = () => ({ canvas: { width: 800, height: 800 }, globalAlpha: 1, save: vi.fn(), restore: vi.fn(), clip: vi.fn() }) as unknown as CanvasRenderingContext2D;
  const tree = (tileX: number, tileY: number, draw: () => void, opened?: boolean): WorldDepthItem => ({ footY: (tileY + 1) * 16, tie: `resource:${tileX}`, draw, place: { x: tileX * 16 + 8, projection: 0 }, ...(opened === undefined ? {} : { opened }),
    cover: () => ({ asset: {}, frame: { width: 48, height: 64 }, left: tileX * 16 - 16, top: (tileY + 1) * 16 - 64, scale: 1 }) as never });
  const run = (items: WorldDepthItem[], player = { x: 0, y: 0 }) => { vi.stubGlobal('Path2D', class { rect() {} ellipse() {} }); try { return openFarmPlotCover(items, plots, () => 0, player, { context: context(), cameraX: 0, cameraY: 0, scale: 1 }); } finally { vi.unstubAllGlobals(); } };
  const times = (item: WorldDepthItem, draw: ReturnType<typeof vi.fn>) => { vi.stubGlobal('Path2D', class { rect() {} ellipse() {} }); try { draw.mockClear(); item.draw(); } finally { vi.unstubAllGlobals(); } return draw.mock.calls.length; };
  it('is seen through where it hides the farm; one behind or beside it stays whole', () => {
    const draw = vi.fn(), front = tree(22, 34, draw), behind = tree(22, 26, draw), aside = tree(30, 34, draw), south = tree(22, 40, draw);
    expect(run([behind, front, aside, south])).toBe(1);
    expect([times(front, draw), times(behind, draw), times(aside, draw), times(south, draw)]).toEqual([3, 1, 1, 1]);
  });
  it('is seen through where a finished picture of many trees hides it', () => {
    const draw = vi.fn(), wood = (top: number): WorldDepthItem => ({ ...tree(22, 34, draw), cover: () => ({ left: 300, right: 420, top, bottom: top + 166, opaque: () => true, open: (touches, masked) => { for (const y of [0, 150]) { const part = { left: 340, right: 372, top: top + y, bottom: top + y + 16 }; if (touches(part)) masked(draw); else draw(); } } }) });
    const front = wood(470), south = wood(620);
    expect(run([front, south])).toBe(1);
    // One piece lies over the plot and is drawn through the mask, the other further south as ever.
    expect([times(front, draw), times(south, draw)]).toEqual([4, 1]);
  });
  it('leaves the opening round the player alone while they stand beside the plot', () => {
    const draw = vi.fn(), one = tree(22, 34, draw, true), two = tree(22, 34, draw, true);
    run([one], { x: 400, y: 600 }); expect(times(one, draw)).toBe(1);
    run([two], { x: 22 * 16, y: 30 * 16 }); expect(times(two, draw)).toBe(3);
  });
});
