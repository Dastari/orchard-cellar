/** How far a tile looks for fire and sea. */
export const REACH: number;
/** Ground of an ash tile, from its place and the tiles to the nearest lava and sea. */
export function soil(x: number, y: number, fire: number, sea?: number): string;
