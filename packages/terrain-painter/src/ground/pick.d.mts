export type LandShares = readonly { readonly land: string; readonly share: number }[];
/** The land a whole tile shows, from the shares there and its place. Whoever must agree with the ground asks here. */
export function tileLand(shares: string | LandShares, x: number, y: number): string;
