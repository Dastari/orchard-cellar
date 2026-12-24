export type LandShares = readonly { readonly land: string; readonly share: number }[];
/** The land a whole tile shows, from the shares there and its place. Whoever must agree with the ground asks here. */
export function tileLand(shares: string | LandShares, x: number, y: number): string;
/**
 * The same, but no land lies alone on a single tile: such a tile takes the one of its own lands that most neighbours show.
 * `at` says what a tile holds, a name or the shares. Reads one tile further than `tileLand`; `first` is `tileLand` with a memory.
 */
export function settledLand(
  at: (x: number, y: number) => string | LandShares, x: number, y: number, first?: (x: number, y: number) => string,
): string;
