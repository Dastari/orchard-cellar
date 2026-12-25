import type { RoomFloor, RoomLongInlay, RoomWall } from '@orchard/sim/room-plan';
import { hash, mod, noise, ramp, tone, type Colour, type FloorPattern, type InlayPattern, type Ramp, type WallPattern } from './room-plan-tones.js';

/** The room of the sunken court: big blocks of sandstone with a painted band of people who carry things, and a floor of large slabs, ported from its drawing. */
export const COURT_RAMPS = {
  sandstone: ramp('3e2438 6a4450 95695a bd8f6c dcb584 f0d6a4 fdeecb'),
  night: ramp('0e0a1a 1b1528 2a2238 40364e 5e5470 8a80a0'),
  gild: ramp('5a3410 94601a c8902c ecc050 fbe48c fffbd0'),
  pale: ramp('3a3448 5e566c 878092 b0a9b2 d2cbc8 ebe4d8 faf5e8'),
  rim: ramp('3a3144 5f5264 8a7c88 b5a9a6 d8cdbe f0e6d2 fcf6e4'),
  ash: ramp('1c1c2c 34364a 52566c 767c90 9ca2b0 c2c6cc e4e4e2'),
  skin: ramp('3a1a14 6a3220 94502e b87244 d89a64 f0c08c'),
  linen: ramp('4e4048 80706c b4a290 d8cab0 efe6cc fcf8e8'),
  indigo: ramp('14163c 20306a 305494 4e84bc 8cbcd8 cfe8ee'),
  madder: ramp('3a0e26 6a1a34 9c3040 c85448 e4886a f6c4a0'),
  saffron: ramp('4a2414 86481c c0782a e6a83c f6d070 fdf0b4'),
} as const;
const { sandstone, night, gild, pale, rim, ash, skin, linen, indigo, madder, saffron } = COURT_RAMPS;
const ROBES = [linen, indigo, madder, linen, saffron] as const;
const near = (a: number, b: number, far: number): boolean => Math.abs(a - b) < far;

/** One painted person with the feet at 0: somebody who carries a bowl, a jar on the head, the tall one with a disc, a child, somebody with a staff. */
type Part = 'skin' | 'robe' | 'band' | 'gold';
function person(kind: number, u: number, v: number): Part | null {
  const size = kind === 2 ? 1.45 : kind === 3 ? 0.7 : 1, x = u / size, y = v / size;
  if (y < 0 || y > 26) return null;
  if (y < 4) return near(Math.abs(x), 1.3, 0.7) ? 'skin' : null;
  if (y < 13) return Math.abs(x) < 3.4 - (y - 4) * 0.16 ? (y > 7 && y < 8.4 ? 'band' : 'robe') : (kind === 0 || kind === 4) && y > 10 && y < 11.6 && x > 0 && x < 6.6 ? 'skin' : null;
  if (y < 14.4) return Math.abs(x) < 1 ? 'skin' : null;
  if (Math.hypot(x, y - 16.6) < 2.5) return 'skin';
  if (kind === 4 && near(x, 6.4, 0.5) && y < 22) return 'gold';
  if (kind === 1 && y > 19 && y < 25 && Math.abs(x) < 1.6 + Math.sin((y - 19) / 6 * 3.1) * 1.8) return 'band';
  if (kind === 2 && y > 19 && y < 21 && Math.abs(x) < 6.4) return 'gold';
  return null;
}
/** Height of a course and length of a block, and where the painted band stands. */
const COURSE = 13, BLOCK = 30, BAND = 19, APART = 19;
function block(u: number, v: number): number {
  const row = Math.floor(v / COURSE), long = BLOCK * (0.8 + hash(row, 6, 7) * 0.4), along = u + 400 + mod(row, 2) * long * 0.5 + hash(row, 6, 3) * 9, one = Math.floor(along / long), a = mod(along, long), b = mod(v, COURSE), chance = hash(one, row, 6), whole = 0.44 + (chance - 0.5) * 0.13;
  if (a < 0.5 || b < 0.5) return whole - 0.15;
  if (hash(one, row, 11) < 0.1 && Math.hypot(a - long, (b - COURSE) * 1.4) < 2 + chance * 3) return whole - 0.2;
  return whole + (a > long - 1 || b > COURSE - 1 ? 0.06 : 0) - (noise(u * 0.05 + 20, v * 0.05, 8) > 0.68 ? 0.07 : 0);
}
const painted: WallPattern = ({ u, v, height }) => {
  const shade = height - v < 3 ? -0.14 : 0;
  if (v < 5) return tone(night, v > 4 ? 0.62 : mod(u + 400, BLOCK) < 0.5 ? 0.2 : 0.42);
  const stone = block(u, v), q = v - BAND;
  if (q > -4 && q < 32) {
    if (q < -2.6 || q > 30.4) return tone(gild, 0.5);
    if (q < -1.4 || q > 29.2) return tone(night, 0.4);
    // Where the plaster has come off the blocks show.
    if (noise(u * 0.07 + 30, v * 0.09, 8) > 0.7) return tone(sandstone, stone);
    const at = Math.floor(u / APART), part = person(Math.floor(hash(at, 6, 11) * 5), mod(u, APART) - APART / 2 + 1, q);
    if (part !== null) return part === 'skin' ? tone(skin, 0.4) : part === 'gold' ? tone(gild, 0.7) : part === 'band' ? tone(ROBES[mod(at + 2, 5)]!, 0.5) : tone(ROBES[mod(at, 5)]!, 0.62);
    return tone(sandstone, 0.7 + (noise(u * 0.2 + 40, v * 0.2, 6) - 0.5) * 0.06);
  }
  return tone(sandstone, stone + shade - (v > BAND + 32 ? 0.04 : 0));
};
export const COURT_WALLS = { court_painted: painted } as const satisfies Partial<Record<RoomWall, WallPattern>>;

/** Slabs two paces wide, laid in rows, with a little sand blown to the walls. */
const flags: FloorPattern = (x, y, foot) => {
  const wide = 30, deep = 21, row = Math.floor(y / deep), along = x + mod(row, 2) * wide / 2, a = mod(along, wide), b = mod(y, deep), dark = foot < 4 ? 0.14 : 0;
  if (a < 0.5 || b < 0.5) return tone(sandstone, 0.4 - dark);
  return tone(sandstone, 0.5 + (hash(Math.floor(along / wide), row, 5) - 0.5) * 0.11 - (noise(x * 0.055, y * 0.055, 8) > 0.7 ? 0.07 : 0) + (a < 1.2 || b < 1.2 ? 0.05 : 0) - dark);
};
/** The way in: pale treads. */
const treads: FloorPattern = (_x, y, foot) => tone(pale, (mod(y, 6) < 0.6 ? 0.4 : mod(y, 6) < 1.6 ? 0.76 : 0.64) - (foot < 3 ? 0.14 : 0));
export const COURT_FLOORS = { court_flags: flags, court_treads: treads } as const satisfies Partial<Record<RoomFloor, FloorPattern>>;

type LongInlay = (left: number, top: number, right: number, bottom: number) => InlayPattern;
/** The mat behind the door, of grey wool with a pale edge. */
const mat: LongInlay = (left, top, right, bottom) => (x, y): Colour | null => {
  const u = x - left, v = y - top, w = right - left, h = bottom - top, edge = Math.min(u, w - u, v - 1, h - 1 - v);
  if (u < 0 || u > w || v < 0 || v > h) return null;
  if (edge < 0) return mod(Math.floor(u), 2) === 1 ? tone(ash, 0.6) : null;
  return edge < 0.5 ? tone(ash, 0.06) : edge < 2.6 ? tone(pale, mod(x + y, 4) < 2 ? 0.6 : 0.4) : edge < 3.2 ? tone(ash, 0.1) : tone(ash, 0.34 + (mod(v, 3) < 0.7 ? -0.08 : 0));
};
export const COURT_INLAYS = { court_mat: mat } as const satisfies Partial<Record<RoomLongInlay, LongInlay>>;

/** Cut walls, the posts of doorways and the strip between two floors are of pale stone, a little warmer than the treads, so that a strip shows on them. */
export const courtTrim = (look: RoomWall | RoomFloor): Ramp | undefined => (look.startsWith('court_') ? rim : undefined);
