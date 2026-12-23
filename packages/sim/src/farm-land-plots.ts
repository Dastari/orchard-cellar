/**
 * Where a farm may lie on the island and what of it can be used (wiki: Roadmap/Farms From the Land). A plot is a square of island tiles and exactly the land
 * of them. On the island it is only a picture on the ground: everybody walks and sails over it, and nobody enters it but with a key.
 */
import { FARM_BLOCK, farmKindAt, farmLevelAt, type FarmIsland, type FarmLand } from './farm-land.js';
import { farmLandRule, type FarmLandRule } from './farm-land-rules.js';
import { terrainTransitionConnects, type TerrainTransition } from './terrain-elevation.js';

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
/** The island without what grows on it. */
export interface PlotIsland extends Pick<FarmIsland, 'kind' | 'level' | 'stairs'> {
  /** Something stands here for good: a house, a wall, a rock that nobody can take away. Trees and stones do not count. */
  readonly fixed?: (tileX: number, tileY: number) => boolean;
}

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

/** The plot a tile of the island belongs to, or null. */
export const farmPlotOver = <P extends FarmPlotPlace>(plots: readonly P[], tileX: number, tileY: number): P | null => plots.find(plot => inPlot(plot, tileX, tileY)) ?? null;
/**
 * Whether one can stand on a tile of the island, on foot or in a boat, with these farms on it. A plot closes nothing. It only opens: its own trees and stones
 * are drawn small, so they are in nobody's way.
 */
export function islandTileOpen(island: PlotIsland & Pick<FarmIsland, 'tree' | 'things'>, plots: readonly FarmPlotPlace[], tileX: number, tileY: number, boat = false): boolean {
  const { walk, over } = ruleOf(island.kind(tileX, tileY));
  if (!(boat ? over === 'water' : walk) || island.fixed?.(tileX, tileY)) return false;
  return farmPlotOver(plots, tileX, tileY) !== null || (island.tree(tileX, tileY) === null && (island.things?.(tileX, tileY).length ?? 0) === 0);
}

export type FarmPlotRefusal =
  /** A road, a square or a bridge lies in it. */ | 'road'
  /** A house, a door, a ferry or a place of the island's story is too near. */ | 'place'
  /** It would cover another farm. */ | 'taken'
  /** Too much water. */ | 'wet'
  /** Nobody gets onto it on foot, so nobody could enter. */ | 'no_way_in';

/** Why a plot cannot lie here, or null. Roads and places are kept clear for the look of the island; a plot would close none of them. */
export function farmPlotRefusal(island: PlotIsland, plot: FarmPlotPlace, places: readonly IslandTile[], taken: readonly FarmPlotPlace[] = []): FarmPlotRefusal | null {
  let dry = 0;
  for (let y = plot.tileY; y < plot.tileY + FARM_PLOT; y += 1) for (let x = plot.tileX; x < plot.tileX + FARM_PLOT; x += 1) {
    const rule = ruleOf(island.kind(x, y));
    if (!rule.inPlot || island.fixed?.(x, y)) return rule.inPlot ? 'place' : 'road';
    if (rule.dry) dry += 1;
  }
  if (taken.some(({ tileX, tileY }) => Math.abs(tileX - plot.tileX) < FARM_PLOT && Math.abs(tileY - plot.tileY) < FARM_PLOT)) return 'taken';
  const beside = (at: number, from: number): number => Math.max(0, from - at, at - from - FARM_PLOT + 1);
  if (places.some(({ tileX, tileY }) => Math.max(beside(tileX, plot.tileX), beside(tileY, plot.tileY)) < FARM_PLOT_DISTANCE)) return 'place';
  if (dry < FARM_PLOT_DRY) return 'wet';
  return wayIn(island, plot) ? null : 'no_way_in';
}
function wayIn(island: PlotIsland, plot: FarmPlotPlace): boolean {
  const step = stepsOver(island.stairs, island.level);
  const walks = (x: number, y: number): boolean => ruleOf(island.kind(x, y)).walk && !island.fixed?.(x, y);
  for (let n = 0; n < FARM_PLOT; n += 1) for (const [x, y, dx, dy] of [[plot.tileX + n, plot.tileY, 0, -1], [plot.tileX + n, plot.tileY + FARM_PLOT - 1, 0, 1], [plot.tileX, plot.tileY + n, -1, 0], [plot.tileX + FARM_PLOT - 1, plot.tileY + n, 1, 0]] as const) {
    const ox = x + dx, oy = y + dy;
    if (walks(x, y) && walks(ox, oy) && step(ox, oy, x, y)) return true;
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

export interface FarmPiece { readonly tiles: number; /** It reaches the line, so one can walk out over it. */ readonly atLine: boolean; readonly x: number; readonly y: number }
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
