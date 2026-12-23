export interface GroundSquareInput {
  /** Top left map tile of the square. */
  readonly x0: number;
  readonly y0: number;
  /** Ground of a map tile, a name of `KINDS`. It is asked up to `NEAR` tiles round the square. */
  readonly kind: (x: number, y: number) => string;
  /** True where a field, a path or paving is laid on top: the picture is one flat colour there. */
  readonly quiet?: (x: number, y: number) => boolean;
}

export const VERSION: number;
/** Tiles along one side of a square, and how many tiles round it the painter reads. */
export const SIDE: number;
export const NEAR: number;
/** What the painter calls each biome of the map. */
export const BIOME_KIND: Readonly<Record<string, string>>;
/** 512 x 512 px, RGBA. Open water stays clear. */
export function groundSquare(
  kindAt: GroundSquareInput['kind'], x0: number, y0: number, quietAt?: GroundSquareInput['quiet'],
): Uint8ClampedArray;
