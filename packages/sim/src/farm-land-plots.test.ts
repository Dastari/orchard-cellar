import { describe, expect, it } from 'vitest';
import { FARM_BLOCK as B, farmLand, farmLevelAt, type FarmIsland } from './farm-land.js';
import { drawnIsland, liveIsland, northStair } from './farm-land-island.fixture.js';
import { FARM_PLOT, farmBuildRefusal, farmFreeStrip, farmPlotOver, farmPlotRefusal, islandTileOpen, type FarmPlotPlace, type IslandTile, type PlotIsland } from './farm-land-plots.js';
import { terrainTransitionConnects, type TerrainTransition } from './terrain-elevation.js';

const names = { g: 'meadow', w: 'freshwater', r: 'paving', s: 'water', i: 'ground:ice' };
const rows = (row: string, n = 24): string[] => Array.from({ length: n }, () => row);
const meadow = rows('g'.repeat(24));

describe('walking over farms on the island', () => {
  it('is as free with a plot over every stair of the map as without, on foot and by boat', () => {
    const island = liveIsland(), { width, height } = island, bare = { ...island, tree: () => null }, plots = island.stairs.map(({ lowerTileX, lowerTileY }, n) => ({ tileX: lowerTileX - n % FARM_PLOT, tileY: lowerTileY - n % 4 }));
    const ends = new Map<number, TerrainTransition[]>();
    for (const stair of island.stairs) for (const at of [stair.lowerTileY * width + stair.lowerTileX, stair.upperTileY * width + stair.upperTileX]) ends.set(at, [...ends.get(at) ?? [], stair]);
    // Plots that hold the middle of a stair, found by place: a search through all of them for each tile would take long.
    const near = new Map<number, FarmPlotPlace[]>(), cell = (x: number, y: number): number => Math.floor(y / FARM_PLOT) * width + Math.floor(x / FARM_PLOT);
    for (const plot of plots) for (const at of new Set([0, FARM_PLOT - 1].flatMap(j => [0, FARM_PLOT - 1].map(i => cell(plot.tileX + i, plot.tileY + j))))) near.set(at, [...near.get(at) ?? [], plot]);
    /** Every tile with the number of the part of the island it can be reached from; 0 where nobody can stand. */
    const reach = (land: FarmIsland, farms: boolean, boat: boolean): Int32Array => {
      const part = new Int32Array(width * height), open = Uint8Array.from(part, (_, i) => { const x = i % width, y = Math.floor(i / width); return Number(islandTileOpen(land, farms ? near.get(cell(x, y)) ?? [] : [], x, y, boat)); });
      let n = 0;
      for (let start = 0; start < part.length; start += 1) {
        if (open[start] === 0 || part[start] !== 0) continue;
        part[start] = n += 1;
        for (const queue = [start]; queue.length > 0;) {
          const at = queue.pop()!, x = at % width, y = Math.floor(at / width), level = land.level(x, y);
          for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
            const nx = x + dx, ny = y + dy, next = ny * width + nx;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height || open[next] === 0 || part[next] !== 0) continue;
            const to = land.level(nx, ny);
            if (level !== to && (boat || !(ends.get(at) ?? []).some(stair => terrainTransitionConnects(stair, x, y, level, nx, ny, to)))) continue;
            part[next] = n; queue.push(next);
          }
        }
      }
      return part;
    };
    for (const boat of [false, true]) {
      const without = reach(bare, false, boat);
      expect(reach(bare, true, boat).every((part, i) => part === without[i]), boat ? 'by boat' : 'on foot').toBe(true);
    }
    // With its trees the island only gets more open: whatever was joined stays joined.
    const before = reach(island, false, false), after = reach(island, true, false), now = new Map<number, number>();
    let closed = 0, opened = 0;
    before.forEach((part, i) => {
      if (part === 0) { if (after[i] !== 0) opened += 1; return; }
      if (after[i] === 0 || (now.get(part) ?? after[i]) !== after[i]) closed += 1;
      now.set(part, after[i]!);
    });
    expect(closed).toBe(0);
    expect(opened).toBeGreaterThan(20);
  });
  it('knows the farm one stands on', () => {
    const plots = [{ tileX: 10, tileY: 10, who: 'a' }, { tileX: 15, tileY: 10, who: 'b' }];
    expect([[9, 10], [10, 10], [14, 14], [15, 14], [15, 15]].map(([x, y]) => farmPlotOver(plots, x!, y!)?.who ?? null)).toEqual([null, 'a', 'a', 'b', null]);
  });
});

describe('where a plot may lie', () => {
  const at = (island: PlotIsland, tileX = 10, tileY = 10, places: readonly IslandTile[] = [], taken: readonly FarmPlotPlace[] = []): string | null => farmPlotRefusal(island, { tileX, tileY }, places, taken);
  it('says why not', () => {
    const land = drawnIsland(meadow, names);
    expect(at(land)).toBeNull();
    expect(at(drawnIsland(rows('gggggggggggggrgggggggggg'), names))).toBe('road');
    expect(at(land, 10, 10, [{ tileX: 17, tileY: 12 }])).toBe('place');
    expect(at(land, 10, 10, [{ tileX: 18, tileY: 12 }])).toBeNull();
    expect(at(land, 10, 10, [], [{ tileX: 14, tileY: 14 }])).toBe('taken');
    expect(at(land, 10, 10, [], [{ tileX: 15, tileY: 10 }])).toBeNull();
    expect(at(drawnIsland(rows('ggggggggggggwwwggggggggg'), names))).toBe('wet');
    expect(at(drawnIsland(rows('gggggggggggggwwggggggggg'), names))).toBeNull();
    expect(at(drawnIsland(meadow.map((row, y) => y >= 10 && y < 15 ? 'wwwwwwwwwwgggggwwwwwwwww' : 'w'.repeat(24)), names))).toBe('no_way_in');
    expect(at({ ...land, fixed: (x, y) => x === 12 && y === 12 })).toBe('place');
  });
});

describe('building on a farm', () => {
  const plot = { tileX: 10, tileY: 10 }, X = plot.tileX * B, Y = plot.tileY * B;
  const cliff = farmLand(drawnIsland(meadow, names, rows('', 24).map((_, y) => y < 13 ? '1'.repeat(24) : '.'.repeat(24)), northStair(1, 11, 13)), X, Y, 40, 40);
  const foot = (x: number, y: number, size = 2): { x: number; y: number }[] => Array.from({ length: size * size }, (_, i) => ({ x: x + i % size, y: y + Math.floor(i / size) }));
  it('leaves one free tile inside the line, and none between joined plots', () => {
    expect(farmFreeStrip([plot], X, Y + 20)).toBe(true);
    expect(farmFreeStrip([plot], X + 1, Y + 20)).toBe(false);
    expect(farmFreeStrip([plot], X + 39, Y + 20)).toBe(true);
    expect(farmFreeStrip([plot, { tileX: 15, tileY: 10 }], X + 39, Y + 20)).toBe(false);
    expect(farmFreeStrip([plot, { tileX: 15, tileY: 10 }], X + 39, Y)).toBe(true);
    let room = 0;
    for (let y = 0; y < 40; y += 1) for (let x = 0; x < 40; x += 1) if (!farmFreeStrip([plot], X + x, Y + y)) room += 1;
    expect(room).toBe(38 * 38);
  });
  it('has 40 x 40 tiles of ground whatever cliff lies in it, and the rock takes none of them', () => {
    const wide = rows('g'.repeat(64), 64);
    for (const south of [false, true]) for (const step of [1, 2, 3]) {
      let high = 0, columns = 0;
      for (let tileY = 12; tileY < 50; tileY += 9) for (let tileX = 6; tileX < 56; tileX += 9) {
        // Two rows of the island on one side of the cliff, three on the other.
        const heights = wide.map((_, y) => (y < tileY + 2 === south ? '.' : String(step)).repeat(64)), land = farmLand(drawnIsland(wide, names, heights), tileX * B, tileY * B, 40, 40), where = `${south ? 'south' : 'north'} ${step} at ${tileX},${tileY}`;
        expect(land.levels, where).toHaveLength(1600);
        let free = 0, foot = 0;
        for (let x = land.x; x < land.x + 40; x += 1) {
          let behind = 0;
          for (let y = land.y; y < land.y + 40; y += 1) {
            const level = farmLevelAt(land, x, y);
            expect(level === 0 || level === step, where).toBe(true);
            if (level === (south ? 0 : step)) behind += 1;
            const no = farmBuildRefusal(land, [{ tileX, tileY }], [{ x, y }]);
            if (no === null) free += 1; else if (no === 'foot') foot += 1;
          }
          // The edge bends, so a column has a few rows more or less than two times eight.
          expect(Math.abs(behind - 2 * B), where).toBeLessThanOrEqual(5);
          high += behind; columns += 1;
        }
        // The rows that a rise in the south hides from the eye are land like any other.
        expect(free + foot, where).toBe(38 * 38);
        // Only the stony row at the foot is lost: a tile for each column, and a few where the edge bends.
        expect(foot, where).toBeGreaterThanOrEqual(38);
        expect(foot, where).toBeLessThan(75);
      }
      expect(Math.abs(high / columns - 2 * B)).toBeLessThan(1);
    }
  });
  it('is refused over an edge, on a stair, in water and at the line, each with its reason', () => {
    expect(farmBuildRefusal(cliff, [plot], foot(X + 30, Y + 5))).toBeNull();
    expect(farmBuildRefusal(cliff, [plot], foot(X + 30, Y + 34))).toBeNull();
    let edge = Y;
    while (cliff.levels[(edge - Y) * 40 + 30] === 1) edge += 1;
    expect(farmBuildRefusal(cliff, [plot], [{ x: X + 30, y: edge - 1 }, { x: X + 30, y: edge }])).toBe('edge');
    const { lowerTileX: x, lowerTileY: y } = cliff.stairs[0]!;
    expect(farmBuildRefusal(cliff, [plot], [{ x, y }])).toBe('stair');
    expect(farmBuildRefusal(cliff, [plot], foot(X, Y + 5))).toBe('strip');
    expect(farmBuildRefusal(cliff, [plot], foot(X - 4, Y + 5))).toBe('line');
    expect(farmBuildRefusal(farmLand(drawnIsland(rows('w'.repeat(24)), names), X, Y, 40, 40), [plot], foot(X + 9, Y + 9))).toBe('water');
    expect(farmBuildRefusal(farmLand(drawnIsland(rows('i'.repeat(24)), names), X, Y, 40, 40), [plot], foot(X + 9, Y + 9))).toBe('ice');
  });
});
