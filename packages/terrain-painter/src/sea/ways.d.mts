export interface WaterMap {
  readonly w: number;
  readonly h: number;
  /** Fresh water lies on tile `i` (`y * w + x`). */
  readonly wet: (i: number) => boolean;
  readonly sea: (i: number) => boolean;
  /** Water that falls down a cliff. */
  readonly fall?: (i: number) => boolean;
  /** A bridge or planks, below which the water runs on. */
  readonly under?: (i: number) => boolean;
  readonly level?: (i: number) => number;
}
export interface WaterWays {
  /** The map has fresh water. */
  readonly any: boolean;
  /** The current, right and down, 0 to 1 long. By cells, `FINE` along a tile. */
  readonly flow: (x: number, y: number) => readonly [number, number];
  /** Tiles through the water to the place where a river meets the sea: the river below zero, the sea above. At most `MOUTH` either way; `DRY` on land. */
  readonly mouth: (x: number, y: number) => number;
}
export const MOUTH: number;
export const DRY: number;
export const FINE: number;
export function freshWays(map: WaterMap): WaterWays;
