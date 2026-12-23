import type { PainterCell } from '../pack.js';
import type { MeetingLand } from './mix.mjs';

export interface WallStair {
  /** Upper contour. */
  readonly level: number;
  /** Map tile at the foot of the wall, one entry a tile. */
  readonly x: number;
  readonly y: number;
}

/** Water that falls over a wall and moves. */
export interface WallFall {
  /** First map tile and width in tiles. */
  readonly x: number;
  readonly w: number;
  /** Last map row on top, on level `from`; row y + 1 lies on level `to`. */
  readonly y: number;
  readonly from: number;
  readonly to: number;
  /** A water of the ground painter, a name of `LAND_WATERS`; `fresh` when left out. */
  readonly water?: string;
}

export interface WallSquareInput {
  /** Top left tile of the square on the screen grid: map tile (x, tileY) on level l is drawn in row tileY - l. */
  readonly x0: number;
  readonly y0: number;
  /** Height of a map tile, -15..15. Below 0 is a hollow: its walls belong to the picture, the shade on its floor to the ground. */
  readonly level: (x: number, y: number) => number;
  /**
   * Rock of a map tile, a name of `STYLES`; where lands meet, how much of the tile belongs to each.
   * On a map with several lands give the shares for EVERY tile, those of one land too (`meetLands(...).mix` does): a bare name counts as a land of that name, and `layers` is not `green`.
   */
  readonly kind: (x: number, y: number) => string | readonly MeetingLand[];
  /** Every stair up to 12 tiles round the square. */
  readonly stairs?: readonly WallStair[];
  /** Every fall up to 12 tiles round the square. The wall keeps its stones and plants away from them. */
  readonly falls?: readonly WallFall[];
  /** Colour of the painted ground at a map pixel (32 a tile); null for water. */
  readonly ground?: ((mapX: number, mapY: number) => readonly number[] | null) | null;
  /** Name of the ground of a map tile, so that sand below a grass hill stays sand. */
  readonly soil?: ((x: number, y: number) => string) | null;
}

export interface WallSquare {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
  readonly cells: readonly PainterCell[];
  /** Where one can stand at the edges of raised ground: four rows of four quarters for a map tile, # = closed. */
  readonly solid: readonly { readonly x: number; readonly y: number; readonly rows: readonly string[] }[];
}

export const VERSION: number;
export function fnv(values: ArrayLike<number>): string;
/** Name of the finished picture: same name, same pixels. null when no wall is near. */
export function squareKey(input: WallSquareInput): string | null;
export function wallSquare(input: WallSquareInput): WallSquare;
