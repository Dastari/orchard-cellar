export { settledLand, tileLand } from '../ground/pick.mjs';

/** How much of a tile belongs to each land; the shares add up to 1. */
export interface MeetingLand {
  /** Name in the table of lands. The ground decides by it, so the rock must know it too. */
  readonly land: string;
  readonly share: number;
  /** Rock of that land, a name of `STYLES`; left out where it is called like the land. */
  readonly rock?: string;
  /** Wood of that land, for the painter of woods. */
  readonly wood?: string;
}

/** Which rock lies at a pixel of a window of w x h tiles. `patch`: rim, foot and what follows the ground; `block`: the open wall. */
export interface Mixer {
  readonly names: readonly string[];
  /** The land of a whole tile, as a place in `names`: the one the ground shows there. */
  tile(x: number, y: number): number;
  at(x: number, y: number, grain: 'patch' | 'block'): { readonly i: number; readonly seam: number; readonly above: boolean };
}
/**
 * null when every tile has one and the same land. origin: pixels of the window's corner on the map.
 * rise: for every tile of the picture, how many rows further south its map tile lies. map: what any tile of the map says; with heights it is needed, because a land never lies alone on one tile and for that the neighbours on the map count.
 */
export function mixer(
  kinds: readonly (string | readonly MeetingLand[])[], w: number, h: number, origin: readonly [number, number],
  rise?: ArrayLike<number> | null, map?: ((x: number, y: number) => string | readonly MeetingLand[]) | null, up?: number,
): Mixer | null;
