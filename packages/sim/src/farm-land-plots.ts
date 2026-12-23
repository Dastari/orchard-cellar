/**
 * Where a farm may lie on the island, what of it can be used, and the ways it must leave open (wiki: Roadmap/Farms From the Land). A plot is a square of
 * island tiles and exactly the land of them.
 */
import { FARM_BLOCK, farmKindAt, farmLevelAt, type FarmIsland, type FarmLand } from './farm-land.js';
import { farmLandRule, type FarmLandRule } from './farm-land-rules.js';
import { terrainTransitionConnects, type TerrainTransition } from './terrain-elevation.js';

/**
 * New farms lie on the land of the island. Off until the world can found and enter them, so that no deed promises a farm the game does not give; world and
 * client read this one switch.
 */
export const FARM_LAND_OPEN: boolean = false;
/** Island tiles along one side of a plot. Owner, 2026-12-24. */
export const FARM_PLOT = 5;
/** Free farm tiles inside the line, so that nobody builds against it and one can always walk along it. */
export const FARM_FREE_STRIP = 1;
/** So many of the 25 island tiles must be dry land. */
export const FARM_PLOT_DRY = 15;
/** Distance from villages, doors, ferries and hero places, in island tiles. */
export const FARM_PLOT_DISTANCE = 4;
/** A piece of land of this many farm tiles counts: six by six. */
export const FARM_PIECE = 36;

export interface FarmPlotPlace { readonly tileX: number; readonly tileY: number }
export interface IslandTile { readonly tileX: number; readonly tileY: number }
/** The island as feet and boats find it. */
export interface PlotIsland extends Pick<FarmIsland, 'kind' | 'level' | 'stairs'> {
  /** Something stands here for good: a house, a wall, a rock that nobody can take away. Trees and stones do not count. */
  readonly fixed?: (tileX: number, tileY: number) => boolean;
}
/** A plot that is taken, with the lanes that stay open in it. */
export interface TakenPlot extends FarmPlotPlace { readonly lane?: readonly IslandTile[] }

const ruleOf = (kind: string): FarmLandRule => { const rule = farmLandRule(kind); if (rule === null) throw new Error(`farm_land_without_rule:${kind}`); return rule; };
const inPlot = (plot: FarmPlotPlace, x: number, y: number): boolean => x >= plot.tileX && y >= plot.tileY && x < plot.tileX + FARM_PLOT && y < plot.tileY + FARM_PLOT;
const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
const name = (x: number, y: number): string => `${x},${y}`;
const placeOf = (key: string): readonly [number, number] => { const at = key.indexOf(','); return [Number(key.slice(0, at)), Number(key.slice(at + 1))]; };

type Step = (x: number, y: number, nx: number, ny: number) => boolean;
/** One step by the stairs of the island, or on the level. Stairs are entered at their ends. */
function stepsOver(stairs: readonly TerrainTransition[], level: (x: number, y: number) => number): Step {
  const ends = new Map<string, TerrainTransition[]>();
  for (const stair of stairs) for (const key of [name(stair.lowerTileX, stair.lowerTileY), name(stair.upperTileX, stair.upperTileY)]) ends.set(key, [...ends.get(key) ?? [], stair]);
  return (x, y, nx, ny) => {
    const from = level(x, y), to = level(nx, ny);
    if (from === to) return true;
    return (ends.get(name(x, y)) ?? []).some(stair => terrainTransitionConnects(stair, x, y, from, nx, ny, to));
  };
}

/** Everything that can be reached from each tile of `open`, one number for each part. */
function parts(open: ReadonlySet<string>, step: Step): Map<string, number> {
  const part = new Map<string, number>();
  let n = 0;
  for (const start of open) {
    if (part.has(start)) continue;
    part.set(start, n);
    for (const queue = [start]; queue.length > 0;) {
      const [x, y] = placeOf(queue.pop()!);
      for (const [dx, dy] of SIDES) { const key = name(x + dx, y + dy); if (open.has(key) && !part.has(key) && step(x, y, x + dx, y + dy)) { part.set(key, n); queue.push(key); } }
    }
    n += 1;
  }
  return part;
}

/** Tiles round a plot in which a way round it must be found; a longer way counts as cut. */
const ROUND = 4;
/** A corner between plot and rock that small leads nowhere. */
const NOOK = 4;
/** So many tiles of a plot may be lane. */
const LANE_MOST = 16;

/**
 * The lanes a plot must leave open, on foot and by boat: what was joined through the plot and is not joined round it stays joined through it. Other plots count
 * as closed but for their own lanes, so several farms together close no way either. Null when too little of the plot would be left.
 */
export function farmPlotLanes(island: PlotIsland, plot: FarmPlotPlace, taken: readonly TakenPlot[] = []): { readonly land: readonly IslandTile[]; readonly water: readonly IslandTile[] } | null {
  const lanes = new Set(taken.flatMap(({ lane = [] }) => lane.map(({ tileX, tileY }) => name(tileX, tileY))));
  const step = stepsOver(island.stairs, island.level), foot = new Set<string>(), boat = new Set<string>();
  for (let y = plot.tileY - ROUND; y < plot.tileY + FARM_PLOT + ROUND; y += 1) for (let x = plot.tileX - ROUND; x < plot.tileX + FARM_PLOT + ROUND; x += 1) {
    if (island.fixed?.(x, y) || (!lanes.has(name(x, y)) && taken.some(other => inPlot(other, x, y)))) continue;
    const { walk, over } = ruleOf(island.kind(x, y));
    if (walk) foot.add(name(x, y));
    else if (over === 'water') boat.add(name(x, y));
  }
  const ends = new Set(island.stairs.flatMap(s => [name(s.lowerTileX, s.lowerTileY), name(s.upperTileX, s.upperTileY)]));
  const land = lanesOf(foot, step, plot, ends), water = lanesOf(boat, (x, y, nx, ny) => island.level(x, y) === island.level(nx, ny), plot, ends);
  return land.length + water.length > LANE_MOST ? null : { land, water };
}

function lanesOf(open: ReadonlySet<string>, step: Step, plot: FarmPlotPlace, stairs: ReadonlySet<string>): readonly IslandTile[] {
  const mine = (key: string): boolean => inPlot(plot, ...placeOf(key));
  const before = parts(open, step), after = parts(new Set([...open].filter(key => !mine(key))), step), size = new Map<number, number>(), steep = new Set<number>(), out = new Set<number>();
  for (const [key, part] of after) {
    size.set(part, (size.get(part) ?? 0) + 1);
    if (stairs.has(key)) steep.add(part);
    const [x, y] = placeOf(key);
    if (x === plot.tileX - ROUND || y === plot.tileY - ROUND || x === plot.tileX + FARM_PLOT + ROUND - 1 || y === plot.tileY + FARM_PLOT + ROUND - 1) out.add(part);
  }
  /** Tiles beside the plot from which one steps into it, by the part they belong to now. */
  const doors = new Map<number, string[]>();
  for (const [key, part] of after) {
    if (!out.has(part) && !steep.has(part) && size.get(part)! < NOOK) continue;
    const [x, y] = placeOf(key);
    if (SIDES.some(([dx, dy]) => inPlot(plot, x + dx, y + dy) && open.has(name(x + dx, y + dy)) && step(x, y, x + dx, y + dy))) doors.set(part, [...doors.get(part) ?? [], key]);
  }
  const lane = new Set<string>(), whole = new Map<number, number[]>();
  for (const [part, keys] of doors) { const was = before.get(keys[0]!)!; whole.set(was, [...whole.get(was) ?? [], part]); }
  for (const joined of whole.values()) {
    const [first, ...rest] = joined, reached = new Set(doors.get(first!)!), left = new Set(rest);
    // The shortest way through the plot from what is joined already to the next part, until none is left.
    while (left.size > 0) {
      const from = new Map<string, string | null>([...reached].map(key => [key, null])), queue = [...reached];
      let end: string | null = null;
      for (let at = 0; at < queue.length && end === null; at += 1) {
        const key = queue[at]!, [x, y] = placeOf(key);
        for (const [dx, dy] of SIDES) {
          const next = name(x + dx, y + dy);
          if (!open.has(next) || from.has(next) || !step(x, y, x + dx, y + dy)) continue;
          if (!mine(next) && !(mine(key) && left.has(after.get(next)!))) continue;
          from.set(next, key);
          if (!mine(next)) { end = next; break; }
          queue.push(next);
        }
      }
      if (end === null) break;
      const part = after.get(end)!, way: string[] = [];
      for (let key: string | null = end; key !== null; key = from.get(key)!) way.push(key);
      for (const key of widened(way, open, step, mine)) { lane.add(key); reached.add(key); }
      for (const key of doors.get(part)!) reached.add(key);
      left.delete(part);
    }
  }
  return [...lane].map(placeOf).sort((p, q) => p[1] - q[1] || p[0] - q[0]).map(([tileX, tileY]) => ({ tileX, tileY }));
}
/** Two tiles wide where there is room, on the side that has more of it. */
function widened(way: readonly string[], open: ReadonlySet<string>, step: Step, mine: (key: string) => boolean): readonly string[] {
  const own = way.filter(mine), sides = [1, -1].map(turn => own.flatMap(key => {
    const at = way.indexOf(key), [x, y] = placeOf(key), found: string[] = [];
    for (const other of [way[at - 1], way[at + 1]]) {
      if (other === undefined) continue;
      const [ox, oy] = placeOf(other), ahead = other === way[at + 1] ? 1 : -1, nx = x - (oy - y) * turn * ahead, ny = y + (ox - x) * turn * ahead, next = name(nx, ny);
      if (mine(next) && open.has(next) && !way.includes(next) && step(x, y, nx, ny)) found.push(next);
    }
    return found;
  }));
  return [...own, ...(sides[1]!.length > sides[0]!.length ? sides[1]! : sides[0]!)];
}

export type FarmPlotRefusal =
  /** A road, a square or a bridge lies in it. */ | 'road'
  /** A house, a door, a ferry or a place of the island's story is too near. */ | 'place'
  /** It would cover another farm. */ | 'taken'
  /** Too much water. */ | 'wet'
  /** So many ways cross here that hardly any of it would be left. */ | 'ways'
  /** No side of it can be reached on foot. */ | 'no_way_in';

/** Why a plot cannot lie here, or its lanes when it can. */
export function farmPlotAt(island: PlotIsland, plot: FarmPlotPlace, places: readonly IslandTile[], taken: readonly TakenPlot[] = []):
  { readonly refused: FarmPlotRefusal } | { readonly refused: null; readonly lane: readonly IslandTile[] } {
  let dry = 0;
  for (let y = plot.tileY; y < plot.tileY + FARM_PLOT; y += 1) for (let x = plot.tileX; x < plot.tileX + FARM_PLOT; x += 1) {
    const rule = ruleOf(island.kind(x, y));
    if (!rule.inPlot || island.fixed?.(x, y)) return { refused: rule.inPlot ? 'place' : 'road' };
    if (rule.dry) dry += 1;
  }
  if (taken.some(({ tileX, tileY }) => Math.abs(tileX - plot.tileX) < FARM_PLOT && Math.abs(tileY - plot.tileY) < FARM_PLOT)) return { refused: 'taken' };
  const beside = (at: number, from: number): number => Math.max(0, from - at, at - from - FARM_PLOT + 1);
  if (places.some(({ tileX, tileY }) => Math.max(beside(tileX, plot.tileX), beside(tileY, plot.tileY)) < FARM_PLOT_DISTANCE)) return { refused: 'place' };
  if (dry < FARM_PLOT_DRY) return { refused: 'wet' };
  if (!wayIn(island, plot, taken)) return { refused: 'no_way_in' };
  const lanes = farmPlotLanes(island, plot, taken);
  return lanes === null ? { refused: 'ways' } : { refused: null, lane: [...lanes.land, ...lanes.water] };
}
function wayIn(island: PlotIsland, plot: FarmPlotPlace, taken: readonly TakenPlot[]): boolean {
  const lanes = new Set(taken.flatMap(({ lane = [] }) => lane.map(({ tileX, tileY }) => name(tileX, tileY)))), step = stepsOver(island.stairs, island.level);
  const walks = (x: number, y: number): boolean => ruleOf(island.kind(x, y)).walk && !island.fixed?.(x, y);
  for (let n = 0; n < FARM_PLOT; n += 1) for (const [x, y, dx, dy] of [[plot.tileX + n, plot.tileY, 0, -1], [plot.tileX + n, plot.tileY + FARM_PLOT - 1, 0, 1], [plot.tileX, plot.tileY + n, -1, 0], [plot.tileX + FARM_PLOT - 1, plot.tileY + n, 1, 0]] as const) {
    const ox = x + dx, oy = y + dy;
    if (walks(x, y) && walks(ox, oy) && step(ox, oy, x, y) && (lanes.has(name(ox, oy)) || !taken.some(other => inPlot(other, ox, oy)))) return true;
  }
  return false;
}

/** Farm tiles of one or several joined plots of one owner. */
const ownTile = (plots: readonly FarmPlotPlace[], x: number, y: number): boolean => plots.some(plot => inPlot(plot, Math.floor(x / FARM_BLOCK), Math.floor(y / FARM_BLOCK)));
/** The free strip along the line; between two joined plots there is none. */
export function farmFreeStrip(plots: readonly FarmPlotPlace[], x: number, y: number): boolean {
  if (!ownTile(plots, x, y)) return false;
  for (let j = -FARM_FREE_STRIP; j <= FARM_FREE_STRIP; j += 1) for (let i = -FARM_FREE_STRIP; i <= FARM_FREE_STRIP; i += 1) if (!ownTile(plots, x + i, y + j)) return true;
  return false;
}

export type FarmBuildRefusal = /** Not your land. */ 'line' | /** The strip along the line stays free. */ 'strip' | 'water' | 'lava' | 'ice' | /** A cliff runs through it. */ 'edge' | 'stair';
/** Why nothing can be built on these farm tiles, or null. What stands there already is asked elsewhere. */
export function farmBuildRefusal(land: FarmLand, plots: readonly FarmPlotPlace[], tiles: readonly { readonly x: number; readonly y: number }[]): FarmBuildRefusal | null {
  const stairs = new Set(land.stairs.flatMap(s => [name(s.lowerTileX, s.lowerTileY), name(s.upperTileX, s.upperTileY)]));
  let level: number | null = null;
  for (const { x, y } of tiles) {
    if (!ownTile(plots, x, y)) return 'line';
    if (farmFreeStrip(plots, x, y)) return 'strip';
    const rule = ruleOf(farmKindAt(land, x, y));
    if (rule.over === 'water' || rule.over === 'lava') return rule.over;
    if (!rule.build) return 'ice';
    if (stairs.has(name(x, y))) return 'stair';
    if (level !== null && farmLevelAt(land, x, y) !== level) return 'edge';
    level = farmLevelAt(land, x, y);
  }
  return null;
}

export interface FarmPiece { readonly tiles: number; /** It reaches the line, so it can be walked onto from the island. */ readonly atLine: boolean; readonly x: number; readonly y: number }
/** Whether a stair three wide could be cut into the cliff here: straight for two tiles on each side, two rows deep above and below. */
export function farmStairFits(land: FarmLand, x: number, y: number): boolean {
  const inside = (fx: number, fy: number): boolean => fx >= land.x && fy >= land.y && fx < land.x + land.width && fy < land.y + land.height, at = (fx: number, fy: number): number => inside(fx, fy) ? farmLevelAt(land, fx, fy) : NaN, low = at(x, y);
  for (let i = -3; i <= 3; i += 1) if (at(x + i, y) !== low || at(x + i, y + 1) !== low || at(x + i, y - 1) !== low + 1 || at(x + i, y - 2) !== low + 1) return false;
  for (let i = -1; i <= 1; i += 1) if (!ruleOf(farmKindAt(land, x + i, y)).walk || !ruleOf(farmKindAt(land, x + i, y - 1)).walk) return false;
  return true;
}
/** Pieces of walkable land of at least `least` tiles, largest first. `built`: with every stair the owner could still cut. */
export function farmPieces(land: FarmLand, { built = false, least = FARM_PIECE } = {}): readonly FarmPiece[] {
  const stairs = [...land.stairs], open = new Set<string>();
  for (let y = land.y; y < land.y + land.height; y += 1) for (let x = land.x; x < land.x + land.width; x += 1) {
    if (ruleOf(farmKindAt(land, x, y)).walk) open.add(name(x, y));
    if (built && farmStairFits(land, x, y)) stairs.push({ contourLevel: farmLevelAt(land, x, y) + 1, kind: 'slope', direction: 'up', lowerTileX: x, lowerTileY: y, upperTileX: x, upperTileY: y - 1 });
  }
  const found = new Map<number, { tiles: number; atLine: boolean; x: number; y: number }>();
  for (const [key, part] of parts(open, stepsOver(stairs, (x, y) => farmLevelAt(land, x, y)))) {
    const [x, y] = placeOf(key), piece = found.get(part) ?? { tiles: 0, atLine: false, x, y };
    piece.tiles += 1;
    piece.atLine ||= x === land.x || y === land.y || x === land.x + land.width - 1 || y === land.y + land.height - 1;
    found.set(part, piece);
  }
  return [...found.values()].filter(({ tiles }) => tiles >= least).sort((p, q) => q.tiles - p.tiles);
}
