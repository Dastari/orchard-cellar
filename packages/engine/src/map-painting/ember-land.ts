/**
 * Land of ash and fire (wiki: World/Painted Cliffs). The map says ash or lava, and that the sea has height 0 like any other. The painters are told what
 * follows from that: where lava runs on under a bridge, where the ash is cooled lava, cinder or black sand, and that the sea lies one step below this coast.
 */
import { EMBER_REACH, emberSoil } from '@orchard/terrain-painter';

const LAND: ReadonlySet<string> = new Set(['volcanic_ash', 'lava', 'black_beach']);
/** Flat shore of this land: it lies as low as the sea, below the ash. */
export const BLACK_BEACH = 'black_beach';
/** The sea lies low this far round. No square reads both the coast and the end of it, so no step is ever drawn in open water. */
const SEA_REACH = 40;
/** A bridge is at most this many tiles from one bank of lava to the other, and a river at least so wide. Narrower strips of ash are land. */
const BRIDGE = 4, RIVER = 5;
/** Lava lies still in the middle of a pool that is at least twice this and one tile wide. No river is. */
const POOL = 5;

export interface EmberLand {
  /** Land of this kind, or the sea round it. */
  readonly near: (x: number, y: number) => boolean;
  /** Ash or lava lies in this part of the map; the far edges do not count. */
  readonly landIn: (x0: number, y0: number, x1: number, y1: number) => boolean;
  /** Lava, also where it runs under a bridge. */
  readonly molten: (x: number, y: number) => boolean;
  /** Ground of a tile of this land, a name of the painter. */
  readonly ground: (x: number, y: number) => string;
  /** This sea lies one step below the coast. */
  readonly lowSea: (x: number, y: number) => boolean;
  /** Black sand, as low as that sea. */
  readonly lowSand: (x: number, y: number) => boolean;
}

export interface EmberMap {
  readonly left: number; readonly top: number; readonly width: number; readonly height: number;
  readonly biome: (x: number, y: number) => string;
  readonly level: (x: number, y: number) => number;
}

/** Null on a map without ash and lava. */
export function emberLand({ left, top, width, height, biome, level }: EmberMap): EmberLand | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let y = top; y < top + height; y += 1) for (let x = left; x < left + width; x += 1) if (LAND.has(biome(x, y))) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x0 > x1) return null;
  const near = (x: number, y: number): boolean => x >= x0 - SEA_REACH && x <= x1 + SEA_REACH && y >= y0 - SEA_REACH && y <= y1 + SEA_REACH;
  const wide = x1 - x0 + 1, inside = (x: number, y: number): boolean => x >= x0 && x <= x1 && y >= y0 && y <= y1, at = (x: number, y: number): number => (y - y0) * wide + x - x0;
  /** 1: lava, 2: lava under a bridge, 3: lava that lies still. */
  const fire = new Uint8Array(wide * (y1 - y0 + 1)), isFire = (x: number, y: number): boolean => inside(x, y) && fire[at(x, y)] !== 0;
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) if (biome(x, y) === 'lava') fire[at(x, y)] = 1;
  const reaches = (x: number, y: number, step: number): boolean => {
    for (let n = 1; n <= BRIDGE; n += 1) if (level(x, y + n * step) !== level(x, y)) return false; else if (biome(x, y + n * step) === 'lava') return true;
    return false;
  };
  const spans = (x: number, y: number): boolean => biome(x, y) !== 'lava' && biome(x, y) !== 'water' && reaches(x, y, -1) && reaches(x, y, 1);
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
    if (!spans(x, y)) continue;
    const from = x;
    while (x < x1 && spans(x + 1, y)) x += 1;
    if (x - from + 1 >= RIVER) for (let i = from; i <= x; i += 1) fire[at(i, y)] = 2;
  }
  const full = (x: number, y: number): boolean => { for (let b = -POOL; b <= POOL; b += 1) for (let a = -POOL; a <= POOL; a += 1) if (!isFire(x + a, y + b)) return false; return true; };
  const middles: (readonly [number, number])[] = [];
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) if (fire[at(x, y)] === 1 && full(x, y)) middles.push([x, y]);
  for (const [x, y] of middles) for (let b = -POOL; b <= POOL; b += 1) for (let a = -POOL; a <= POOL; a += 1) fire[at(x + a, y + b)] = 3;
  const away = (x: number, y: number, is: (x: number, y: number) => boolean): number => {
    let least = 99;
    for (let b = -EMBER_REACH; b <= EMBER_REACH; b += 1) for (let a = -EMBER_REACH; a <= EMBER_REACH; a += 1) if (a * a + b * b < least * least && is(x + a, y + b)) least = Math.sqrt(a * a + b * b);
    return least;
  };
  const lowSea = (x: number, y: number): boolean => near(x, y) && biome(x, y) === 'water';
  const landIn = (a0: number, b0: number, a1: number, b1: number): boolean => {
    for (let y = Math.max(b0, y0); y < Math.min(b1, y1 + 1); y += 1) for (let x = Math.max(a0, x0); x < Math.min(a1, x1 + 1); x += 1) if (LAND.has(biome(x, y))) return true;
    return false;
  };
  return {
    near, landIn, lowSea, lowSand: (x, y) => biome(x, y) === BLACK_BEACH && level(x, y) === 0, molten: isFire,
    ground: (x, y) => biome(x, y) === BLACK_BEACH ? 'blackbeach' : isFire(x, y) ? (fire[at(x, y)] === 3 ? 'lavalake' : 'lava') : emberSoil(x, y, away(x, y, (a, b) => isFire(a, b) && level(a, b) === level(x, y)), level(x, y) === 0 ? away(x, y, lowSea) : 99),
  };
}
