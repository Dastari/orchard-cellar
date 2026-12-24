/**
 * The floor and the edges of the basalt quay come from one pattern of columns that repeats every eight tiles, one picture a tile (the floor has 64, row by row). Which picture a tile shows follows from where it lies, so edges close without
 * a seam wherever somebody paints or moves them. Every other thing shows the picture that was chosen for it.
 */
const PATTERNS: Readonly<Record<string, 'x' | 'y' | 'both'>> = {
  prop_cinder_harbour_floor: 'both', prop_cinder_harbour_floor_joined: 'both',
  prop_cinder_harbour_edge_south: 'x', prop_cinder_harbour_edge_north: 'x', prop_cinder_harbour_edge_west: 'y', prop_cinder_harbour_edge_east: 'y',
};
const ROUND = 8, turn = (tile: number): number => (tile % ROUND + ROUND) % ROUND;
export function tileFrame(assetName: string, frame: number, tileX: number, tileY: number): number {
  if (!Object.hasOwn(PATTERNS, assetName)) return frame; const way = PATTERNS[assetName];
  return way === 'both' ? turn(tileY) * ROUND + turn(tileX) : turn(way === 'x' ? tileX : tileY);
}
