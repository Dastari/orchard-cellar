export interface LayerSquareInput {
  /** Ground of a map tile, a name of `GROUND_NAMES`. Not asked where there is water. */
  readonly ground: (x: number, y: number) => string;
  /** 1 lifts the ground of a tile above all its neighbours, -1 puts it below them, 0 leaves the usual order. */
  readonly over?: (x: number, y: number) => number;
  /** Water of a map tile, a name of `WATER_NAMES`, or null. */
  readonly water?: (x: number, y: number) => string | null;
  /** Path of a map tile, a name of `PATH_NAMES`, or null. */
  readonly path?: (x: number, y: number) => string | null;
  /** True where something is laid on top: the picture is one flat colour there. */
  readonly quiet?: (x: number, y: number) => boolean;
}

export const VERSION: number;
/** Tiles along one side of a square, how many tiles round it the painter reads, and how many for paths. */
export const SIDE: number;
export const NEAR: number;
export const PATH_NEAR: number;
export const GROUND_NAMES: readonly string[];
export const WATER_NAMES: readonly string[];
export const PATH_NAMES: readonly string[];
export const CLEAR: readonly string[];
/** 512 x 512 px, RGBA. Open sea and fresh water stay clear. */
export function layerSquare(input: LayerSquareInput, x0: number, y0: number): Uint8ClampedArray;
