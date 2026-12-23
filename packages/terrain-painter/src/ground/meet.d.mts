export interface LandMap {
  /** Land of a map tile, a name of the table. */
  readonly land: (x: number, y: number) => string;
  /** Width of the belt in which two lands run into each other, 0 to 8 tiles; 0 is a hard edge. Without it the land's own, else `USUAL`. */
  readonly belt?: (x: number, y: number) => number;
  /** A ground set by the map, or null for what the land has by itself. In a belt it runs over the border with its land. */
  readonly ground?: (x: number, y: number) => string | null;
  /** A water, 'own' for the first one of the land, or null. */
  readonly water?: (x: number, y: number) => string | null;
  /** A path such as 'green.cobble', only 'cobble' for the one the land there makes, or null. */
  readonly path?: (x: number, y: number) => string | null;
}
export interface MetTile {
  /** The land whose ground shows on the tile. */
  readonly land: string;
  readonly ground: string;
  readonly water: string | null;
  readonly path: string | null;
}
export interface MetLands {
  /** How much of each land a tile has, the largest share first. They add up to 1. */
  readonly mix: (x: number, y: number) => readonly { readonly land: string; readonly share: number }[];
  readonly tile: (x: number, y: number) => MetTile;
}

export const WIDEST: number;
export const USUAL: number;
/** How far round a tile the answer looks. */
export const REACH: number;
export function meet(map: LandMap): MetLands;
