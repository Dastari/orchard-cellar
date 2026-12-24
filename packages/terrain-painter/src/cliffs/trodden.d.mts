export interface TroddenInput {
  /** Top left map tile of the square. */
  readonly x0: number;
  readonly y0: number;
  /** Is there a trodden way on this map tile? Everything here is asked up to `REACH` tiles round the square. */
  readonly on: (x: number, y: number) => boolean;
  /** Ground of a map tile: a name of either ground painter. */
  readonly ground: (x: number, y: number) => string;
  /** Height of a map tile. Ways join over one step, never over more. */
  readonly level?: (x: number, y: number) => number;
}
export const REACH: number;
/** Goes up with every change of a pixel, and is part of a picture's name. */
export const VERSION: number;
/** Lays the ways on a painted square of 512 x 512 px and gives it back. Water stays as it is. */
export function trodden(data: Uint8ClampedArray, input: TroddenInput): Uint8ClampedArray;
