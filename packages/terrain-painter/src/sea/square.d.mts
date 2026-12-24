export interface SeaSquareInput {
  /** Top left map tile of the square. */
  readonly x0: number;
  readonly y0: number;
  /** Ground of a map tile, as the ground painter takes it. Asked up to `NEAR` tiles round the square. */
  readonly kind: (x: number, y: number) => string;
  readonly quiet?: (x: number, y: number) => boolean;
  /** Tiles to the nearest land, 0 to `DEEPEST`. Asked up to `EDGE` tiles round the square, like the next two. */
  readonly depth: (x: number, y: number) => number;
  /** How much of the shore near a tile is sand, 0 to 1. */
  readonly sand: (x: number, y: number) => number;
  /** Shares of the climates in the order of `NAMES`, `PARTS` in all. */
  readonly climate: (x: number, y: number) => readonly number[];
  /** Land whose shore other art covers: the sea ends there along the tiles. */
  readonly own?: (x: number, y: number) => boolean;
  /** Something high hides this tile. The water goes on below it, and breaks along its edge. */
  readonly wall?: (x: number, y: number) => boolean;
}
export const VERSION: number;
export const SIDE: number;
export const NEAR: number;
export const EDGE: number;
/** Squares after which the open sea repeats, both ways. */
export const REPEAT: number;
export const DEEPEST: number;
export const PARTS: number;
export const NAMES: readonly string[];
/** Wide light and dark places of the open sea, 0..1, by map pixel. */
export function swell(x: number, y: number): number;
/** `data`: 512 x 512 px, RGBA, land stays clear. `shore`: for each px 1..33 px to land (0 = none so near, or land itself), 64 more where the shore is sand. `foam`: the climate there, by its place in `NAMES`. */
export function seaSquare(input: SeaSquareInput): { readonly data: Uint8ClampedArray; readonly shore: Uint8Array; readonly foam: Uint8Array };
