export interface SeaMap {
  readonly w: number;
  readonly h: number;
  /** The sea lies on tile `i` (`y * w + x`). */
  readonly wet: (i: number) => boolean;
  /** Land one can walk into the water from. */
  readonly sand: (i: number) => boolean;
  /** The climate this land gives the sea, a name of `NAMES`; null for the usual one. */
  readonly climate: (i: number) => string | null;
}
export interface SeaFields {
  readonly depth: (x: number, y: number) => number;
  readonly sand: (x: number, y: number) => number;
  readonly climate: (x: number, y: number) => readonly number[];
}
/** Tiles to the nearest marked tile. */
export function reach(w: number, h: number, is: (i: number) => boolean): Float32Array;
export function seaFields(map: SeaMap): SeaFields;
