import type { RoomFloor, RoomWall } from '@orchard/sim/room-plan';
import { hash, mod, noise, ramp, tone, type Colour, type FloorPattern, type Ramp, type WallPattern } from './room-plan-tones.js';

/** The seven quarters of the old drains, ported from their drawing. Each has stone, light and water of its own, so one learns the way by heart. */
const damp = ramp('0b0c18 1a1d2e 2c3246 434c62 626e84 8a97a8 b9c4ca'), brick = ramp('150c14 2a171d 432429 613633 80503f a2745a c8a283'), murk = ramp('07100f 0e1c1a 17302a 24483c 38654e 5b8a66 93b78c');
const moss = ramp('0c2830 174536 2a6a3c 478a42 76b052 aed070 d8e8a0'), old = ramp('0e1218 1c242a 303b40 4a585a 6a7a78 93a29a c2ccbc'), pale = ramp('1c1418 3c2c28 634a3c 8c6c50 b2926c d2b88c ecdcb4');
const ochre = ramp('1c0f10 3c1f1a 663522 92522c b9763a d89e54 f0c98a'), copper = ramp('1c0c10 44201c 7a3a26 ac5c34 d68a4c f2ba7a fde4b4'), verdigris = ramp('0c2024 18403e 2a6a5e 48967e 80c0a0 b8e0c4');
const mud = ramp('0e0b10 1f1820 352a2a 4e4036 6b5a46 8d7a5c b0a07c'), wood = ramp('1a0f12 38211c 5a3826 7e5434 a47848 c89e68'), clear = ramp('06141c 0c2630 163e4a 24606a 3a8a8e 62b4ac a4dcc8');
const sea = ramp('07131c 0d2430 173a4a 265a6c 3f8394 74b0b8 b4dcd8'), bone = ramp('2a2628 5a5450 8c867a bcb6a4 e4e0d0'), root = ramp('150d10 2e1c18 4c3222 6e4c30 936c44 b89464');
const warmPaving = ramp('150f14 2a1d20 41302e 594239 74594a 94755c b89a78'), dryPaving = ramp('18141a 302829 4a3e39 65564a 837159 a4906e c8b48c');
export const DRAIN_WATER_RAMPS = { murk, moss, clear, sea } as const;

const COURSE = 4.2;
const bricks = (u: number, v: number, long: number, seed: number): number => {
  const row = Math.floor(v / COURSE), along = u + mod(row, 2) * long / 2 + 4000, up = mod(v, COURSE), chance = hash(Math.floor(along / long), row, seed);
  return up < .6 || mod(along, long) < .6 ? .14 : .46 + (chance - .5) * .18 + (up > COURSE - .6 ? .1 : 0) - (chance > .92 ? .16 : 0);
};
/** Moss climbs from the floor up to about `deep` pixels. */
const wetFoot = (u: number, v: number, stone: Ramp, shade: number, deep: number): Colour =>
  v < deep + noise(u * .1, 1, 4) * 8 && noise(u * .4, v * .5, 7) > .42 ? tone(moss, shade * .72) : tone(stone, shade);
/** The course of stone every wall stands on. */
const footing = (v: number, stone: Ramp): Colour => tone(stone, v < .6 ? .1 : v > 2.4 ? .7 : .42);
/** It grows darker towards the vault. */
const vault = (v: number): number => (v > 36 ? (v - 36) * .02 : 0);
/** Roots that came through the roof. */
function roots(u: number, v: number, height: number): Colour | null {
  const down = height - v;
  for (let near = -1; near < 2; near++) {
    const which = Math.floor(u / 23) + near, long = 12 + hash(which, 2, 3) * 30;
    if (hash(which, 7, 3) < .34 || down > long) continue;
    const middle = which * 23 + hash(which, 1, 3) * 20 + Math.sin(down * .16 + which) * 3 + Math.sin(down * .5 + which * 2) * .8, wide = 2.4 * (1 - down / long) + .5, off = u - middle;
    if (Math.abs(off) < wide) return tone(root, Math.abs(off) > wide - .5 ? .1 : off < -wide * .2 ? .78 : .5);
    if (down > long * .4 && Math.abs(off - (down - long * .4) * .5) < .7) return tone(root, .4);
  }
  return null;
}
const RIBS = 96;
/** A stone rib every six tiles holds up the vault. */
function rib(u: number, v: number): Colour | null {
  const across = mod(u + 24, RIBS);
  return across >= 9 ? null : tone(damp, mod(v, 9) < .6 ? .2 : across < .6 || across > 8.4 ? .16 : .56 - across * .02);
}
const green: WallPattern = ({ u, v, height }) => {
  if (v < 3) return footing(v, damp);
  const other = roots(u, v, height) ?? rib(u, v);
  if (other !== null) return other;
  const shade = bricks(u, v, 10, 4) - vault(v);
  return noise(u * .06, v * .09, 21) > .72 ? tone(moss, shade * .64) : wetFoot(u, v, brick, shade, 11);
};
/** The tide has left a white line, and a ring to tie a boat to hangs in every bay. */
const quay: WallPattern = ({ u, v }) => {
  if (v < 3) return footing(v, damp);
  const pier = rib(u, v);
  if (pier !== null) return pier;
  const x = mod(u, RIBS), ring = Math.hypot(x - 58, v - 15);
  if (Math.abs(ring - 3.6) < .9) return tone(damp, ring > 3.6 ? .3 : .82);
  if (Math.abs(x - 58) < 1.4 && Math.abs(v - 19.4) < 1.4) return tone(damp, .6);
  const shade = bricks(u, v, 10, 4) - vault(v), line = 20 + noise(u * .05, 2, 9) * 3;
  if (Math.abs(v - line) < .7 + noise(u * .3, 1, 3)) return tone(bone, .5 + (hash(Math.floor(u), 3) - .5) * .3);
  return v < line ? tone(damp, shade * .78) : wetFoot(u, v, brick, shade, 0);
};
/** Great blocks, older than the town. */
const blocks: WallPattern = ({ u, v }) => {
  if (v < 3) return footing(v, old);
  const high = 11.5, row = Math.floor((v - 3) / high), long = 21 + mod(row * 7, 9), along = u + row * 9 + 4000, a = mod(along, long), y = mod(v - 3, high);
  const edge = Math.min(a, long - a, y, high - y);
  if (edge < .3 + noise(u * .5, v * .5, 8) * .77) return tone(old, .1);
  if (row === 3 && y > 3 && y < 8 && Math.abs(Math.abs(mod(u, 12) - 6) - Math.abs(y - 5.5) * 1.6) < .7) return tone(old, .3);
  const shade = .5 + (hash(Math.floor(along / long), row, 5) - .5) * .2 + (y > high - 2 ? .14 : y < 2 ? -.12 : 0) + (a < 1.8 ? .08 : 0) - vault(v) * .6;
  return noise(u * .05, v * .08, 31) > .76 ? tone(moss, shade * .6) : tone(old, noise(u * .5, v * .5, 14) > .8 ? shade + .13 : shade);
};
/** Pale brick behind the props of the builders, who have not come to the end of it. */
const dry: WallPattern = ({ u, v, height }) => {
  if (v < 3) return footing(v, pale);
  const x = mod(u + 10, 80), down = height - v;
  if (x < 7) return tone(wood, x < .6 || x > 6.4 ? .1 : mod(v, 17) < .7 ? .3 : x < 2 ? .84 : .6 + (noise(x * 2, v * .2, 5) - .5) * .2);
  if (down < 6) return tone(wood, down < .6 || down > 5.4 ? .1 : down < 2 ? .8 : .56);
  if (down < 13 && x < 14 && Math.abs(16.6 - down - x) < 1.8) return tone(wood, .5);
  const top = 30 + Math.floor(noise(Math.floor(u / 9) * .7, 1, 12) * 5) * COURSE;
  if (hash(Math.floor((u + 10) / 80), 5) > .5 && v > top) return tone(mud, .34 + noise(u * .2, v * .2, 3) * .24);
  if (Math.abs(v - 24 - Math.sin(u * .01)) < .4 && hash(Math.floor(u / 3), 8) > .2) return tone(bone, .8);
  return tone(pale, bricks(u, v, 9, 6) + .04 - vault(v) * .5);
};
/** Field stones laid without a line; the water has stood as high as the dark part. */
const low: WallPattern = ({ u, v }) => {
  if (v < 3) return footing(v, mud);
  const x = u / 9, y = v / 6.4, column = Math.floor(x), row = Math.floor(y);
  let nearest = 99, next = 99, chance = 0;
  for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
    const a = column + i, b = row + j, far = Math.hypot((x - a - .5 - (hash(a, b, 3) - .5) * .7) * 1.05, y - b - .5 - (hash(a, b, 4) - .5) * .5);
    if (far < nearest) { next = nearest; nearest = far; chance = hash(a, b, 9); } else if (far < next) next = far;
  }
  const gap = next - nearest;
  if (gap < .1) return tone(mud, .12);
  const shade = .56 + (chance - .5) * .26 - nearest * .2 - vault(v) + (gap > .3 ? .05 : 0);
  if (v < 17 + noise(u * .05, 3, 5) * 6) return noise(u * .3, v * .2, 6) > .55 ? tone(murk, shade * .95) : tone(mud, shade * .72);
  return noise(u * .06, v * .08, 6) > .7 ? tone(moss, shade * .7) : tone(mud, shade + .06);
};
const PIPES = [{ at: 36, thick: 3, metal: copper, joint: 46 }, { at: 27.6, thick: 2.2, metal: verdigris, joint: 58 }] as const;
const warm: WallPattern = ({ u, v }) => {
  if (v < 3) return footing(v, ochre);
  for (const { at, thick, metal, joint } of PIPES) {
    const off = v - at, along = mod(u + at * 3, joint), far = Math.abs(off);
    if (along < 5 && far < thick + .9) return tone(metal, far > thick + .3 ? .1 : along < .6 || along > 4.4 ? .14 : .5 + off / thick * .34);
    if (far < thick) return tone(metal, far > thick - .5 ? .12 : .42 + off / thick * .42);
    if (off < -thick && off > -thick - 2.4) return tone(ochre, .16);
  }
  return tone(ochre, bricks(u, v, 11, 8) - vault(v) - (noise(u * .05, v * .04, 15) > .62 ? .14 : 0));
};
/** Blind arches, with the light of the water on them. */
const cistern: WallPattern = ({ u, v }) => {
  if (v < 3) return footing(v, old);
  const x = mod(u, 58) - 29, far = Math.hypot(x, Math.max(0, v - 20)), light = Math.sin(u * .22 + Math.sin(v * .3) * 1.6) + Math.sin(v * .5 + u * .08), ring = Math.abs(far - 19.6);
  if (ring < 1.8) return tone(old, ring > 1.3 ? .16 : mod(v > 20 ? Math.atan2(x, v - 20) * 19 : v, 6.4) < .6 ? .3 : .78);
  if (far < 18) return light > 1.72 ? tone(sea, .5) : tone(old, .3 + (v < 14 ? -.08 : 0) + (far > 16.6 ? -.12 : 0));
  return light > 1.8 ? tone(sea, .64) : tone(old, .54 + (noise(u * .08, v * .05, 3) - .5) * .2 - vault(v) * .5 - (v < 15 ? .1 : 0));
};
export const DRAIN_QUARTER_WALLS = { drain_quay: quay, drain_green: green, drain_old: blocks, drain_dry: dry, drain_low: low, drain_warm: warm, drain_cistern: cistern } as const satisfies Partial<Record<RoomWall, WallPattern>>;

/** The paving of a quarter: how large its slabs are and how much they differ. */
interface Paving { readonly stone: Ramp; readonly long: number; readonly wide: number; readonly shade: number; readonly spread: number; readonly seed: number }
const slabs = ({ stone, long, wide, shade, spread, seed }: Paving, x: number, y: number): Colour => {
  const row = Math.floor(y / wide), along = x + mod(row, 2) * long / 2;
  return mod(y, wide) < .7 || mod(along, long) < .7 ? tone(stone, .2)
    : tone(stone, shade + (hash(Math.floor(along / long), row, seed) - .5) * spread - (noise(x * .05, y * .07, 8) > .64 ? .1 : 0));
};
const paved = (paving: Paving, over: (x: number, y: number, where: number) => Colour | null): FloorPattern => (x, y, foot) => {
  if (foot < 3) return tone(paving.stone, .2);
  return over(x, y, noise(x * .045, y * .06, 51) + noise(x * .3, y * .3, 52) * .1) ?? slabs(paving, x, y);
};
/** What shines on wet stone. Not the colour of the strip between two floors. */
const GLEAM: Colour = 0x66738a;
/** Water that stands on the floor, a finger deep. */
const puddle = (stone: Ramp, x: number, y: number, where: number): Colour | null =>
  where <= .8 ? null : where >= .812 && noise(x * .05, y * .4, 6) > .8 ? stone === damp ? GLEAM : tone(stone, .6) : tone(stone, where < .812 ? .16 : .3);
/** Moss that grows out of the joints. */
const grown = (x: number, y: number, wide: number): Colour | null =>
  noise(x * .05, y * .07, 61) > .7 && (mod(y, wide) < 2.2 || noise(x * .5, y * .5, 9) > .66) ? tone(moss, .2 + noise(x * .6, y * .6, 2) * .34) : null;
export const DRAIN_QUARTER_FLOORS = {
  drain_quay_flags: paved({ stone: damp, long: 18, wide: 11, shade: .46, spread: .14, seed: 7 }, (x, y, where) => puddle(damp, x, y, where)),
  drain_green_flags: paved({ stone: damp, long: 18, wide: 11, shade: .48, spread: .12, seed: 6 }, (x, y, where) => puddle(damp, x, y, where) ?? grown(x, y, 11)),
  drain_old_flags: paved({ stone: old, long: 27, wide: 17, shade: .46, spread: .16, seed: 9 }, (x, y, where) => puddle(damp, x, y, where) ?? grown(x, y, 17)),
  drain_dry_flags: paved({ stone: dryPaving, long: 16, wide: 9, shade: .5, spread: .08, seed: 4 }, (x, y, where) => where > .72 ? tone(dryPaving, .64 + (noise(x * .4, y * .4, 5) - .5) * .16) : null),
  drain_low_mud: paved({ stone: mud, long: 20, wide: 13, shade: .5, spread: .16, seed: 5 }, (x, y, where) => where <= .56 ? null : tone(mud, where < .58 ? .16 : .36 + (noise(x * .2, y * .3, 5) - .5) * .2 - (where > .8 ? .08 : 0))),
  drain_warm_flags: paved({ stone: warmPaving, long: 16, wide: 9, shade: .5, spread: .08, seed: 3 }, () => null),
  drain_cistern_flags: paved({ stone: old, long: 24, wide: 16, shade: .56, spread: .1, seed: 2 }, (x, y, where) => puddle(clear, x, y, where)),
} as const satisfies Partial<Record<RoomFloor, FloorPattern>>;
/** The stone along the edge of water, and in its bed. */
export const DRAIN_QUARTER_TRIMS: Partial<Record<RoomFloor, Ramp>> = {
  drain_quay_flags: damp, drain_green_flags: damp, drain_old_flags: old, drain_dry_flags: dryPaving, drain_low_mud: mud, drain_warm_flags: damp, drain_cistern_flags: old,
};
