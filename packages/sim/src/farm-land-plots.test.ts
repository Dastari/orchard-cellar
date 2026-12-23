import { describe, expect, it } from 'vitest';
import { FARM_BLOCK as B, farmLand } from './farm-land.js';
import { drawnIsland, liveIsland, northStair } from './farm-land-island.fixture.js';
import { FARM_PLOT, farmBuildRefusal, farmFreeStrip, farmPlotAt, farmPlotLanes, type IslandTile, type PlotIsland, type TakenPlot } from './farm-land-plots.js';
import { farmLandRule } from './farm-land-rules.js';
import { terrainTransitionConnects } from './terrain-elevation.js';

const names = { g: 'meadow', w: 'freshwater', r: 'paving', s: 'water', i: 'ground:ice' };
const rows = (row: string, n = 24): string[] => Array.from({ length: n }, () => row);
const meadow = rows('g'.repeat(24));
const key = (x: number, y: number): string => `${x},${y}`;
const covers = (plot: { tileX: number; tileY: number }, x: number, y: number): boolean => x >= plot.tileX && y >= plot.tileY && x < plot.tileX + FARM_PLOT && y < plot.tileY + FARM_PLOT;

/** Where people get to on the island from a tile, with these farms on it. */
function walk(island: PlotIsland, start: readonly [number, number], taken: readonly TakenPlot[], box: readonly [number, number, number, number], swims = false): ReadonlySet<string> {
  const open = (x: number, y: number): boolean => x >= box[0] && y >= box[1] && x < box[2] && y < box[3] && !island.fixed?.(x, y)
    && (swims ? farmLandRule(island.kind(x, y))!.over === 'water' : farmLandRule(island.kind(x, y))!.walk)
    && taken.every(plot => !covers(plot, x, y) || (plot.lane ?? []).some(tile => tile.tileX === x && tile.tileY === y));
  const seen = new Set<string>();
  if (!open(...start)) return seen;
  seen.add(key(...start));
  for (const queue = [start]; queue.length > 0;) {
    const [x, y] = queue.pop()!, from = island.level(x, y);
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const nx = x + dx, ny = y + dy, to = island.level(nx, ny);
      if (seen.has(key(nx, ny)) || !open(nx, ny)) continue;
      if (from !== to && (swims || !island.stairs.some(stair => terrainTransitionConnects(stair, x, y, from, nx, ny, to)))) continue;
      seen.add(key(nx, ny)); queue.push([nx, ny]);
    }
  }
  return seen;
}

describe('ways across a plot', () => {
  it('leaves an open meadow whole', () => {
    expect(farmPlotLanes(drawnIsland(meadow, names), { tileX: 10, tileY: 10 })).toEqual({ land: [], water: [] });
  });

  const live = liveIsland();
  it('keeps every stair of the live island open, whichever way a plot is laid over it', () => {
    let plots = 0, lanes = 0;
    for (const stair of live.stairs) for (const [dx, dy] of [[-2, -2], [-4, -3], [0, -1], [-1, -4]] as const) {
      const plot = { tileX: stair.lowerTileX + dx, tileY: stair.lowerTileY + dy }, found = farmPlotAt(live, plot, []);
      if (found.refused !== null) continue;
      plots += 1;
      if (found.lane.length > 0) lanes += 1;
      const box = [plot.tileX - 12, plot.tileY - 12, plot.tileX + 17, plot.tileY + 17] as const, x = plot.tileX, y = plot.tileY;
      for (const at of [[x - 1, y], [x - 1, y + 4], [x + 5, y], [x + 5, y + 4], [x, y - 1], [x + 4, y - 1], [x, y + 5], [x + 4, y + 5]] as const) {
        const taken = [{ ...plot, lane: found.lane }], before = walk(live, at, [], box), after = walk(live, at, taken, box);
        if (after.size <= 4) continue;
        for (const tile of before) {
          const [tx, ty] = tile.split(',').map(Number) as [number, number];
          // Two or three tiles between plot and water lead nowhere.
          if (!covers(plot, tx, ty) && !after.has(tile)) expect(walk(live, [tx, ty], taken, box).size, `plot ${key(x, y)}: from ${key(...at)} to ${tile}`).toBeLessThan(4);
        }
      }
    }
    expect(plots).toBeGreaterThan(100);
    expect(lanes).toBeGreaterThan(80);
  });

  const high = rows('', 24).map((_, y) => y < 12 ? '1'.repeat(24) : '.'.repeat(24)), hill = drawnIsland(meadow, names, high, northStair(1, 11, 12));
  it('runs over a stair, two tiles wide', () => {
    const lanes = farmPlotLanes(hill, { tileX: 9, tileY: 9 })!;
    for (const tileX of [11, 12]) for (const tileY of [11, 12]) expect(lanes.land).toContainEqual({ tileX, tileY });
    expect(lanes.land.length).toBeLessThanOrEqual(12);
    expect(lanes.land.length).toBeGreaterThanOrEqual(8);
  });
  it('is not needed where another stair is near', () => {
    expect(farmPlotLanes(drawnIsland(meadow, names, high, [...northStair(1, 11, 12), ...northStair(1, 16, 12)]), { tileX: 9, tileY: 9 })!.land).toEqual([]);
  });
  it('stays open when four farms lie round one stair', () => {
    const box = [0, 0, 24, 24] as const;
    for (const order of [[0, 1, 2, 3], [3, 1, 0, 2], [2, 0, 3, 1]]) {
      // They meet at the stair (11 and 12): two above the cliff, two below it.
      const corners = [{ tileX: 7, tileY: 7 }, { tileX: 12, tileY: 7 }, { tileX: 7, tileY: 12 }, { tileX: 12, tileY: 12 }], taken: TakenPlot[] = [];
      for (const at of order) {
        const plot = corners[at]!, found = farmPlotAt(hill, plot, [], taken);
        expect(found.refused).toBeNull();
        taken.push({ ...plot, lane: found.refused === null ? found.lane : [] });
        expect(walk(hill, [1, 1], taken, box).has('1,22'), `${order.join('')} after ${taken.length}`).toBe(true);
      }
    }
  });
  it('keeps the gap between a cliff and the water, and the water between two shores', () => {
    // Cliff to the west, a river to the east, five tiles of land between them; then the river itself, three wide between rocks.
    const gap = drawnIsland(rows('gggggggggwwwwwwwwwwwwwww'), names, rows('1111....................'));
    const lane = farmPlotLanes(gap, { tileX: 4, tileY: 9 })!;
    expect(lane.land).toHaveLength(10);
    expect(new Set(lane.land.map(({ tileY }) => tileY)).size).toBe(5);
    const river = drawnIsland(rows('ggggggggggwwwggggggggggg'), names), over = farmPlotLanes(river, { tileX: 9, tileY: 9 })!;
    expect(over.land).toEqual([]);
    expect(new Set(over.water.map(({ tileY }) => tileY))).toEqual(new Set([9, 10, 11, 12, 13]));
    const taken = [{ tileX: 9, tileY: 9, lane: over.water }];
    expect(walk(river, [11, 2], taken, [0, 0, 24, 24], true).has('11,20')).toBe(true);
  });
  it('is asked again for the plot that closes the last way', () => {
    // A strip of land eleven wide between two waters. One plot leaves room beside it; the second would close the strip.
    const strip = drawnIsland(rows('wwwwwwgggggggggggwwwwwww'), names), box = [0, 0, 24, 24] as const, first = { tileX: 6, tileY: 9 }, second = { tileX: 12, tileY: 9 };
    expect(farmPlotLanes(strip, first)!.land).toEqual([]);
    expect(farmPlotLanes(strip, second, [first])!.land).toEqual([]);
    const third = { tileX: 11, tileY: 14 }, lane: readonly IslandTile[] = farmPlotLanes(strip, third, [first, second])!.land;
    expect(lane.length).toBeGreaterThan(0);
    expect(walk(strip, [8, 1], [first, second, { ...third, lane }], box).has('8,22')).toBe(true);
  });
});

describe('where a plot may lie', () => {
  const at = (island: PlotIsland, tileX = 10, tileY = 10, places: readonly IslandTile[] = [], taken: readonly TakenPlot[] = []): string | null => farmPlotAt(island, { tileX, tileY }, places, taken).refused;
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
