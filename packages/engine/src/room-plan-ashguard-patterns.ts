import type { RoomFloor, RoomLongInlay, RoomWall } from '@orchard/sim/room-plan';
import { hash, mod, noise, ramp, tone, type FloorPattern, type InlayPattern, type Ramp, type WallPattern } from './room-plan-tones.js';

/**
 * Walls, floors and rugs of the Ashguard hall (wiki: Roadmap/Guilds/Ashguard), ported from the approved drawing program
 * (`families/guilds/inside.mjs`, `families/biomes/volcanic`): hewn dark basalt to the shoulder, pale tuff above it.
 */
export const ASHGUARD_RAMPS = {
  basalt: ramp('0d0c18 1b1a2b 2e2d42 46465e 65677e 8b8fa0 bcc0c6'),
  tuff: ramp('2a2231 4a3f4c 72656b 998b89 bdb0a7 dcd2c4 f3ecde'),
  ashwood: ramp('1a1218 34222a 553840 7c5650 a57f6a c9aa8a e6d0ac'),
  rust: ramp('2a0c18 541a22 862f2a b04c34 d27850 ecae80'),
  yolk: ramp('3c2612 6e4a1a a47822 d0a53a eccc6c faeab0'),
  char: ramp('0e0c14 1c1820 2e2830 463e44 66595a 8e7e76'),
  canvas: ramp('34222c 634a48 957663 c4a582 e2cba4 f5e7c8 fffaea'),
} as const;
const { basalt, tuff, ashwood, rust, yolk, char, canvas } = ASHGUARD_RAMPS;

const blotch = (x: number, y: number, seed: number, size: number): number =>
  noise(x / size + 40, y / size + 40, seed) * 0.7 + noise((x / size) * 2.3 + 9, (y / size) * 2.3 + 9, seed + 1) * 0.3;

/** Large hewn blocks with a lit upper edge. */
function hewn(u0: number, v: number, base: number, h: number, w: number, seed: number): number {
  const u = u0 + 300, course = Math.floor(v / h), along = u + (mod(course, 2) ? w * 0.5 : 0) + (hash(course, seed) - 0.5) * 6;
  const up = mod(v, h), block = hash(Math.floor(along / w), course, seed), broad = blotch(u, v, seed + 5, 22);
  if (mod(along, w) < 0.6 || up < 0.6) return base - 0.22;
  if (up > h - 1.2) return base + 0.12;
  return base + (block > 0.84 ? 0.1 : block < 0.16 ? -0.1 : (block - 0.5) * 0.06) + (broad > 0.62 ? 0.05 : broad < 0.36 ? -0.06 : 0);
}
/** Soft pale stone in smooth courses. */
function sawn(u0: number, v: number, base: number, h: number, w: number, seed: number): number {
  const u = u0 + 300, course = Math.floor(v / h), along = u + (mod(course, 2) ? w * 0.5 : 0) + (hash(course, seed, 2) - 0.5) * 5;
  const up = mod(v, h), block = hash(Math.floor(along / w), course, seed), broad = blotch(u, v, seed + 9, 20);
  const face = base + (block > 0.86 ? 0.1 : block < 0.16 ? -0.12 : (block - 0.5) * 0.07) + (broad > 0.62 ? 0.06 : broad < 0.36 ? -0.08 : 0);
  if (up < 0.5 || mod(along, w) < 0.5) return face - 0.2 * (broad > 0.4 ? 1 : 0.55);
  return face + (up > h - 1 ? 0.07 : 0) - (noise(u * 0.9, v * 0.9, seed + 4) > 0.83 ? 0.12 : 0);
}

const hallWall: WallPattern = ({ u, v }) =>
  v < 17 ? tone(basalt, hewn(u, v, 0.4, 8, 17, 7)) : v < 19 ? tone(basalt, v > 18 ? 0.7 : 0.5) : tone(tuff, sawn(u, v, 0.54, 8, 16, 10));
export const ASHGUARD_WALLS = { ashguard_hall: hallWall } as const satisfies Partial<Record<RoomWall, WallPattern>>;

const underWall = (foot: number): number => (foot < 4 ? 0.14 : 0);
const flags = (stone: Ramp, w: number, h: number, base: number): FloorPattern => (x, y, foot) => {
  const row = Math.floor(y / h), along = x + (mod(row, 2) ? w * 0.5 : 0);
  const joint = mod(along, w) < 0.5 || mod(y, h) < 0.5;
  return tone(stone, (joint ? base - 0.11 : base + (hash(Math.floor(along / w), row, 5) - 0.5) * 0.07) - underWall(foot));
};
const planks: FloorPattern = (x, y, foot) => {
  const board = Math.floor(y / 9), along = x + hash(board, 7) * 60;
  return tone(ashwood, (mod(y, 9) < 0.5 || mod(along, 58) < 0.5 ? 0.35 : 0.44 + (hash(board, Math.floor(along / 58), 3) - 0.5) * 0.06) - underWall(foot));
};
export const ASHGUARD_FLOORS = {
  ashguard_flags: flags(basalt, 24, 15, 0.47),
  ashguard_planks: planks,
  ashguard_store_flags: flags(tuff, 24, 16, 0.46),
} as const satisfies Partial<Record<RoomFloor, FloorPattern>>;

type LongInlay = (left: number, top: number, right: number, bottom: number) => InlayPattern;
/** Woven rugs with a border, fringed at both ends; `diamond` has one figure in the middle, the other small ones all over. */
const rug = (ground: Ramp, border: Ramp, figure: Ramp, diamond: boolean): LongInlay => (left, top, right, bottom) => {
  const w = right - left, h = bottom - top;
  return (x, y) => {
    const u = x - left, v = y - top;
    if (u < 0 || u > w || v < 0 || v > h) return null;
    const edge = Math.min(u - 1.5, w - 1.5 - u, v, h - v);
    if (edge < 0) return mod(Math.floor(y), 2) === 1 ? tone(ground, 0.3) : null;
    if (edge < 0.5) return tone(ground, 0.1);
    const worn = (noise(u * 0.7, v * 0.7, 3) - 0.5) * 0.14;
    if (edge < 3) return tone(border, 0.56 + worn);
    if (edge < 3.5) return tone(ground, 0.2);
    if (!diamond) {
      const p = Math.abs(mod(u + 400, 12) - 6) + Math.abs(mod(v + 400, 10) - 5) * 1.1;
      return p < 1.6 ? tone(figure, 0.7 + worn) : p < 2.6 ? tone(border, 0.5 + worn) : tone(ground, 0.5 + worn);
    }
    const q = Math.abs(u - w / 2) / w + Math.abs(v - h / 2) / h;
    return q < 0.1 ? tone(figure, 0.7 + worn) : q < 0.2 ? tone(border, 0.5 + worn) : q < 0.24 ? tone(figure, 0.6 + worn) : tone(ground, 0.5 + worn);
  };
};
/** The low step before the board, worn pale by everybody who stood there. */
const step: LongInlay = (left, top, right, bottom) => (x, y) => {
  if (x < left || x > right || y < top || y > bottom) return null;
  const edge = Math.min(x - left, right - x), v = y - top, h = bottom - top;
  if (v > h - 1) return tone(basalt, 0.16);
  if (edge < 0.6 || v < 0.6) return tone(basalt, 0.3);
  return tone(tuff, (v > h - 2.4 ? 0.8 : 0.52) + (noise(x * 0.05, y * 0.1, 4) > 0.56 ? 0.08 : 0) - (mod(x, 27) < 0.6 ? 0.16 : 0));
};
export const ASHGUARD_INLAYS = {
  ashguard_rug: rug(rust, yolk, canvas, true),
  ashguard_rug_char: rug(char, rust, canvas, false),
  ashguard_step: step,
} as const satisfies Partial<Record<RoomLongInlay, LongInlay>>;

/** Cut walls, doorway posts and the strips between two floors are basalt. */
export const ashguardTrim = (look: RoomWall | RoomFloor): Ramp | undefined => (look.startsWith('ashguard_') ? basalt : undefined);
