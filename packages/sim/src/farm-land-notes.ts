/**
 * What the deed says about a place: which waters, woods and cliffs the farm would have and where, how much of it can be built on and what grows in its ground
 * (wiki: Roadmap/Farms From the Land). Facts only; the words are made where they are shown.
 */
import { FARM_BLOCK, farmEdgeSides, farmKindAt, type FarmIsland, type FarmLand } from './farm-land.js';
import { FARM_FREE_STRIP, FARM_PLOT, farmBuildRefusal, type FarmPlotPlace } from './farm-land-plots.js';
import { farmLandRule } from './farm-land-rules.js';

export type FarmSide = 'north' | 'north_east' | 'east' | 'south_east' | 'south' | 'south_west' | 'west' | 'north_west' | 'middle' | 'scattered' | 'everywhere';
export type FarmFeature = 'river' | 'lake' | 'sea' | 'lava' | 'wood' | 'cliff' | 'stair';
export interface FarmNote { readonly feature: FarmFeature; readonly side: FarmSide }
export interface FarmPlotNotes {
  /** Water first, then woods and cliffs. */
  readonly notes: readonly FarmNote[];
  /** Tiles one can build on, and how many there would be on open land. */
  readonly free: number; readonly most: number;
  /** Of the free tiles: crops grow in the ground itself. The rest wants beds or a greenhouse. */
  readonly soil: number;
  readonly trees: number;
}

const SIZE = FARM_PLOT * FARM_BLOCK;
const SEA: ReadonlySet<string> = new Set(['water', 'water:sea']);
/** A river is at most this wide, in farm tiles; wider fresh water is a lake. */
const RIVER_WIDE = 34;
/** Smaller waters and woods are not worth a line. */
const LEAST_TILES = 24, LEAST_TREES = 12, LEAST_EDGE = 8;

/** Where a set of points lies in a square of side `size`: at a side, in the middle, here and there, or all over it. */
export function farmSideOf(points: readonly { readonly x: number; readonly y: number }[], size: number): FarmSide {
  const thirds = new Uint32Array(9);
  let x = 0, y = 0, x0 = size, x1 = 0, y0 = size, y1 = 0;
  for (const point of points) { x0 = Math.min(x0, point.x); x1 = Math.max(x1, point.x); y0 = Math.min(y0, point.y); y1 = Math.max(y1, point.y); x += point.x + .5; y += point.y + .5; thirds[Math.min(2, Math.floor(point.y * 3 / size)) * 3 + Math.min(2, Math.floor(point.x * 3 / size))]! += 1; }
  const even = points.length / 9;
  if (thirds.every(count => count > even * .35)) return 'everywhere';
  const right = x / points.length / size - .5, down = y / points.length / size - .5, far = Math.max(Math.abs(right), Math.abs(down));
  if (far < .1) return thirds[4]! >= even || Math.max(x1 - x0, y1 - y0) * 2 < size ? 'middle' : 'scattered';
  const across = Math.abs(right) > far * .5 ? right > 0 ? 'east' : 'west' : '', along = Math.abs(down) > far * .5 ? down > 0 ? 'south' : 'north' : '';
  return (across !== '' && along !== '' ? `${along}_${across}` : `${along}${across}`) as FarmSide;
}

/** `land` is the land of the plot, or more. The island tells how wide a water is that goes on beyond the line. */
export function farmPlotNotes(land: FarmLand, plot: FarmPlotPlace, island: Pick<FarmIsland, 'kind'>): FarmPlotNotes {
  const left = plot.tileX * FARM_BLOCK, top = plot.tileY * FARM_BLOCK, found: Record<'fresh' | 'sea' | 'lava' | 'cliff', { x: number; y: number }[]> = { fresh: [], sea: [], lava: [], cliff: [] };
  const isFresh = (kind: string): boolean => farmLandRule(kind)!.over === 'water' && !SEA.has(kind), beyond = (x: number, y: number): boolean => isFresh(island.kind(plot.tileX + Math.floor(x / FARM_BLOCK), plot.tileY + Math.floor(y / FARM_BLOCK)));
  let free = 0, soil = 0;
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
    const kind = farmKindAt(land, left + x, top + y), rule = farmLandRule(kind)!;
    if (rule.over === 'lava') found.lava.push({ x, y });
    else if (rule.over === 'water') found[SEA.has(kind) ? 'sea' : 'fresh'].push({ x, y });
    if (farmEdgeSides(land, left + x, top + y).length > 0) found.cliff.push({ x, y });
    if (farmBuildRefusal(land, [plot], [{ x: left + x, y: top + y }]) === null) { free += 1; if (rule.plough === 'soil') soil += 1; }
  }
  const notes: FarmNote[] = [], add = (feature: FarmFeature, points: readonly { readonly x: number; readonly y: number }[], least: number): void => { if (points.length >= least) notes.push({ feature, side: farmSideOf(points, SIZE) }); };
  add(riverLike(found.fresh, (x, y) => isFresh(farmKindAt(land, left + x, top + y)), beyond) ? 'river' : 'lake', found.fresh, LEAST_TILES);
  add('sea', found.sea, LEAST_TILES);
  add('lava', found.lava, LEAST_TILES);
  const trees = land.trees.map(({ x, y }) => ({ x: x - left, y: y - top })).filter(({ x, y }) => x >= 0 && y >= 0 && x < SIZE && y < SIZE);
  add('wood', trees, LEAST_TREES);
  add('cliff', found.cliff, LEAST_EDGE);
  const stairs = land.stairs.map(({ lowerTileX, lowerTileY }) => ({ x: lowerTileX - left, y: lowerTileY - top })).filter(({ x, y }) => x >= 0 && y >= 0 && x < SIZE && y < SIZE);
  add('stair', stairs, 1);
  return { notes, free, most: (SIZE - 2 * FARM_FREE_STRIP) ** 2, soil, trees: trees.length };
}
/** Running water is narrow one way and goes on over the line the other way. */
function riverLike(tiles: readonly { readonly x: number; readonly y: number }[], fresh: (x: number, y: number) => boolean, beyond: (x: number, y: number) => boolean): boolean {
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < SIZE && y < SIZE;
  const run = (x: number, y: number, dx: number, dy: number): { readonly long: number; readonly cut: boolean } => {
    let long = 1, cut = false;
    for (const turn of [1, -1]) {
      let i = turn;
      while (inside(x + dx * i, y + dy * i) && fresh(x + dx * i, y + dy * i)) i += turn;
      long += Math.abs(i) - 1;
      if (inside(x + dx * i, y + dy * i)) continue;
      cut = true;
      for (let far = 0; far < RIVER_WIDE && beyond(x + dx * (i + turn * far), y + dy * (i + turn * far)); far += FARM_BLOCK) long += FARM_BLOCK;
    }
    return { long, cut };
  };
  let narrow = 0;
  for (const { x, y } of tiles) { const row = run(x, y, 1, 0), column = run(x, y, 0, 1); if ((row.long <= RIVER_WIDE && column.cut && column.long > row.long) || (column.long <= RIVER_WIDE && row.cut && row.long > column.long)) narrow += 1; }
  return narrow * 2 > tiles.length;
}
