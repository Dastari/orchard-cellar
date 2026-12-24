/**
 * The painters of the ground's picture. They run where the map is made (Studio's worker, the publisher),
 * never in a player's game, which only loads the finished pictures.
 *
 * The painters come from the art workshop and stay as they were written there; this file is their only door.
 */
import { squareKey, VERSION as WALL_VERSION, wallSquare, type WallSquareInput } from './cliffs/square.mjs';
import { STYLES } from './cliffs/styles.mjs';
import { packSquare, type PackedSquare } from './pack.js';

export { packSquare, SQUARE_TILES, TILE_PIXELS, type PackedPiece, type PackedSquare, type PainterCell } from './pack.js';
export type { WallSquareInput, WallStair } from './cliffs/square.mjs';
export type { MeetingLand } from './cliffs/mix.mjs';
export {
  GROUND_KINDS, GROUND_OF_BIOME, GROUND_PAINTER_VERSION, groundSquareKey, paintGroundSquare, type GroundSquareInput, type PaintedGround,
} from './ground.js';
export {
  LAND_CLEAR_WATERS, LAND_GROUNDS, LAND_PAINTER_VERSION, LAND_PATHS, LAND_WATERS, landCarries, landSquareKey, paintLandSquare, type LandSquareInput,
} from './land.js';
export {
  paintSeaSquare, sameSeaShape, SEA_CLIMATES, SEA_PAINTER_VERSION, seaOfMap, seaSquareKey, type PaintedSea, type SeaFields, type SeaMap, type SeaSquareInput,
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
}

/** Paints the walls, stairs, stones and foot of one square of 16 x 16 tiles. null when there is nothing to paint. */
export function paintWallSquare(input: WallSquareInput): PaintedWalls | null {
  const key = squareKey(input);
  if (key === null) return null;
  const painted = wallSquare(input);
  if (painted.cells.length === 0) return null;
  return { key, version: WALL_VERSION, ...packSquare(painted.cells, painted.data) };
}

/** Dense forest: painted like a wall, from finished sheets of trees. */
export {
  paintWoodRoof, paintWoodSquare, WOOD_KINDS, WOOD_PAINTER_VERSION, WOOD_REACH, WOOD_WAY, woodSquareKey,
  type PaintedWood, type WoodEdge, type WoodPiece, type WoodSquareInput,
} from './wood.js';
export { readWoodSet, type WoodSheet } from './wood-set.js';
export type { WoodPicture, WoodSet } from './wood/woodsquare.mjs';
