import { TERRAIN_PICTURE_SQUARE } from '@orchard/sim/terrain-pictures';
import { terrainBiomeAt } from './terrain-sampling.js';
import type { TerrainArray } from './terrain-array.js';

/**
 * What moves over the painted sea (wiki: Roadmap/Oceans) needs to know two things about a place: how far away land is, and how much land lies on the side
 * the wind comes from. Both follow from the tiles round it.
 */
const SIDE = TERRAIN_PICTURE_SQUARE, EDGE = 1, REACH = 13, WIDE = SIDE + (EDGE + REACH) * 2, KEPT = SIDE + EDGE * 2;
/** Beyond this many tiles from land nothing changes any more. */
export const SEA_FAR = 8;
const FAN = [-.48, -.24, 0, .24, .48] as const;

export interface SeaField {
  /** Tiles to the nearest land, 0 on land, at most `SEA_FAR`. By tile of the square. */
  depth(x: number, y: number): number;
  /** 0 in the open wind, 1 close behind land. By tile of the square, between the middles of tiles as well. */
  shelter(x: number, y: number): number;
}

/** `windX`, `windY`: where the wind blows to. */
export function seaField(terrain: TerrainArray, squareX: number, squareY: number, windX: number, windY: number): SeaField {
  const margin = EDGE + REACH, left = squareX * SIDE - margin, top = squareY * SIDE - margin, dry = new Uint8Array(WIDE * WIDE);
  let any = false;
  for (let y = 0; y < WIDE; y += 1) for (let x = 0; x < WIDE; x += 1) if (terrainBiomeAt(terrain, left + x, top + y) !== 'water') { dry[y * WIDE + x] = 1; any = true; }
  if (!any) return { depth: () => SEA_FAR, shelter: () => 0 };
  const lee = new Float32Array(KEPT * KEPT), depth = new Float32Array(SIDE * SIDE), towards = Math.atan2(-windY, -windX);
  const rays = FAN.map(turn => Array.from({ length: REACH }, (_, k) => Math.round(Math.sin(towards + turn) * (k + 1)) * WIDE + Math.round(Math.cos(towards + turn) * (k + 1))));
  for (let y = 0; y < KEPT; y += 1) for (let x = 0; x < KEPT; x += 1) {
    const at = (y + REACH) * WIDE + x + REACH;
    let sum = 0;
    for (const ray of rays) { const hit = ray.findIndex(step => dry[at + step] === 1); if (hit >= 0) sum += 1 - hit / REACH; }
    lee[y * KEPT + x] = Math.min(1, sum / FAN.length * 1.5);
  }
  for (let y = 0; y < SIDE; y += 1) for (let x = 0; x < SIDE; x += 1) {
    const cx = x + margin, cy = y + margin;
    let least = SEA_FAR * SEA_FAR;
    if (dry[cy * WIDE + cx] === 1) least = 0;
    for (let r = 1; r <= SEA_FAR && r * r < least; r += 1) {
      for (let k = -r; k <= r; k += 1) {
        const far = r * r + k * k;
        if (far < least && (dry[(cy - r) * WIDE + cx + k] === 1 || dry[(cy + r) * WIDE + cx + k] === 1 || dry[(cy + k) * WIDE + cx - r] === 1 || dry[(cy + k) * WIDE + cx + r] === 1)) least = far;
      }
    }
    depth[y * SIDE + x] = Math.max(0, Math.sqrt(least) - (least === SEA_FAR * SEA_FAR ? 0 : .5));
  }
  const inside = (v: number, most: number): number => Math.max(0, Math.min(most, v));
  return {
    depth: (x, y) => depth[inside(Math.floor(y), SIDE - 1) * SIDE + inside(Math.floor(x), SIDE - 1)]!,
    shelter: (x, y) => {
      const u = inside(x + EDGE - .5, KEPT - 1), v = inside(y + EDGE - .5, KEPT - 1), a = Math.min(KEPT - 2, Math.floor(u)), b = Math.min(KEPT - 2, Math.floor(v)), at = b * KEPT + a;
      const above = lee[at]! + (lee[at + 1]! - lee[at]!) * (u - a), below = lee[at + KEPT]! + (lee[at + KEPT + 1]! - lee[at + KEPT]!) * (u - a);
      return above + (below - above) * (v - b);
    },
  };
}

/** 0..1, the same for the same three numbers. */
export function seaHash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374_761_393) ^ Math.imul(y, 668_265_263) ^ Math.imul(seed, 1_274_126_177);
  h = Math.imul(h ^ (h >>> 13), 1_103_515_245);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
}
/** Soft noise, 0..1, with cells of `cell` px. */
export function seaNoise(x: number, y: number, cell: number, seed: number): number {
  const u = x / cell, v = y / cell, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b);
  const above = seaHash(i, j, seed), below = seaHash(i, j + 1, seed), top = above + (seaHash(i + 1, j, seed) - above) * p;
  return top + (below + (seaHash(i + 1, j + 1, seed) - below) * p - top) * q;
}
/** Colours of foam, bright and thin, by the climate's place in the painter's list: usual, cold, warm, volcanic, swamp. */
export const SEA_FOAM: readonly (readonly [bright: readonly [number, number, number], thin: readonly [number, number, number]])[] = [
  [[0xf4, 0xfb, 0xf5], [0xcd, 0xea, 0xe6]], [[0xf4, 0xfa, 0xfc], [0xcf, 0xe2, 0xe8]], [[0xfb, 0xff, 0xf6], [0xdc, 0xf5, 0xea]],
  [[0xe4, 0xe0, 0xe2], [0xaa, 0xb2, 0xbc]], [[0xc9, 0xcf, 0xa4], [0xa0, 0xac, 0x84]],
];
/** Wind that moves the sea: where it blows to, and 0..1 how strong. */
export interface SeaWind { readonly x: number; readonly y: number; readonly strength: number }
/** One turn of everything that moves over the sea. */
export const SEA_TURN_MS = 4_000;
