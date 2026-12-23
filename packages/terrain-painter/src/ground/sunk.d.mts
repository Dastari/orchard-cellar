/** How far the shade of a hollow looks: tiles beside the square, and tiles below it. */
export const SUNK: { readonly side: number; readonly down: number };
export interface SunkMap {
  /** Height of a map tile; below 0 is a hollow. */
  readonly level: (x: number, y: number) => number;
  /** Name of the land of a map tile, for the colour of its shade. */
  readonly land: (x: number, y: number) => string;
}
/** Lays the shade of a hollow over a finished square of ground, 512 x 512 px RGBA. Says whether there was any. */
export function shade(data: Uint8ClampedArray, map: SunkMap, x0: number, y0: number): boolean;
