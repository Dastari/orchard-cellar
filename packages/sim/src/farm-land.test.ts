import { describe, expect, it } from 'vitest';
import { FARM_BLOCK as B, farmKindAt, farmCliffFoot, farmEdgeSides, farmLand, farmLevelAt, type FarmLand } from './farm-land.js';
import { drawnIsland, liveIsland, northStair } from './farm-land-island.fixture.js';
import { hash2 } from './farm-land-noise.js';
import { FARM_LAND_BIOMES, farmLandRule } from './farm-land-rules.js';
import { FARM_PLOT, farmBuildRefusal, farmPieces, farmPlotRefusal } from './farm-land-plots.js';
import { readFarmLand, writeFarmLand } from './farm-land-record.js';
import { rampPlacementFindings } from './terrain-elevation.js';

interface CpuTime { readonly user: number; readonly system: number }
declare const process: { threadCpuUsage(since?: CpuTime): CpuTime };
const island = liveIsland(), SIZE = FARM_PLOT * B;
const grow = (tileX: number, tileY: number): FarmLand => farmLand(island, tileX * B, tileY * B, SIZE, SIZE), grown = new Map<string, FarmLand>();
const plotLand = (tileX: number, tileY: number): FarmLand => {
  const key = `${tileX},${tileY}`, land = grown.get(key) ?? grow(tileX, tileY);
  grown.set(key, land);
  return land;
};
/** Plots strewn over the whole map, the volcanic island too. */
const strewn = (wanted: number): readonly { readonly tileX: number; readonly tileY: number }[] => {
  const found = [];
  for (let i = 0; found.length < wanted && i < 50_000; i += 1) {
    const [x, y, w, h] = i % 6 === 0 ? [620, 60, 170, 165] as const : [70, 280, 500, 280] as const, plot = { tileX: x + Math.floor(hash2(i, 1, 9) * w), tileY: y + Math.floor(hash2(i, 2, 9) * h) };
    if (farmPlotRefusal(island, plot, []) === null) found.push(plot);
  }
  return found;
};
/** The same tiles of two pieces of land. */
const same = (one: FarmLand, two: FarmLand): void => {
  const x0 = Math.max(one.x, two.x), y0 = Math.max(one.y, two.y), x1 = Math.min(one.x + one.width, two.x + two.width), y1 = Math.min(one.y + one.height, two.y + two.height);
  expect(x1 > x0 && y1 > y0).toBe(true);
  const read = (land: FarmLand): unknown => {
    const inside = ({ x, y }: { x: number; y: number }): boolean => x >= x0 && y >= y0 && x < x1 && y < y1, tiles = [];
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) tiles.push(`${farmKindAt(land, x, y)} ${farmLevelAt(land, x, y)}`);
    return [tiles, land.trees.filter(inside), land.things.filter(inside), land.stairs.filter(s => inside({ x: s.lowerTileX, y: s.lowerTileY }))];
  };
  expect(read(one)).toEqual(read(two));
};

describe('land rules', () => {
  it('has a rule for every biome of the map', () => {
    expect(FARM_LAND_BIOMES.filter(kind => farmLandRule(kind) === null)).toEqual([]);
    for (const kind of FARM_LAND_BIOMES) { const { becomes } = farmLandRule(kind)!; if (becomes !== undefined) expect(farmLandRule(becomes), kind).not.toBeNull(); }
  });
  it('knows water, ice and roads for what they are, and nothing it has no row for', () => {
    expect(farmLandRule('water:lagoon')).toMatchObject({ walk: false, build: false, fish: true, dry: false });
    expect(farmLandRule('water:lava')).toMatchObject({ walk: false, fish: false });
    expect(farmLandRule('ground:ice')).toMatchObject({ walk: true, build: false, dry: false });
    expect(farmLandRule('path:snow.road')).toMatchObject({ inPlot: false, walk: true });
    // The painter's oasis is water, the map's is a meadow.
    expect(farmLandRule('water:oasis')!.walk).toBe(false);
    expect(farmLandRule('oasis')!.walk).toBe(true);
    for (const name of ['moon', 'ground:moon', 'water:', 'sky:grass', 'toString', 'ground:toString']) expect(farmLandRule(name), name).toBeNull();
  });
  it('ploughs grass, bare earth and ash, and wants a bed on sand and frozen ground', () => {
    const plough = (names: string): readonly string[] => [...new Set(names.split(' ').map(name => farmLandRule(name)!.plough))];
    expect(plough('meadow forest savanna oasis dirt_terrace volcanic_ash ground:dry ground:dirt ground:ash')).toEqual(['soil']);
    expect(plough('beach desert desert_shore ground:snow ground:frozen ground:dunes')).toEqual(['bed']);
    expect(plough('freshwater lava paving ground:ice path:green.road')).toEqual(['none']);
  });
  it('refuses an island with land it has no rule for', () => {
    expect(() => farmLand(drawnIsland(['??????'], { '?': 'moon' }), 0, 0, 8, 8)).toThrow('farm_land_without_rule:moon');
  });
});

describe('farm land of the live island', () => {
  const plots = strewn(40);
  it('gives the same tiles whatever piece is asked for, so all eight neighbours meet without a seam', () => {
    expect(plots).toHaveLength(40);
    for (const { tileX, tileY } of [...plots.slice(0, 6), { tileX: 418, tileY: 346 }, { tileX: 368, tileY: 340 }]) {
      const own = plotLand(tileX, tileY), wide = farmLand(island, tileX * B - 9, tileY * B - 9, SIZE + 18, SIZE + 18);
      same(own, wide);
      for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const) same(farmLand(island, (tileX + dx * FARM_PLOT) * B, (tileY + dy * FARM_PLOT) * B, SIZE, SIZE), wide);
    }
  }, 60_000);
  it('tells the story of the frame: water, height and trees of each island tile are found in its block', () => {
    for (const { tileX, tileY } of plots) {
      const land = plotLand(tileX, tileY);
      for (let n = 0; n < FARM_PLOT * FARM_PLOT; n += 1) {
        const x = tileX + n % FARM_PLOT, y = tileY + Math.floor(n / FARM_PLOT), first = land.trees.filter(tree => Math.floor(tree.x / B) === x && Math.floor(tree.y / B) === y).length;
        const wetTile = farmLandRule(island.kind(x, y))!.over === 'water';
        let wet = 0, high = 0;
        for (let j = 0; j < B; j += 1) for (let i = 0; i < B; i += 1) { if (farmLandRule(farmKindAt(land, x * B + i, y * B + j))!.over === 'water') wet += 1; if (farmLevelAt(land, x * B + i, y * B + j) === island.level(x, y)) high += 1; }
        if (wetTile) expect(wet, `water ${x},${y}`).toBeGreaterThan(0); else expect(wet, `land ${x},${y}`).toBeLessThan(48);
        expect(high, `height ${x},${y}`).toBeGreaterThan(24);
        if (island.tree(x, y) !== null && !wetTile) expect(first, `tree ${x},${y}`).toBeGreaterThan(0);
      }
    }
  });
  it('lets the owner get to every piece of land with own stairs and a boat, and leaves more than half of every plot to build on', () => {
    for (const plot of plots) {
      const land = plotLand(plot.tileX, plot.tileY), where = `${plot.tileX},${plot.tileY}`;
      expect(farmPieces(land, { built: true }), where).toHaveLength(1);
      let room = 0;
      for (let y = land.y; y < land.y + SIZE; y += 1) for (let x = land.x; x < land.x + SIZE; x += 1) if (farmBuildRefusal(land, [plot], [{ x, y }]) === null) room += 1;
      expect(room, where).toBeGreaterThan(SIZE * SIZE * .45);
      expect(room, where).toBeLessThanOrEqual(38 * 38);
    }
  });
  it('has no crumbs: no spot of land smaller than five by five, but where a shore, a road or a cliff cuts it', () => {
    const land = farmLand(island, 310 * B, 366 * B, 96, 96), seen = new Set<number>(), spots: number[] = [];
    for (let start = 0; start < land.ground.length; start += 1) {
      if (seen.has(start)) continue;
      seen.add(start);
      const queue = [start];
      let size = 0, cut = false;
      while (queue.length > 0) {
        const at = queue.pop()!, x = at % land.width, y = Math.floor(at / land.width);
        size += 1;
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
          const next = ny * land.width + nx;
          if (nx < 0 || ny < 0 || nx >= land.width || ny >= land.height || farmLandRule(land.kinds[land.ground[next]!]!)!.over !== undefined) { cut = true; continue; }
          if (land.ground[next] === land.ground[at] && !seen.has(next)) { seen.add(next); queue.push(next); }
        }
      }
      if (!cut) spots.push(size);
    }
    expect(spots.filter(size => size < 25)).toEqual([]);
  });
  it('keeps every stair of the island, once, on straight cliff and three tiles wide', () => {
    const groups = island.stairs.filter(s => !island.stairs.some(o => o.contourLevel === s.contourLevel && o.lowerTileY === s.lowerTileY && o.lowerTileX === s.lowerTileX - 1));
    expect(groups.length).toBeGreaterThan(15);
    for (const { lowerTileX, lowerTileY, contourLevel } of groups) {
      const land = farmLand(island, (lowerTileX - 2) * B, (lowerTileY - 3) * B, 6 * B, 6 * B), lanes = land.stairs.filter(s => s.contourLevel === contourLevel && Math.abs(s.lowerTileX - (lowerTileX + 1) * B) <= 14 && Math.abs(s.lowerTileY - lowerTileY * B) <= B), where = `${contourLevel}: ${lowerTileX},${lowerTileY}`;
      expect(lanes, where).toHaveLength(3);
      for (const s of lanes) { expect(farmLevelAt(land, s.lowerTileX, s.lowerTileY), where).toBe(contourLevel - 1); expect(farmLevelAt(land, s.upperTileX, s.upperTileY), where).toBe(contourLevel); }
      expect(rampPlacementFindings(lanes, (x, y) => farmLevelAt(land, x, y)), where).toEqual([]);
    }
  });
  it('is stored in less than a kilobyte and comes back tile for tile', () => {
    for (const { tileX, tileY } of plots) {
      const land = plotLand(tileX, tileY), bytes = writeFarmLand(land);
      expect(bytes.length).toBeLessThan(1024);
      expect(readFarmLand(bytes)).toEqual({ ...land, things: [] });
      expect(readFarmLand(bytes.subarray(0, -1))).toBeNull();
    }
    expect(readFarmLand(Uint8Array.of(9, 1, 2))).toBeNull();
  });
  it('is quick enough to work out while a deed is held over the map', () => {
    // The time this thread really works. The clock on the wall also counts the wait for a processor that other jobs hold.
    const start = process.threadCpuUsage();
    for (const { tileX, tileY } of plots.slice(0, 12)) grow(tileX, tileY);
    const { user, system } = process.threadCpuUsage(start);
    expect((user + system) / 1000 / 12).toBeLessThan(250);
  });
});

describe('shapes of the land', () => {
  const grass = Array.from({ length: 16 }, () => 'g'.repeat(16)), names = { g: 'meadow', w: 'freshwater', s: 'savanna', f: 'forest', r: 'paving', o: 'meadow' };
  const shape = (at: string, from: number, to: number): string[] => grass.map((row, y) => y >= from && y < to ? row.slice(0, 5) + at + row.slice(5 + at.length) : row);
  const levels = (land: FarmLand): ReadonlySet<number> => new Set(land.levels);

  it('makes a hollow below the land and terraces above it, all of them joined by the stairs of the island', () => {
    const hollow = farmLand(drawnIsland(grass, names, grass.map((_, y) => y >= 5 && y < 10 ? '.....------.....' : '................')), 24, 24, 80, 80);
    expect([...levels(hollow)].sort()).toEqual([-1, 0]);
    const steps = grass.map((_, y) => y < 6 ? '2222222222222222' : y < 9 ? '1111111111111111' : '................');
    const terraces = farmLand(drawnIsland(grass, names, steps, [...northStair(1, 7, 9), ...northStair(2, 8, 6)]), 40, 40, 40, 40);
    expect(levels(terraces)).toEqual(new Set([0, 1, 2]));
    expect(farmPieces(terraces)).toHaveLength(1);
    expect(farmPieces(farmLand(drawnIsland(grass, names, steps), 40, 40, 40, 40))).toHaveLength(3);
  });
  it('lets a brook fall over a cliff in its whole width, and brings water right up to the foot of one', () => {
    const brook = drawnIsland(shape('www', 0, 16), names, grass.map((_, y) => y < 8 ? '1111111111111111' : '................')), land = farmLand(brook, 32, 40, 48, 48);
    let falls = 0;
    for (let x = land.x; x < land.x + land.width; x += 1) for (let y = land.y; y < land.y + land.height - 1; y += 1) if (farmKindAt(land, x, y) === 'freshwater' && farmKindAt(land, x, y + 1) === 'freshwater' && farmLevelAt(land, x, y) > farmLevelAt(land, x, y + 1)) falls += 1;
    expect(falls).toBeGreaterThanOrEqual(14);
    const lake = farmLand(drawnIsland(grass.map((_, y) => y < 8 ? 'g'.repeat(16) : 'w'.repeat(16)), names, grass.map((_, y) => y < 8 ? '1111111111111111' : '................')), 40, 40, 40, 48);
    for (let x = lake.x; x < lake.x + lake.width; x += 1) { let foot = lake.y; while (farmLevelAt(lake, x, foot) === 1) foot += 1; expect(farmKindAt(lake, x, foot + 1)).toBe('freshwater'); }
  });
  it('gives a river three tiles of bank at most, and leaves a brook its water', () => {
    const wide = (tiles: number): number => {
      const land = farmLand(drawnIsland(shape('w'.repeat(tiles), 0, 16), names), 16, 40, 96, 40), counts = Array.from({ length: 40 }, (_, y) => Array.from({ length: 96 }, (_, x) => farmKindAt(land, 16 + x, 40 + y)).filter(kind => kind === 'freshwater').length);
      return counts.reduce((sum, n) => sum + n, 0) / 40;
    };
    expect(wide(1)).toBeGreaterThan(5);
    expect(wide(3)).toBeGreaterThan(16); expect(wide(3)).toBeLessThan(23);
    expect(wide(5)).toBeGreaterThan(32);
  });
  it('keeps a road narrow, whatever grows round it', () => {
    const land = farmLand(drawnIsland(shape('rr', 0, 16), names), 32, 40, 32, 32);
    for (let y = 40; y < 72; y += 1) { const wide = Array.from({ length: 32 }, (_, x) => farmKindAt(land, 32 + x, y)).filter(kind => kind === 'paving').length; expect(wide).toBeGreaterThanOrEqual(2); expect(wide).toBeLessThanOrEqual(8); }
  });
  it('grows a wood where the island has wood, one tree to a tile', () => {
    const wood = farmLand(drawnIsland(grass.map(() => 'f'.repeat(16)), names, [], [], 'f'), 40, 40, 40, 40);
    expect(wood.trees.length).toBeGreaterThan(130);
    expect(new Set(wood.trees.map(({ x, y }) => `${x},${y}`)).size).toBe(wood.trees.length);
  });
  it('shows a lone patch as a spot of five by five or more, or in a few places not at all', () => {
    const sizes = [];
    for (let y = 2; y < 13; y += 2) for (let x = 2; x < 13; x += 2) {
      const patch = farmLand(drawnIsland(grass.map((row, at) => at === y ? `${row.slice(0, x)}s${row.slice(x + 1)}` : row), names), (x - 1) * B, (y - 1) * B, 3 * B, 3 * B);
      sizes.push([...patch.ground].filter(at => patch.kinds[at] === 'savanna').length);
    }
    expect(sizes.filter(size => size > 0 && size < 25)).toEqual([]);
    expect(sizes.filter(size => size > 0).length).toBeGreaterThan(sizes.length * .8);
  });
  it('makes sideways stairs and ladders too', () => {
    const side = grass.map(() => '111111..........'), stair = { contourLevel: 1, kind: 'slope', direction: 'left', lowerTileX: 6, upperTileX: 5 } as const;
    const land = farmLand(drawnIsland(grass, names, side, [7, 8].map(y => ({ ...stair, lowerTileY: y, upperTileY: y }))), 24, 40, 48, 48);
    expect(land.stairs).toHaveLength(3);
    expect(farmPieces(land)).toHaveLength(1);
    expect(farmLand(drawnIsland(grass, names, side, [{ ...stair, kind: 'ladder', lowerTileY: 7, upperTileY: 7 }]), 24, 40, 48, 48).stairs).toHaveLength(1);
  });
  it('keeps natural ramps and side trails with their look and length through land generation and storage (BUG-199)', () => {
    const north = grass.map((_, y) => (y < 8 ? '1' : '.').repeat(16));
    const ramp1 = farmLand(drawnIsland(grass, names, north, [{ contourLevel: 1, kind: 'slope', direction: 'up', look: 'ramp', lowerTileX: 7, lowerTileY: 8, upperTileX: 7, upperTileY: 7 }]), 32, 32, 64, 64);
    expect(ramp1.stairs).toHaveLength(1);
    expect(ramp1.stairs[0]).toMatchObject({ kind: 'slope', direction: 'up', look: 'ramp' });
    expect(ramp1.stairs[0]!.long).toBeUndefined();
    expect(rampPlacementFindings(ramp1.stairs, (x, y) => farmLevelAt(ramp1, x, y))).toEqual([]);
    expect(readFarmLand(writeFarmLand(ramp1))).toEqual({ ...ramp1, things: [] });

    const ramp2 = farmLand(drawnIsland(grass, names, north, [7, 8].map(x => ({ contourLevel: 1, kind: 'slope', direction: 'up', look: 'ramp', lowerTileX: x, lowerTileY: 8, upperTileX: x, upperTileY: 7 }))), 32, 32, 64, 64);
    expect(ramp2.stairs).toHaveLength(2);
    expect(ramp2.stairs.every(s => s.look === 'ramp' && Number.isInteger(s.lowerTileX))).toBe(true);
    expect(rampPlacementFindings(ramp2.stairs, (x, y) => farmLevelAt(ramp2, x, y))).toEqual([]);
    expect(readFarmLand(writeFarmLand(ramp2))).toEqual({ ...ramp2, things: [] });

    const west = grass.map(() => '11111111........');
    const trail = farmLand(drawnIsland(grass, names, west, [7, 8].map(y => ({ contourLevel: 1, kind: 'slope', direction: 'left', look: 'trail', long: 6, lowerTileX: 8, lowerTileY: y, upperTileX: 7, upperTileY: y }))), 32, 32, 64, 64);
    expect(trail.stairs).toHaveLength(3);
    expect(trail.stairs.every(s => s.look === 'trail' && s.long === 6 && s.direction === 'left')).toBe(true);
    expect(rampPlacementFindings(trail.stairs, (x, y) => farmLevelAt(trail, x, y))).toEqual([]);
    expect(readFarmLand(writeFarmLand(trail))).toEqual({ ...trail, things: [] });

    const trailDefault = farmLand(drawnIsland(grass, names, grass.map(() => '........11111111'), [7, 8].map(y => ({ contourLevel: 1, kind: 'slope', direction: 'right', look: 'trail', lowerTileX: 7, lowerTileY: y, upperTileX: 8, upperTileY: y }))), 32, 32, 64, 64);
    expect(trailDefault.stairs).toHaveLength(3);
    expect(trailDefault.stairs.every(s => s.look === 'trail' && s.long === undefined && s.direction === 'right')).toBe(true);
    expect(rampPlacementFindings(trailDefault.stairs, (x, y) => farmLevelAt(trailDefault, x, y))).toEqual([]);
    expect(readFarmLand(writeFarmLand(trailDefault))).toEqual({ ...trailDefault, things: [] });

    // Legacy version 1 records without the per-stair style byte still decode cleanly.
    const plain = farmLand(drawnIsland(grass, names, north, northStair(1, 7, 8)), 32, 32, 64, 64);
    const v2 = writeFarmLand(plain);
    const v1Body: number[] = [1];
    // Strip the trailing 0 style byte from each of the 3 plain stairs (right before the 0 tree count byte).
    const stairStart = v2.length - 1 - plain.stairs.length * 6;
    v1Body.push(...v2.subarray(1, stairStart));
    for (let i = 0; i < plain.stairs.length; i += 1) v1Body.push(...v2.subarray(stairStart + i * 6, stairStart + i * 6 + 5));
    v1Body.push(0);
    expect(readFarmLand(Uint8Array.from(v1Body))).toEqual({ ...plain, things: [] });
  });
  it('never loses water, lava, a rock or a hollow, however small and wherever it lies', () => {
    // One of them every five tiles, so each lies differently in the wandering lines.
    const kinds = { ...names, l: 'lava' }, wide = 62, lost: string[] = [], dots = (ground: string, dot: string): string[] => Array.from({ length: wide }, (_, y) => Array.from({ length: wide }, (_, x) => x % 5 === 3 && y % 5 === 3 ? dot : ground).join(''));
    for (const dot of ['w', 'l', '1', '-'] as const) {
      const flat = dot === 'w' || dot === 'l', land = farmLand(flat ? drawnIsland(dots('g', dot), kinds) : drawnIsland(dots('g', 'g'), kinds, dots('.', dot)), B, B, (wide - 2) * B, (wide - 2) * B), sizes = new Map<string, number>();
      for (let y = land.y; y < land.y + land.height; y += 1) for (let x = land.x; x < land.x + land.width; x += 1) if (flat ? farmKindAt(land, x, y) !== 'meadow' : farmLevelAt(land, x, y) !== 0) { const at = `${Math.floor((x / B - 1) / 5)},${Math.floor((y / B - 1) / 5)}`; sizes.set(at, (sizes.get(at) ?? 0) + 1); }
      for (let i = 0; i < 144; i += 1) { const at = `${i % 12},${Math.floor(i / 12)}`, size = sizes.get(at) ?? 0; if (size < (flat ? 9 : 16)) lost.push(`${dot} ${at}: ${size}`); }
    }
    expect(lost).toEqual([]);
  });
  it('knows the edges of a cliff, their sides and where the rock ends below', () => {
    const rows = grass.map((_, y) => y >= 5 && y < 10 ? '.....22222......' : '................'), land = farmLand(drawnIsland(grass, names, rows), 24, 24, 80, 80), sides = new Set<string>();
    for (let y = 24; y < 104; y += 1) for (let x = 24; x < 104; x += 1) for (const side of farmEdgeSides(land, x, y)) {
      const foot = farmCliffFoot(land, x, y, side)!;
      sides.add(side);
      expect(foot).toMatchObject({ level: 0, drop: 2 });
      expect(Math.abs(foot.x - x) + Math.abs(foot.y - y)).toBe(1);
      expect(farmLevelAt(land, foot.x, foot.y)).toBe(0);
    }
    expect([...sides].sort()).toEqual(['down', 'left', 'right', 'up']);
    expect(farmEdgeSides(land, 60, 60)).toEqual([]);
    expect(farmEdgeSides(land, 24, 24)).toEqual([]);
    expect(farmCliffFoot(land, 103, 60, 'right')).toBeNull();
  });
});
