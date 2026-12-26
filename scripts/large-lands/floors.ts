/**
 * What a drafted land has under one's feet away from its ways: patches that belong to what grows there, and never one colour from edge to edge. The things that
 * stand on it (`wild.ts`) read the ground again, so a grove stands on leaves and a clearing lies in the light.
 */
import type { MapDocumentV3 } from '@orchard/sim';

/** Names of `LAND_GROUNDS` (`@orchard/terrain-painter`). */
const HARD_ONES = ['leaffloor', 'bogmoss', 'peat', 'reedland', 'jmoss', 'redearth', 'threads', 'spore', 'dunes', 'gravel', 'thinsnow', 'cinder', 'silvermoss', 'strands', 'deepturf', 'hump', 'mire'] as const;
export type Floor = typeof HARD_ONES[number] | 'forest' | 'sunny' | 'heath' | 'dry' | 'lush' | 'shade' | 'lawn' | null;
interface Spot { readonly x: number; readonly y: number; /** Tiles to a river or lake, to a way, and to a wood nobody walks into. */ readonly water: number; readonly way: number; readonly wood: number; readonly noise: (x: number, y: number, wide: number) => number }

/** By biome of the plan. Grounds with a hard edge (leaves, moss, peat) come in patches wide enough to be one; shades of grass run into each other. */
const FLOORS: Readonly<Record<string, (spot: Spot) => Floor>> = {
  // Needles and leaves under the old trees, moss where it stays damp, grass between, and light only in the clearings.
  'tall forest': ({ x, y, water, wood, noise }) => {
    const grove = groveAt(noise, x, y); if (grove < -.42 && wood > 3) return 'sunny';
    if (noise(x + 1700, y + 200, 21) * .7 + noise(x + 1700, y, 7) * .3 + Math.max(0, 6 - water) * .06 > .34) return 'bogmoss';
    return grove > -.06 || wood < 2.5 ? 'leaffloor' : 'forest';
  },
  // Heather and dry grass over peat, which lies open in the hollows.
  moor: ({ x, y, water, way, noise }) => {
    const wet = noise(x + 2100, y, 19) * .72 + noise(x, y + 2100, 6) * .28 + Math.max(0, 5 - water) * .04; if (wet > .4 && way > 2.5) return 'peat';
    return noise(x + 900, y + 900, 23) * .7 + noise(x + 900, y, 8) * .3 > .02 ? 'dry' : 'heath';
  },
  // A meadow by the sea: long wet grass at the water, short and light on the rises.
  green: ({ x, y, water, noise }) => { const v = noise(x + 700, y + 1100, 27) * .7 + noise(x, y + 700, 9) * .3; return water < 4 || v > .3 ? 'lush' : v < -.22 ? 'sunny' : v > .08 ? 'shade' : null; },
};
/** The other lands: their main ground, a second one in wide patches and a third one here and there or where it is wet. The numbers are how much noise it takes. */
const patched = (second: Floor, much: number, third: Floor, little: number, wet: Floor = null) => ({ x, y, water, noise }: Spot): Floor => {
  if (wet !== null && water < 3.5 + noise(x, y, 8) * 2) return wet;
  if (noise(x + 1900, y + 500, 22) * .7 + noise(x + 1900, y, 7) * .3 > little) return third; return noise(x + 300, y + 1500, 28) * .7 + noise(x, y + 1500, 8) * .3 > much ? second : null;
};
const OTHERS: typeof FLOORS = {
  swamp: patched('bogmoss', .02, 'reedland', .42, 'reedland'), jungle: patched('jmoss', .08, 'redearth', .5, 'jmoss'), mushroom: patched('threads', .22, 'spore', .4), desert: patched('dunes', .1, 'gravel', .4),
  snow: patched('thinsnow', .24, 'thinsnow', .5), volcanic: patched('cinder', .06, 'cinder', .5), ethereal: patched('silvermoss', .24, 'strands', .44), desolate: patched('hump', .16, 'mire', .46),
};
export const floorOf = (biome: string, spot: Spot): Floor => (FLOORS[biome] ?? OTHERS[biome])?.(spot) ?? null;
/** Where the old trees of the Tall Wood stand close, 1 to -1. */
export const groveAt = (noise: Spot['noise'], x: number, y: number): number => noise(x + 1300, y, 30) * .66 + noise(x, y + 1300, 9) * .34;
export const HARD: ReadonlySet<Floor> = new Set<Floor>(HARD_ONES);

/** The ground somebody chose for a tile of a map. */
export const floorAt = (cell: MapDocumentV3['cells'][string] | undefined): string | null => (cell?.parts?.find(({ slot }) => slot === 'ground') as { readonly family?: string } | undefined)?.family ?? null;
