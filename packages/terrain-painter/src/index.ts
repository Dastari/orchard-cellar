/**
 * The painters of the ground's picture. They run where the map is made (Studio's worker, the publisher),
 * and in a player's game only for the land of farms. Of the island a game loads the finished pictures.
 *
 * The painters come from the art workshop and stay as they were written there; this file is their only door. Dense forest has one of its own,
 * `@orchard/terrain-painter/wood`, so that nobody loads it who does not paint it.
 */
import { squareKey, VERSION as WALL_VERSION, wallSquare, type WallSquareInput } from './cliffs/square.mjs';
import { STYLES } from './cliffs/styles.mjs';
import { packSquare, type PackedSquare, type PainterCell } from './pack.js';
import { glowing } from './volcano/square.mjs';

export { packSquare, SQUARE_TILES, TILE_PIXELS, type PackedPiece, type PackedSquare, type PainterCell } from './pack.js';
export type { WallSquareInput, WallStair } from './cliffs/square.mjs';
export type { MeetingLand } from './cliffs/mix.mjs';
export {
  GROUND_KINDS, GROUND_OF_BIOME, GROUND_PAINTER_VERSION, GROUND_WAYS, groundSquareKey, paintGroundSquare, type GroundSquareInput, type PaintedGround,
} from './ground.js';
export {
  LAND_CLEAR_WATERS, LAND_GROUNDS, LAND_PAINTER_VERSION, LAND_PATHS, LAND_WATERS, landCarries, landSquareKey, paintLandSquare, type LandSquareInput,
} from './land.js';
/** Ash, cooled lava and fire: which ground a tile of ash shows, and how far it looks for fire and sea. */
export { waySample } from './volcano/ways.mjs';
export { soil as emberSoil, REACH as EMBER_REACH } from './volcano/soil.mjs';
export {
  CURRENT_CELLS, paintSeaSquare, sameSeaShape, SEA_CLIMATES, SEA_PAINTER_VERSION, seaOfMap, seaSquareKey, type PaintedSea, type SeaFields, type SeaMap, type SeaSquareInput,
} from './sea.js';
/** The one table of lands, and the rule by which two of them meet: a belt in which each thins out into the other. */
export { LAND_NAMES, TABLE as LAND_TABLE, type LandRow } from './ground/table.mjs';
export { settledLand, tileLand, type LandShares } from './ground/pick.mjs';
export { meet as meetLands, REACH as MEET_REACH, USUAL as USUAL_BELT, WIDEST as WIDEST_BELT, type LandMap, type MetLands, type MetTile } from './ground/meet.mjs';

/** Goes up with every change of a pixel, and is part of a picture's name. */
export const WALL_PAINTER_VERSION: number = WALL_VERSION;

/** The rocks a map may name, in a fixed order. */
export const WALL_KINDS: readonly string[] = Object.freeze(Object.keys(STYLES).sort());

/** Name of the finished picture of a square, null when it has no wall. Costs next to nothing beside painting. */
export const wallSquareKey = (input: WallSquareInput): string | null => squareKey(input);

export interface PaintedWalls extends PackedSquare {
  readonly key: string;
  readonly version: number;
  /** Fire that shines at night, at the same places as `data`; everything else is clear. */
  readonly glow?: Uint8ClampedArray;
}

/** Rock with fire in its cracks. */
const FIERY = new Set(['basalt']);

/** Paints the walls, stairs, stones and foot of one square of 16 x 16 tiles. null when there is nothing to paint. */
export function paintWallSquare(input: WallSquareInput): PaintedWalls | null {
  const key = squareKey(input);
  if (key === null) return null;
  const { cells, data } = wallSquare(input);
  return finishedWalls(input, key, cells, data);
}
/** Packs the tiles of a square of walls, with the light of its lava. Null for no tiles. */
export function finishedWalls(input: WallSquareInput, key: string, cells: readonly PainterCell[], data: Uint8ClampedArray): PaintedWalls | null {
  if (cells.length === 0) return null;
  const packed = packSquare(cells, data);
  const { x0, y0, kind, falls = [] } = input, names = (x: number, y: number): readonly string[] => { const rock = kind(x, y); return typeof rock === 'string' ? [rock] : rock.map(({ land, rock: own }) => own ?? land); };
  const fire = falls.some(({ water }) => water === 'lava') || cells.some(({ x, y, level }) => names(x0 + x, y0 + y + level).some(name => FIERY.has(name))) ? glowing(packed.data, true) : null;
  return { key, version: WALL_VERSION, ...packed, ...(fire === null ? {} : { glow: fire }) };
}
