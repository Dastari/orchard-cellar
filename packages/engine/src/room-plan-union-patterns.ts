import type { RoomFloor, RoomLongInlay, RoomWall } from '@orchard/sim/room-plan';
import { hash, mod, noise, ramp, tone, type FloorPattern, type InlayPattern, type Ramp, type WallPattern } from './room-plan-tones.js';

/**
 * Walls, floors and woven rugs of the Farmers' Union hall (wiki: Roadmap/Guilds/Farmers' Union),
 * ported from the approved drawing program (`families/guilds/unioninside.mjs`, `bible/skins.mjs`, `bible/colours.mjs`).
 */
export const UNION_RAMPS = {
  honeystone: ramp('2a1c2a 4d3a42 75605d 9c8779 c1ae95 e0d1b3 f6ecd2'),
  timber: ramp('1c0d18 38191f 58291f 7a3f2c a05e3e c98a5a ecbc88'),
  oldwood: ramp('1f1620 3d2c33 5e4745 82675a a78a72 cbb092 ead6b6'),
  limewash: ramp('54404a 86706c b59d8a d8c5a8 efe1c4 fbf3de fffdf2'),
  oxblood: ramp('260a1a 4e1424 7c2430 a63d3c c9644f e79a78 f9cfac'),
  wheat: ramp('3a1e14 6e3f18 a86c1e d69a2e f0c44e fbe28a fff6c6'),
  canvas: ramp('34222c 634a48 957663 c4a582 e2cba4 f5e7c8 fffaea'),
} as const;

const { honeystone, timber, oldwood, limewash, oxblood, wheat, canvas } = UNION_RAMPS;

const blotch = (x: number, y: number, s: number, size = 14): number =>
  noise(x / size + 40, y / size + 40, s) * 0.7 + noise((x / size) * 2.3 + 9, (y / size) * 2.3 + 9, s + 1) * 0.3;

/** Rough courses of honey-coloured field stone (`bible/skins.mjs` stone). */
function fieldStone(u0: number, v: number, seed: number, h: number, w: number, base: number, gap = 0.24): number {
  const u = u0 + 300;
  const jj = Math.floor(v / h);
  const row = mod(v, h);
  const U = u + hash(jj, seed, 3) * w * 2;
  const c0 = Math.floor(U / w);
  const split = hash(c0, jj, seed + 7);
  const off = mod(U, w);
  let id = c0, a = off, len = w;
  if (split < 0.28) {
    const mid = w * (0.4 + split);
    if (off < mid) len = mid;
    else { a = off - mid; len = w - mid; id += 0.5; }
  } else if (split > 0.72 && hash(c0 + 1, jj, seed + 7) <= 0.72 && hash(c0 + 1, jj, seed + 7) >= 0.28) {
    len = w * 2;
  } else if (hash(c0 - 1, jj, seed + 7) > 0.72 && split <= 0.72 && split >= 0.28) {
    a = off + w; len = w * 2; id = c0 - 1;
  }
  const k = hash(id * 2, jj, seed);
  const g = blotch(u, v, seed + 20, 11);
  if (row < 0.5 || (a < 0.5 && len > 2)) return base - gap - (g > 0.6 ? 0.05 : 0);
  let t = base + (k - 0.5) * 0.32 * (k > 0.86 || k < 0.12 ? 1.25 : 0.7);
  if (row > h - 1) t += 0.1;
  else if (a < 1) t += 0.05;
  else if (row < 1.1) t -= 0.07;
  if (noise(u * 0.55, v * 0.7, seed) > 0.76) t -= 0.1;
  return t;
}

/** Field stone to the hip, timber rail, lime wash above, vertical timber posts (`unioninside.mjs` wall). */
const unionHallWall: WallPattern = ({ u, v, height }) => {
  const shade = v > height - 3 ? -0.16 : 0;
  if (v < 0.5) return tone(timber, 0.05);
  const postOffset = mod(u + 2, 64);
  if (postOffset < 5) {
    const t = 0.54 - (noise(v * 0.16 + 35, postOffset * 1.5, 5) > 0.66 ? 0.15 : 0) + (noise(v * 0.1 + 30, postOffset * 1.2, 7) > 0.78 ? 0.1 : 0);
    return tone(timber, t + shade);
  }
  if (v < 15) return tone(honeystone, fieldStone(u, v, 7, 5, 10, 0.56) + shade);
  if (v < 18) return tone(timber, (v > 17 ? 0.74 : 0.52) + shade);
  const b = blotch(u, v * 1.3, 11, 12);
  const bare = b - 0.86;
  if (bare > 0.02) return tone(honeystone, fieldStone(u, v, 7, 4, 6, 0.54) + shade);
  if (bare > 0) return tone(limewash, 0.72 - 0.26 + shade);
  const n = blotch(u, v, 7, 22);
  return tone(limewash, 0.72 + (n > 0.62 ? 0.1 : n < 0.36 ? -0.12 : 0) + shade);
};

export const UNION_WALLS = {
  union_hall: unionHallWall,
} as const satisfies Partial<Record<RoomWall, WallPattern>>;

const underWall = (foot: number): number => (foot < 4 ? 0.16 : 0);

/** Honey-coloured stone flagstones for the central Union hall (`unioninside.mjs` slab). */
const unionFlagstones: FloorPattern = (x, y, foot) => {
  const t = fieldStone(x, y, 12, 11, 17, 0.6, 0.2) * 0.8 + (noise(x * 0.4, y * 0.4, 9) > 0.72 ? -0.05 : 0);
  return tone(honeystone, t - underWall(foot));
};

/** Warm weathered timber planks for the office and seed room (`unioninside.mjs` plank). */
const unionPlanks: FloorPattern = (x, y, foot) => {
  const n = 7;
  const u = x + Math.floor(y / 49) * 31;
  const a = y + 200;
  const i = Math.floor(a / n);
  const q = mod(a, n);
  if (q < 0.5) return tone(oldwood, 0.52 - 0.3 - underWall(foot));
  const k = hash(i, 9, 9);
  let t = 0.52 + (k > 0.84 ? -0.13 : k < 0.14 ? 0.11 : (k - 0.5) * 0.1);
  if (q < 1) t += 0.13;
  else if (q > n - 0.5) t -= 0.08;
  else if (noise(u * 0.13 + i * 7, q * 1.4 + i * 3, 9 + i) > 0.72) t -= 0.12;
  const kn = hash(i, 9, 13) * 34;
  if (hash(i, 9, 15) > 0.55 && Math.hypot((q - n / 2) * 1.1, (mod(u, 49) - kn) * 0.75) < 1) t -= 0.18;
  return tone(oldwood, t - underWall(foot));
};

export const UNION_FLOORS = {
  union_flagstones: unionFlagstones,
  union_planks: unionPlanks,
} as const satisfies Partial<Record<RoomFloor, FloorPattern>>;

/** Woven oxblood, wheat and canvas rugs (`biomes/common/room.mjs` rug). */
const unionRug = (kind: 0 | 1) => (left: number, top: number, right: number, bottom: number): InlayPattern => {
  const W = right - left, H = bottom - top;
  return (x, y) => {
    const u = x - left, v = y - top;
    if (u < 0 || u > W || v < 0 || v > H) return null;
    const e = Math.min(u - 1.5, W - 1.5 - u, v, H - v);
    if (e < 0) return mod(Math.floor(y), 2) === 1 ? tone(oxblood, 0.3) : null;
    if (e < 0.5) return tone(oxblood, 0.1);
    const n = (noise(u * 0.7, v * 0.7, 3) - 0.5) * 0.14;
    if (e < 3) return tone(wheat, 0.56 + n);
    if (e < 3.5) return tone(oxblood, 0.2);
    if (kind === 0) {
      const p = Math.abs(mod(u + 400, 12) - 6) + Math.abs(mod(v + 400, 10) - 5) * 1.1;
      return p < 1.6 ? tone(canvas, 0.7 + n) : p < 2.6 ? tone(wheat, 0.5 + n) : tone(oxblood, 0.5 + n);
    }
    const q = Math.abs(u - W / 2) / W + Math.abs(v - H / 2) / H;
    return q < 0.1 ? tone(canvas, 0.7 + n) : q < 0.2 ? tone(wheat, 0.5 + n) : q < 0.24 ? tone(canvas, 0.6 + n) : tone(oxblood, 0.5 + n);
  };
};

export const UNION_INLAYS = {
  union_rug: unionRug(0),
  union_rug_diamond: unionRug(1),
} as const satisfies Partial<Record<RoomLongInlay, (left: number, top: number, right: number, bottom: number) => InlayPattern>>;

/** Cut walls and doorway posts of the Union hall are dark timber (`unioninside.mjs` cut: TIMBER). */
export const unionTrim = (look: RoomWall | RoomFloor): Ramp | undefined => (look.startsWith('union_') ? timber : undefined);
export const unionBrass = (look: RoomFloor): Ramp | undefined => (look.startsWith('union_') ? wheat : undefined);
