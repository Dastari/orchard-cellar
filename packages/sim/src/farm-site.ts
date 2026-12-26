/**
 * A farm on the land of the island as a place to be in (wiki: Roadmap/Farms From the Land): where its land lies in its space, where the house stands, what
 * stops feet and boats, and how one gets in and out. World and client ask the same functions, so the game's own guess of the next step is the world's answer.
 *
 * The space holds the land of the plot and one tile round it. That tile is walked on like the land inside: whoever stands on it has left the farm.
 */
import { FARM_BLOCK, farmKindAt, farmLand, farmLevelAt, type FarmIsland, type FarmLand } from './farm-land.js';
import { FARM_PLOT, farmBuildRefusal, farmPlotOver, farmPlotRefusal, type FarmBuildRefusal, type FarmPlotPlace, type FarmPlotRefusal, type IslandTile, type PlotIsland } from './farm-land-plots.js';
import { farmLandRule } from './farm-land-rules.js';
import { positionCollides, PLAYER_HITBOX_FOOT_OFFSET } from './movement.js';
import { RULE_MEDIA } from './rule-catalogue.js';
import { FARM_SPACE_FIRST_TILE as FIRST, FARM_SPACE_PLOT_TILES as SIDE, FARM_SPACE_SIZE_TILES as SPACE, isFarmLand } from './spaces.js';
import { TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle, type Vec2Fixed } from './state.js';
import { terrainWalkingStepAllowed, type TerrainTransition } from './terrain-elevation.js';
import { compiledElevationRange, compiledMapTerrainPlaneCollisionBytes, type CompiledMapDocument } from './terrain-plane-collision.js';
import { terrainCliffTileSet } from './terrain-tilesets.js';

export interface FarmTile { readonly tileX: number; readonly tileY: number }
const SIDES = [[0, 1], [1, 0], [-1, 0], [0, -1]] as const;
const middle = (tileX: number, tileY: number): Vec2Fixed => ({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET });
/** The tile somebody stands on, by their feet. */
export const farmFeetTile = ({ x, y }: Vec2Fixed): FarmTile => ({ tileX: Math.floor(x / TILE_SIZE_FIXED), tileY: Math.floor((y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED) });

/** The marker of a farm is the middle tile of its plot. */
export const farmPlotOfMarker = ({ overworldTileX, overworldTileY }: { readonly overworldTileX: number; readonly overworldTileY: number }): FarmPlotPlace =>
  ({ tileX: overworldTileX - (FARM_PLOT >> 1), tileY: overworldTileY - (FARM_PLOT >> 1) });
/** The tiles of the island that a plot covers. */
export const farmPlotTiles = (plot: FarmPlotPlace): readonly FarmTile[] => Array.from({ length: FARM_PLOT * FARM_PLOT }, (_, n) => ({ tileX: plot.tileX + n % FARM_PLOT, tileY: plot.tileY + Math.floor(n / FARM_PLOT) }));
/** Inside the line. */
export const farmOwnsTile = (tileX: number, tileY: number): boolean => tileX >= FIRST && tileY >= FIRST && tileX < FIRST + SIDE && tileY < FIRST + SIDE;
/** What a tile of the space is called on the island at eight times its size: add this. */
export const farmShift = (plot: FarmPlotPlace): { readonly x: number; readonly y: number } => ({ x: plot.tileX * FARM_BLOCK - FIRST, y: plot.tileY * FARM_BLOCK - FIRST });

/** The land of a plot as it is stored: with the tile beyond the line, where one leaves. */
export const farmGroundOf = (island: FarmIsland, plot: FarmPlotPlace): FarmLand => farmLand(island, plot.tileX * FARM_BLOCK - 1, plot.tileY * FARM_BLOCK - 1, SIDE + 2, SIDE + 2);

const walks = (land: FarmLand, x: number, y: number): boolean => farmLandRule(farmKindAt(land, x, y))?.walk === true;
const inside = (land: FarmLand, x: number, y: number): boolean => x >= land.x && y >= land.y && x < land.x + land.width && y < land.y + land.height;
/** Walking from tile to tile over open ground and stairs, everything reached from `starts`, nearest first. */
function spread(starts: readonly FarmTile[], open: (x: number, y: number) => boolean, step: (x: number, y: number, nx: number, ny: number) => boolean): readonly FarmTile[] {
  const seen = new Set<string>(), queue: FarmTile[] = [];
  const add = (tileX: number, tileY: number): void => { const key = `${tileX},${tileY}`; if (!seen.has(key) && open(tileX, tileY)) { seen.add(key); queue.push({ tileX, tileY }); } };
  for (const { tileX, tileY } of starts) add(tileX, tileY);
  for (let at = 0; at < queue.length; at += 1) { const { tileX, tileY } = queue[at]!; for (const [dx, dy] of SIDES) if (step(tileX, tileY, tileX + dx, tileY + dy)) add(tileX + dx, tileY + dy); }
  return queue;
}
const ring = (first: number, last: number): readonly FarmTile[] => Array.from({ length: last - first + 1 }, (_, n) => [
  { tileX: first + n, tileY: first }, { tileX: first + n, tileY: last }, { tileX: first, tileY: first + n }, { tileX: last, tileY: first + n }]).flat();
const BEYOND: readonly FarmTile[] = ring(FIRST - 1, FIRST + SIDE);
/** The tiles just over the line. The four corners belong to no side of the farm. */
export const farmTilesBeyond = (): readonly FarmTile[] => BEYOND;

/** Tiles of the house and of the way to its door, by the tile of the door. */
const HOUSE: readonly (readonly [number, number])[] = Array.from({ length: 5 * 7 }, (_, n) => [n % 5 - 2, Math.floor(n / 5) - 5]);
export const farmHouseCovers = (house: FarmTile, tileX: number, tileY: number): boolean => Math.abs(tileX - house.tileX) <= 2 && tileY >= house.tileY - 5 && tileY <= house.tileY + 1;
/** Where the house can stand so that one can walk to it from outside: on level ground, near the middle, over as few trees as possible. In tiles of the space. */
export function farmHouseTile(island: Pick<FarmIsland, 'level'>, land: FarmLand, plot: FarmPlotPlace): FarmTile | null {
  const shift = farmShift(plot), level = Int16Array.from(land.levels);
  // Cliffs bend, so the top of a rock may reach over the line where the island is low. Nobody comes up there.
  const from = BEYOND.map(({ tileX, tileY }) => ({ tileX: tileX + shift.x, tileY: tileY + shift.y })).filter(({ tileX: x, tileY: y }) => farmLevelAt(land, x, y) === island.level(Math.floor(x / FARM_BLOCK), Math.floor(y / FARM_BLOCK)));
  const reached = new Set(spread(from, (x, y) => inside(land, x, y) && walks(land, x, y),
    (x, y, nx, ny) => terrainWalkingStepAllowed(level, land.width, land.height, land.stairs, x, y, nx, ny, land.x, land.y)).map(({ tileX, tileY }) => `${tileX},${tileY}`));
  const trees = new Set(land.trees.map(({ x, y }) => `${x},${y}`)), free = new Map<string, boolean>();
  const builds = (x: number, y: number): boolean => { const key = `${x},${y}`; let ok = free.get(key); if (ok === undefined) free.set(key, ok = farmBuildRefusal(land, [plot], [{ x, y }]) === null); return ok; };
  let best: FarmTile | null = null, least = Infinity;
  for (let tileY = FIRST; tileY < FIRST + SIDE; tileY += 1) for (let tileX = FIRST; tileX < FIRST + SIDE; tileX += 1) {
    const x = tileX + shift.x, y = tileY + shift.y;
    if (!reached.has(`${x},${y + 1}`)) continue;
    const far = Math.hypot(tileX + .5 - FIRST - SIDE / 2, tileY - 2 - FIRST - SIDE / 2);
    if (far >= least) continue;
    const height = farmLevelAt(land, x, y), tiles = HOUSE.map(([dx, dy]) => [x + dx, y + dy] as const);
    if (!tiles.every(([a, b]) => builds(a, b) && farmLevelAt(land, a, b) === height)) continue;
    const cost = far + tiles.filter(([a, b]) => trees.has(`${a},${b}`)).length * .5;
    if (cost < least) { least = cost; best = { tileX, tileY }; }
  }
  return best;
}

export interface FarmPlan { readonly land: FarmLand; readonly house: FarmTile }
export type FarmPlanRefusal = FarmPlotRefusal | /** No level ground for a house that one can walk to. */ 'no_house';
/** Everything that is settled on the day a farm is founded, or why it cannot be. */
export function planFarm(island: FarmIsland & PlotIsland, plot: FarmPlotPlace, places: readonly IslandTile[], taken: readonly FarmPlotPlace[]): FarmPlan | FarmPlanRefusal {
  const refusal = farmPlotRefusal(island, plot, places, taken);
  if (refusal !== null) return refusal;
  const land = farmGroundOf(island, plot), house = farmHouseTile(island, land, plot);
  return house === null ? 'no_house' : { land, house };
}

export interface FarmMarker { readonly sizeTier: number; readonly overworldTileX: number; readonly overworldTileY: number }
/** The plots of all farms on the land of the island. Farms of before have a tent there and no plot yet. */
export const farmPlotsOf = (homes: Iterable<FarmMarker>): readonly FarmPlotPlace[] => [...homes].filter(isFarmLand).map(farmPlotOfMarker);
/** The island with plots on it: what grows there by itself is small now and stops nobody. Nothing else changes, so a plot can open a way and never close one. */
export function openFarmPlots(island: CollisionMap, plots: readonly FarmPlotPlace[], tile: number): CollisionMap {
  if (plots.length === 0 || island.obstacles === undefined) return island;
  const obstacles = island.obstacles.filter(({ left, right, top, bottom }) => farmPlotOver(plots, Math.floor((left + right) / 2 / tile), Math.floor((top + bottom) / 2 / tile)) === null);
  return obstacles.length === island.obstacles.length ? island : { ...island, obstacles };
}

/** What a farm is asked about a tile: `build` for houses, chests, trees and all else that is put down, `plough` for fields, `machine` for the works. */
export type FarmUse = 'build' | 'plough' | 'machine';
export type FarmUseRefusal = FarmBuildRefusal | /** Crops grow in beds only. */ 'bed';
export function farmUseRefusal(farm: { readonly land: FarmLand; readonly plot: FarmPlotPlace }, tiles: readonly { readonly tileX: number; readonly tileY: number }[], use: FarmUse): FarmUseRefusal | null {
  const { x, y } = farmShift(farm.plot), at = tiles.map(({ tileX, tileY }) => ({ x: tileX + x, y: tileY + y }));
  if (use === 'machine') {
    // Chutes, lifts and shafts belong at cliffs, wheels at the water; those have rules of their own.
    for (const tile of at) { const refusal = farmBuildRefusal(farm.land, [farm.plot], [tile]); if (refusal === 'line' || refusal === 'strip' || refusal === 'stair' || refusal === 'lava') return refusal; }
    return null;
  }
  const refusal = farmBuildRefusal(farm.land, [farm.plot], at);
  if (refusal !== null || use === 'build') return refusal;
  return at.every(tile => farmLandRule(farmKindAt(farm.land, tile.x, tile.y))?.plough === 'soil') ? null : 'bed';
}

/** The stairs of a farm in tiles of its space. */
export const farmStairs = (land: FarmLand, plot: FarmPlotPlace): readonly TerrainTransition[] => {
  const { x, y } = farmShift(plot);
  return land.stairs.map(stair => ({ ...stair, lowerTileX: stair.lowerTileX - x, lowerTileY: stair.lowerTileY - y, upperTileX: stair.upperTileX - x, upperTileY: stair.upperTileY - y }));
};
/** Tiles round the stored land that repeat its edge, so that no cliff is made up there. */
const HEM = 4;
/**
 * What stops somebody on a farm, without the things that stand on it. Everything beyond the tile over the line is closed, for feet and for boats; a boat does
 * not leave by water.
 */
export function farmCollision(land: FarmLand, plot: FarmPlotPlace, medium: 'ground' | 'water' | 'air'): CollisionMap {
  const size = SPACE * SPACE, blocked = new Uint8Array(size).fill(1), solid = new Uint8Array(size).fill(1), media = new Uint8Array(size).fill(RULE_MEDIA.indexOf('land')), shift = farmShift(plot);
  const elevations = new Int16Array(size), horseJumpableTerrain = new Uint8Array(size);
  for (let tileY = 0; tileY < SPACE; tileY += 1) for (let tileX = 0; tileX < SPACE; tileX += 1) {
    const at = tileY * SPACE + tileX, x = tileX + shift.x, y = tileY + shift.y;
    if (!inside(land, x, y)) continue;
    const kind = farmKindAt(land, x, y), rule = farmLandRule(kind);
    elevations[at] = farmLevelAt(land, x, y);
    media[at] = RULE_MEDIA.indexOf(rule?.over === 'lava' ? 'lava' : rule?.over !== 'water' ? 'land' : kind === 'water' ? 'deep_water' : 'shallow_water');
    solid[at] = 0;
    blocked[at] = (medium === 'water' ? rule?.over === 'water' && farmOwnsTile(tileX, tileY) : medium === 'air' || rule?.walk === true) ? 0 : 1;
  }
  const map: CollisionMap = { width: SPACE, height: SPACE, blocked, horseJumpableTerrain, obstacles: [], traversalChannels: { width: SPACE, height: SPACE, medium: media, solidBlocked: solid } };
  if (medium !== 'ground') return map;
  const terrainTransitions = farmStairs(land, plot);
  return { ...map, elevations, terrainTransitions, ...farmRock(land, plot, terrainTransitions) };
}
/** Where the drawn rock stands in the way, by height. Worked out for the farm alone and laid into its space. */
function farmRock(land: FarmLand, plot: FarmPlotPlace, stairs: readonly TerrainTransition[]): Pick<CollisionMap, 'terrainPlaneBlocked' | 'terrainMinimumElevation'> {
  const width = land.width + 2 * HEM, height = land.height + 2 * HEM, size = width * height, shift = farmShift(plot), left = land.x - shift.x - HEM, top = land.y - shift.y - HEM;
  const elevations = new Int16Array(size), cliffFamilies = new Uint8Array(size), known = land.cliffs.map(name => terrainCliffTileSet(name) === null ? 'stone_1' : name);
  for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) {
    const from = Math.min(land.height - 1, Math.max(0, j - HEM)) * land.width + Math.min(land.width - 1, Math.max(0, i - HEM));
    elevations[j * width + i] = land.levels[from]!;
    cliffFamilies[j * width + i] = land.cliff[from]! + 1;
  }
  const compiled: CompiledMapDocument = {
    id: 'farm', width, height, revision: 0, baseElevation: 0, defaultCliffFamily: known[0] ?? 'stone_1', cliffFamilyIds: known, elevations, cliffFamilies, surfaceFamilies: new Uint8Array(size),
    terrainOverrides: [], ledges: new Uint8Array(size), surfaces: [], features: [], blocked: new Uint8Array(size),
    transitions: stairs.map(stair => ({ ...stair, lowerTileX: stair.lowerTileX - left, lowerTileY: stair.lowerTileY - top, upperTileX: stair.upperTileX - left, upperTileY: stair.upperTileY - top })),
  };
  const { minimum, maximum } = compiledElevationRange(compiled), small = compiledMapTerrainPlaneCollisionBytes(compiled), planes = maximum - minimum + 1, stride = SPACE * SPACE, wide = new Uint8Array(planes * stride);
  for (let plane = 0; plane < planes; plane += 1) for (let j = HEM; j < height - HEM; j += 1) {
    const from = plane * size + j * width + HEM;
    wide.set(small.subarray(from, from + land.width), plane * stride + (top + j) * SPACE + left + HEM);
  }
  return { terrainPlaneBlocked: wide, terrainMinimumElevation: minimum };
}

const levelAt = (map: CollisionMap, tileX: number, tileY: number): number => map.elevations?.[(tileY - (map.originY ?? 0)) * map.width + tileX - (map.originX ?? 0)] ?? 0;
const stepIn = (map: CollisionMap) => (x: number, y: number, nx: number, ny: number): boolean => map.elevations === undefined || map.terrainTransitions === undefined
  || terrainWalkingStepAllowed(map.elevations, map.width, map.height, map.terrainTransitions, x, y, nx, ny, map.originX, map.originY);
/**
 * Where somebody comes out on the farm who pressed E at `from` on the island: at the same place of the larger land, or on the free tile nearest to it, on the
 * same height if there is one, and only where the way out over the line is open. `map` is the farm with everything that stands on it.
 */
export function farmArrival(map: CollisionMap, plot: FarmPlotPlace, from: Vec2Fixed, islandLevel: number | null): Vec2Fixed | null {
  const feet = PLAYER_HITBOX_FOOT_OFFSET + 1, place = (at: number, tile: number): number => FIRST + Math.min(SIDE - 1, Math.max(0, Math.floor((at / TILE_SIZE_FIXED - tile) * FARM_BLOCK)));
  const wantX = place(from.x, plot.tileX), wantY = place(from.y - feet, plot.tileY);
  const open = (x: number, y: number): boolean => !positionCollides(middle(x, y), map);
  let best: FarmTile | null = null, least = Infinity;
  for (const tile of spread(BEYOND, open, stepIn(map))) {
    if (!farmOwnsTile(tile.tileX, tile.tileY)) continue;
    const cost = Math.hypot(tile.tileX - wantX, tile.tileY - wantY) + (islandLevel !== null && levelAt(map, tile.tileX, tile.tileY) !== islandLevel ? SIDE : 0);
    if (cost < least) { least = cost; best = tile; }
  }
  return best === null ? null : middle(best.tileX, best.tileY);
}

/** Which tiles of a farm one can walk to from over its line. Somebody at a tree stands on a tile whose middle is closed; the tiles they can step to count for them. */
export function farmTilesReached(map: CollisionMap): (tile: FarmTile) => boolean {
  const step = stepIn(map), name = (x: number, y: number): string => `${x},${y}`, reached = new Set(spread(BEYOND, (x, y) => !positionCollides(middle(x, y), map), step).map(({ tileX, tileY }) => name(tileX, tileY)));
  return ({ tileX: x, tileY: y }) => reached.has(name(x, y)) || SIDES.some(([dx, dy]) => reached.has(name(x + dx, y + dy)) && step(x, y, x + dx, y + dy));
}

/** So far somebody is set down from where they went in, when that place is taken. */
const NEAR = 24;
/**
 * The place on the island where somebody comes back to: where they pressed E, or the nearest free tile on the same height that can be walked to from there. So
 * nobody crosses a cliff, a river or a fence by way of a farm. Null when there is none; then they stay where they are.
 */
export function farmReturn(island: CollisionMap, at: Vec2Fixed): Vec2Fixed | null {
  if (!positionCollides(at, island)) return at;
  const start = farmFeetTile(at), level = levelAt(island, start.tileX, start.tileY), step = stepIn(island);
  const near = (x: number, y: number): boolean => Math.abs(x - start.tileX) <= NEAR && Math.abs(y - start.tileY) <= NEAR && levelAt(island, x, y) === level;
  const free = (x: number, y: number): boolean => !positionCollides(middle(x, y), island);
  // First past what stands on the very tile, then, if that is walled in, over other things; never over rock or water.
  const ground = (x: number, y: number): boolean => (island.blocked[(y - (island.originY ?? 0)) * island.width + x - (island.originX ?? 0)] ?? 1) === 0;
  for (const passes of [free, ground]) {
    const found = spread([start], (x, y) => near(x, y) && ((x === start.tileX && y === start.tileY) || passes(x, y)), step).find(({ tileX, tileY }) => free(tileX, tileY));
    if (found !== undefined) return middle(found.tileX, found.tileY);
  }
  return null;
}

export interface FarmDoor { /** On the island, right outside the plot. */ readonly island: FarmTile; /** On the farm, the first tile inside the line at the same place. */ readonly farm: FarmTile }
/**
 * Where people of the island go in and out who press no key, and where a player leaves to who did not come by the plot: the free place at the line nearest to
 * the house, from the south if there is one.
 */
export function farmDoor(island: CollisionMap, farm: CollisionMap, plot: FarmPlotPlace, house: FarmTile): FarmDoor | null {
  const step = stepIn(island), freeOn = (map: CollisionMap) => (x: number, y: number): boolean => !positionCollides(middle(x, y), map), outside = freeOn(island), inFarm = freeOn(farm);
  const way = spread([{ tileX: house.tileX, tileY: house.tileY + 1 }], inFarm, stepIn(farm));
  let best: FarmDoor | null = null, least = Infinity;
  way.forEach(({ tileX, tileY }, n) => {
    if (n >= least || !farmOwnsTile(tileX, tileY)) return;
    for (const [dx, dy] of SIDES) {
      if (farmOwnsTile(tileX + dx, tileY + dy)) continue;
      const x = plot.tileX + Math.floor((tileX - FIRST) / FARM_BLOCK), y = plot.tileY + Math.floor((tileY - FIRST) / FARM_BLOCK), cost = n + (dy === 1 ? 0 : 60);
      if (cost >= least || !outside(x + dx, y + dy) || !step(x + dx, y + dy, x, y)) continue;
      least = cost; best = { island: { tileX: x + dx, tileY: y + dy }, farm: { tileX, tileY } };
    }
  });
  return best;
}

/** Edges of cliffs as thin walls, for checks that know walls but no heights. Open where a stair leads over. */
export function farmEdgeWalls(map: CollisionMap): readonly CollisionObstacle[] {
  const step = stepIn(map), walls: CollisionObstacle[] = [], T = TILE_SIZE_FIXED;
  for (let y = FIRST - 1; y <= FIRST + SIDE; y += 1) for (let x = FIRST - 1; x <= FIRST + SIDE; x += 1) {
    if (x < FIRST + SIDE && !step(x, y, x + 1, y)) walls.push({ left: (x + 1) * T - 1, right: (x + 1) * T, top: y * T, bottom: (y + 1) * T - 1 });
    if (y < FIRST + SIDE && !step(x, y, x, y + 1)) walls.push({ left: x * T, right: (x + 1) * T - 1, top: (y + 1) * T - 1, bottom: (y + 1) * T });
  }
  return walls;
}
