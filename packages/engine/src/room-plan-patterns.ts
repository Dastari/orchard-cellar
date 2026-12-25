import type { RoomFloor, RoomInlay, RoomLongInlay, RoomRoundInlay, RoomShape, RoomWall, RoomWear } from '@orchard/sim/room-plan';
import { HOME_FLOORS, HOME_INLAYS, HOME_ROUND_INLAYS, HOME_WALLS } from './home-room-patterns.js';
import { COURT_FLOORS, COURT_INLAYS, COURT_WALLS } from './court-room-patterns.js';
import { LODGE_FLOORS, LODGE_INLAYS, LODGE_WALLS } from './lodge-room-patterns.js';
import { DRAIN_FLOORS, DRAIN_WALLS } from './drain-room-patterns.js';
import { VILLAGE_FLOORS, VILLAGE_INLAYS, VILLAGE_WALLS } from './room-plan-village-patterns.js';
import { HOUSE_FLOORS, HOUSE_INLAYS, HOUSE_WALLS } from './room-plan-house-patterns.js';
import { ASHGUARD_FLOORS, ASHGUARD_INLAYS, ASHGUARD_WALLS } from './room-plan-ashguard-patterns.js';
import { UNION_FLOORS, UNION_INLAYS, UNION_WALLS } from './room-plan-union-patterns.js';
import { clamp, hash, mod, noise, ramp, tone, type FloorPattern, type InlayPattern, type Ramp, type WallPattern } from './room-plan-tones.js';

/**
 * The walls and floors of planned rooms (wiki: Roadmap/Mage Tower). A pattern answers with a colour for any point, so it
 * fits every room shape and has no missing piece. Ported from the drawing program of the approved pictures
 * (`art/hd/families/magetower`): the same numbers give the same pixels. Colours are `0xRRGGBB`; measures are native pixels.
 */
export { clamp, hash, mod, noise, tone, type Colour, type FloorPattern, type InlayPattern, type WallPattern, type WallPoint } from './room-plan-tones.js';
export const ROOM_RAMPS = {
  stone: ramp('221a32 3d3350 63566f 8c7f8e b7aaab dcd2c6 f4eddd'), slate: ramp('10142e 1b2650 294072 3d6196 5f8dba 9cc4dc'),
  teal: ramp('08202c 0d3445 155262 1f7780 45aaa0 9fe0cc'), brass: ramp('3a1c18 6b3d1c a26a24 d49c36 f2cb5e fff0ac'),
  verdigris: ramp('0c2c36 14494e 21706a 3f9c86 7cc8a4 c4ecc8'), violet: ramp('240a3c 4a126c 8a26a8 cc4cd4 f69af0 ffe6ff'),
  walnut: ramp('1c0d18 38191f 5a2a26 7e4030 a65c40 d08a5c'), glass: ramp('0d2f44 17505f 24787c 4aa89a 8ed6bc dcfaea'),
  crimson: ramp('3a0b2e 6d1236 a81c38 db3540 ff6a58 ffb39a fff0e4'), pearl: ramp('4b4468 7c7698 b0abc0 dbd8de f6f3ee ffffff'),
  bone: ramp('3b2230 6a4440 977059 c3a17c e6cda4 fff3d6'), foliage: ramp('0c2f3d 0f4a49 16694c 279048 4db546 86d64c c8f070'),
} as const;
const { stone, slate, teal, brass, verdigris, violet, walnut, glass, crimson, pearl, bone, foliage } = ROOM_RAMPS;
/** Colours that shine by themselves. */
const GLOW = { rune: ramp('1cb0c9 5ee6e5 b4fff5 f4fffd'), hex: ramp('8a26a9 cc4cd5 f69af1 ffe6fe') } as const;

const TAU = Math.PI * 2;
function courses(w: number, h: number, base: number, x: number, y: number, seed: number, gap: number, rough: number): number {
  const r = Math.floor(y / h), X = x + (mod(r, 2) ? w / 2 : 0) + hash(r, seed, 5) * w * .3, c = Math.floor(X / w);
  const wide = hash(c, r, seed + 9), u = mod(X, w), v = mod(y, h);
  if (v < .5) return base + gap;
  if (u < .5 && wide > .12) return base + gap * .85;
  return base + (wide - .5) * rough + (v < 1 ? .15 : v > h - .5 ? -.12 : 0) + (u < 1 ? .06 : u > w - .5 ? -.08 : 0)
    - (noise(x * .7, y * .8, seed + 3) > .74 ? .09 : 0);
}
interface Panelling { readonly face?: Ramp; readonly low: number; readonly base?: number; readonly seed?: number; readonly panel?: number; readonly cloth?: Ramp }
/** Wood panelling below, a brass line, then dressed stone or cloth. `low` 0 leaves plain stone. */
const panelled = ({ face = stone, low, base = .56, seed = 1, panel = 11, cloth }: Panelling): WallPattern => ({ u, v, n, height }) => {
  const s = n * .13;
  if (v > height - 2) return tone(face, .16);
  if (v > height - 4) return tone(face, .3 + s);
  if (v < low) {
    const q = mod(u + 200 * panel + panel / 2, panel), b = v - 2.4;
    if (v < 1) return tone(walnut, .1);
    if (v < 2.4) return tone(walnut, (v > 1.9 ? .74 : .5) + s);
    if (v > low - 1.6) return tone(brass, (v > low - .7 ? .8 : .45) + s);
    if (v > low - 2.2) return tone(walnut, .14);
    if (!(q > 1.4 && q < panel - 1.4 && b > 1.2 && v < low - 3.6)) return tone(walnut, (q < .5 ? .16 : .56) + s);
    if (q < 1.9 || v > low - 4.2) return tone(walnut, .2 + s * .5);
    if (q > panel - 1.9 || b < 1.7) return tone(walnut, .72 + s);
    return tone(walnut, .42 + s - (noise(u * 1.6, v * .3, seed) > .7 ? .13 : 0));
  }
  if (cloth !== undefined && v < height - 9) {
    const k = Math.abs(mod(u + 900, 12) - 6) + Math.abs(mod(v, 12) - 6);
    return tone(cloth, (k < 1.3 ? .66 : Math.abs(k - 5) < .4 ? .52 : .3) + s);
  }
  return tone(face, clamp(courses(11, 6, base + s, u + 600, height - v, seed, -.22, .1), .04, .97));
};
const plinth = panelled({ low: 0 });
/** Glass on a low plinth with brass ribs, and the night garden behind it. */
const glassHouse: WallPattern = at => {
  const { u, v, n, height } = at, s = n * .14;
  if (v < 11) return v > 9.8 ? tone(stone, .92) : v > 9 ? tone(stone, .4) : plinth({ ...at, height: 60 });
  if (v > height - 2) return tone(brass, .3);
  const a = mod(u + 800, 16), b = mod(v - 11, 13);
  if (a < 2) return tone(brass, (a < .5 ? .15 : a < 1.1 ? .8 : .5) + s);
  if (b < 1.1) return tone(brass, (b < .5 ? .3 : .66) + s);
  if (mod(u * .8 + v, 21) < 2.2) return tone(glass, .8 + s);
  if (noise(u * .12, v * .16, 7) + (30 - v) * .012 > .62) return tone(foliage, (noise(u * .5, v * .5, 3) > .5 ? .42 : .28) + s);
  if (hash(Math.floor(u * 2), Math.floor(v * 2), 5) > .985) return tone(pearl, .9);
  return tone(glass, .22 + (v > 34 ? -.06 : 0) + s);
};
const domeFoot = panelled({ low: 17, panel: 12 });
/** Stone at the foot; above it the ribs of the copper dome, open to the night sky straight ahead. */
const dome: WallPattern = at => {
  const { u, v, n } = at;
  if (v < 26) return domeFoot({ ...at, height: 200 });
  if (v < 28) return tone(brass, v < 26.6 ? .3 : .8);
  const slit = Math.abs(u) < 27, rib = mod(u + 27 + 540, 27);
  if (slit) {
    if (Math.abs(u) > 25) return tone(brass, .7);
    if (Math.hypot(u + 12, v - 47) < 5) return Math.hypot(u + 9.6, v - 48.4) < 4.4 ? tone(slate, .3) : tone(pearl, .95);
    const star = hash(Math.floor(u * 2), Math.floor(v * 2), 3);
    return star > .972 ? tone(pearl, star > .99 ? .95 : .7) : tone(slate, noise(u * .08, v * .1, 5) > .58 ? .46 : .3);
  }
  if (rib < 2.4) return tone(verdigris, rib < .5 ? .1 : rib < 1.4 ? .8 : .5);
  if (Math.abs(v - 43) < .9) return tone(verdigris, .6);
  return tone(verdigris, .26 + n * .1 + (noise(u * .3, v * .4, 2) > .66 ? .1 : 0) + (rib < 4 ? -.1 : 0));
};
const dryVault = panelled({ low: 0, base: .38, seed: 9 }), dampVault = panelled({ low: 0, face: verdigris, base: .38, seed: 9 });
const vault: WallPattern = at => at.v < 3 ? tone(stone, at.v > 2.4 ? .5 : .24) : (noise(at.u * .14, at.v * .1, 9) > .62 ? dampVault : dryVault)(at);

export const ROOM_WALL_PATTERNS: Readonly<Record<RoomWall, WallPattern>> = {
  panelled: panelled({ low: 17, seed: 2 }), hall: panelled({ low: 19, seed: 4, panel: 13 }), study: panelled({ low: 17, panel: 12 }),
  passage: panelled({ low: 17, base: .42 }), stone: plinth, crimson_cloth: panelled({ low: 15, panel: 10, cloth: crimson }),
  violet_cloth: panelled({ low: 17, panel: 10, cloth: violet }), teal_cloth: panelled({ low: 17, panel: 10, cloth: teal }),
  glass: glassHouse, dome, vault, dark_stone: panelled({ low: 0, base: .4 }), ...HOUSE_WALLS, ...UNION_WALLS, ...ASHGUARD_WALLS, ...HOME_WALLS, ...COURT_WALLS, ...LODGE_WALLS, ...DRAIN_WALLS, ...VILLAGE_WALLS,
};
/** How high the wood of a wall goes; the years leave it alone. */
const WOOD: Partial<Record<RoomWall, number>> = { panelled: 17, hall: 19, study: 17, passage: 17, crimson_cloth: 15, violet_cloth: 17, teal_cloth: 17, glass: 11, dome: 17 };
/** An old wall: cracked, damp, a few stones missing. */
export function ruinedWall(look: RoomWall, seed: number): WallPattern {
  const wall = ROOM_WALL_PATTERNS[look], low = WOOD[look] ?? 0;
  return at => {
    const { u, v, n, height } = at, down = height - v;
    if (v <= low + 1 || down <= 4) return wall(at);
    if (Math.abs(noise(u * .055, v * .05, seed + 20) - .5) < .011 && noise(u * .02, v * .02, seed) > .46) return tone(stone, .06);
    if (hash(Math.floor((u + 600) / 11), Math.floor(down / 6), seed + 7) > .965) return tone(stone, mod(down, 6) < 1 ? .05 : .16);
    if (noise(u * .09, v * .07, seed + 3) > .7 && v < 30) return tone(verdigris, .3 + n * .1 + (noise(u * .7, v * .7, 2) > .6 ? .12 : 0));
    return wall(at);
  };
}

const underWall = (foot: number): number => foot < 1.6 ? .22 : foot < 3.6 ? .12 : 0;
interface Slabs { readonly colours?: Ramp; readonly base: number; readonly size: number; readonly shift: number; readonly seed?: number; readonly dark?: number; readonly gap?: number }
/** Dressed slabs, every other row shifted; `dark` strews in darker ones above that chance. */
const slabs = ({ colours = stone, base, size, shift, seed = 3, dark = 2, gap = .2 }: Slabs): FloorPattern => (x, y, foot) => {
  const j = Math.floor(y / size), X = x + (mod(j, 2) ? shift : 0), i = Math.floor(X / size), a = mod(X, size), b = mod(y, size), k = hash(i, j, seed);
  let t = base + (k - .5) * .1;
  if (a < .5 || b < .5) t = base - gap; else if (a < 1 || b < 1) t += .1; else if (noise(x * .5, y * .6, seed + 2) > .8) t -= .07;
  t -= underWall(foot);
  return tone(colours, k > dark ? t - .17 : t);
};
const ringBoards = (cx: number, cy: number, base: number, seed: number): FloorPattern => (x, y, foot) => {
  const R = Math.hypot(x - cx, y - cy), k = Math.floor(R / 5), q = mod(R, 5), pieces = Math.max(3, Math.round(TAU * (k + .5) * 5 / 26));
  const a = mod(Math.atan2(y - cy, x - cx) / TAU * pieces + hash(k, seed) * 3, pieces), i = Math.floor(a), e = mod(a, 1) * TAU * R / pieces;
  let t = base + (hash(i, k, seed) - .5) * .14;
  if (q < .5 || e < .5) t = base - .24; else if (q < 1) t += .1; else if (noise(a * 7, q * 1.6 + k * 9, seed) > .72) t -= .1;
  return tone(walnut, t - underWall(foot));
};
const straightBoards = (base: number, seed: number): FloorPattern => (x, y, foot) => {
  const j = Math.floor(y / 5), q = mod(y, 5), X = x + hash(j, seed) * 40, i = Math.floor(X / 40), e = mod(X, 40);
  let t = base + (hash(i, j, seed) - .5) * .14;
  if (q < .5 || e < .5) t = base - .24; else if (q < 1) t += .1; else if (noise(X * .16, q * 1.6 + j * 9, seed) > .72) t -= .1;
  return tone(walnut, t - underWall(foot));
};
/** Boards run in rings where the room is round, and straight where it is square. */
const boards = (shapes: readonly RoomShape[]): FloorPattern => {
  const rounds = shapes.flatMap(shape => shape.length === 3 ? [{ shape, paint: ringBoards(shape[0], shape[1], .52, 5) }] : []);
  const squares = shapes.filter(shape => shape.length === 4), straight = straightBoards(.5, 6);
  return (x, y, foot) => {
    if (rounds.length === 0 || squares.some(([left, top, right, bottom]) => x >= left && x < right! && y >= top && y < bottom!)) return straight(x, y, foot);
    let nearest = rounds[0]!, best = Infinity;
    for (const round of rounds) { const d = Math.hypot(x - round.shape[0], y - round.shape[1]) - round.shape[2]; if (d < best) { best = d; nearest = round; } }
    return nearest.paint(x, y, foot);
  };
};
const same = (pattern: FloorPattern) => () => pattern;
export const ROOM_FLOOR_PATTERNS: Readonly<Record<RoomFloor, (shapes: readonly RoomShape[]) => FloorPattern>> = {
  boards,
  flagstones: same(slabs({ base: .46, size: 16, shift: 8, dark: .82 })),
  slate: same(slabs({ colours: slate, base: .52, size: 12, shift: 6, seed: 4, gap: .14 })),
  wide_slate: same(slabs({ colours: slate, base: .5, size: 14, shift: 7, seed: 2, gap: .14 })),
  teal_stone: same(slabs({ colours: verdigris, base: .34, size: 10, shift: 5, seed: 8, gap: .13 })),
  cellar_stone: same(slabs({ base: .34, size: 14, shift: 7, seed: 12, gap: .16 })),
  ...Object.fromEntries(Object.entries(HOUSE_FLOORS).map(([look, pattern]) => [look, same(pattern)])) as Record<keyof typeof HOUSE_FLOORS, () => FloorPattern>,
  ...Object.fromEntries(Object.entries(UNION_FLOORS).map(([look, pattern]) => [look, same(pattern)])) as Record<keyof typeof UNION_FLOORS, () => FloorPattern>,
  ...Object.fromEntries(Object.entries(ASHGUARD_FLOORS).map(([look, pattern]) => [look, same(pattern)])) as Record<keyof typeof ASHGUARD_FLOORS, () => FloorPattern>,
  ...Object.fromEntries(Object.entries(VILLAGE_FLOORS).map(([look, pattern]) => [look, same(pattern)])) as Record<keyof typeof VILLAGE_FLOORS, () => FloorPattern>,
  ...Object.fromEntries(Object.entries(HOME_FLOORS).map(([look, pattern]) => [look, same(pattern)])) as Record<keyof typeof HOME_FLOORS, () => FloorPattern>,
  ...Object.fromEntries(Object.entries(COURT_FLOORS).map(([look, pattern]) => [look, same(pattern)])) as Record<keyof typeof COURT_FLOORS, () => FloorPattern>,
  ...Object.fromEntries(Object.entries(LODGE_FLOORS).map(([look, pattern]) => [look, same(pattern)])) as Record<keyof typeof LODGE_FLOORS, () => FloorPattern>,
  ...Object.fromEntries(Object.entries(DRAIN_FLOORS).map(([look, pattern]) => [look, same(pattern)])) as Record<keyof typeof DRAIN_FLOORS, () => FloorPattern>,
};

const crack = ({ points, width, seed }: NonNullable<RoomWear['cracks']>[number]) => (x: number, y: number): number => {
  let near = 9;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, ay] = points[i]!, [bx, by] = points[i + 1]!, dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy));
    const wide = width / 10 * (1.2 - (i + t) / (points.length - 1));
    near = Math.min(near, Math.hypot(x - ax - dx * t + (noise(y * .7, i, seed) - .5) * 2.4, y - ay - dy * t + (noise(x * .7, i, seed + 4) - .5) * 2.4) - wide);
  }
  return near;
};
const rootNet = ({ at: [cx, cy], radius, arms, from, to, seed }: NonNullable<RoomWear['roots']>[number]) => (x: number, y: number): number => {
  const X = x - cx, Y = y - cy, d = Math.hypot(X, Y);
  if (d > radius) return 9;
  let near = 9;
  const angle = Math.atan2(Y, X), start = from / 360 * TAU, span = (to - from) / 360 * TAU;
  for (let i = 0; i < arms; i++) {
    const arm = start + span * (i + .5) / arms + Math.sin(d * .11 + i * 2 + seed) * .22 + (noise(d * .1, i, seed) - .5) * .5;
    near = Math.min(near, Math.abs(mod(angle - arm + Math.PI * 3, TAU) - Math.PI) * d - 1.5 * (1 - d / radius) - .1);
  }
  return near;
};
/** Lays roots, cracks and dust over a floor and all that is let into it. `depth` is how far a point is from the walls. */
export function wornFloor(floor: FloorPattern, look: RoomFloor, { seed, dust = 740, cracks = [], roots = [] }: RoomWear, depth: (x: number, y: number) => number): FloorPattern {
  const net = roots.map(rootNet), lines = cracks.map(crack), wood = look === 'boards', lying = wood ? tone(walnut, .72) : tone(stone, .52), least = dust / 1000;
  return (x, y, foot) => {
    for (const root of net) { const d = root(x, y); if (d < 0) return tone(walnut, d < -.7 ? .74 : .5); if (d < .5) return tone(stone, .1); }
    for (const line of lines) { const d = line(x, y); if (d < 0) return tone(stone, .08); if (d < .5) return tone(stone, .68); }
    const much = least >= 1 ? 0 : noise(x * .06, y * .1, seed + 40) + clamp((26 - depth(x, y)) / 90, 0, .2);
    if (much > least && hash(Math.floor(x / 2.5 + Math.floor(y) * .37), Math.floor(y), seed) > (much > least + .07 ? .45 : .78)) return lying;
    return floor(x, y, foot);
  };
}

type Circle = readonly [cx: number, cy: number, r: number];
/** Brass rings, eight moons and a compass star. */
const moonCircle = ([cx, cy, r]: Circle): InlayPattern => (x, y) => {
  const X = x - cx, Y = y - cy, d = Math.hypot(X, Y);
  if (d > r) return null;
  const g = Math.atan2(X, -Y) / TAU * 8, light = X + Y < 0 ? .72 : .56, ring = Math.abs(d - r * .56);
  if (d > r - .6) return tone(brass, .1);
  if (d > r - 2) return tone(brass, light);
  if (d > r - 2.6) return tone(slate, .1);
  if (ring < .8) return tone(brass, light);
  if (ring < 1.3) return tone(slate, .1);
  if (d / r > .56) {
    const k = mod(g, 1), i = Math.floor(mod(g, 8)), a = (i + .5) / 8 * TAU, mx = X - Math.sin(a) * r * .77, my = Y + Math.cos(a) * r * .77;
    const e = Math.hypot(mx, my), R = r * .135;
    if (e < R) {
      const lit = i === 0 || (i !== 4 && (i < 4 ? mx < R * (1 - i * .5) : mx > R * (1 - (8 - i) * .5)));
      return lit ? tone(bone, mx + my < 0 ? .86 : .7) : tone(slate, .3);
    }
    if (e < R + .7) return tone(brass, .5);
    if (Math.min(k, 1 - k) * TAU / 8 * d < .8) return tone(brass, .6);
    return tone(slate, noise(x * .7, y * .7, 4) > .66 ? .42 : .3);
  }
  const turn = Math.abs(mod(g + .5, 1) - .5) * TAU / 8, long = Math.floor(mod(g + .5, 8)) % 2 === 0, length = r * (long ? .52 : .34);
  if (d < length && Math.abs(Math.sin(turn)) * d < (1 - d / length) * r * (long ? .13 : .1)) return tone(brass, mod(g, 1) < .5 ? .84 : .5);
  const n = noise(x * .6, y * .6, 9);
  return tone(teal, n > .62 ? .5 : n < .3 ? .22 : .36);
};
/** A star of lines in a ring of runes. */
const ward = (light: Ramp, sides: number) => ([cx, cy, r]: Circle): InlayPattern => {
  const R = r * .78, lines = Array.from({ length: sides }, (_, i) => {
    const a = i / sides * TAU, b = (i + 3) / sides * TAU, ax = Math.sin(a) * R, ay = -Math.cos(a) * R;
    return { ax, ay, bx: Math.sin(b) * R - ax, by: -Math.cos(b) * R - ay };
  });
  const runes = Math.max(8, Math.round(TAU * r * .89 / 6));
  return (x, y) => {
    const X = x - cx, Y = y - cy, d = Math.hypot(X, Y);
    if (d > r) return null;
    if (Math.abs(d - r + .8) < .6) return light[1]!;
    if (Math.abs(d - R) < .4) return light[0]!;
    if (d > r * .8 && d < r - 2) {
      const k = Math.atan2(X, -Y) / TAU * runes, q = (mod(k, 1) - .5) * 6, v = d - r * .89, i = Math.floor(mod(k, runes));
      if (Math.abs(v) < r * .06 && Math.abs(q) < 1.6) {
        const a = Math.floor((q + 1.6) / .8), b = Math.floor((v + r * .06) / .8);
        if (hash(a + (a === 0 ? 9 : 0), b * 3 + i * 7, 1) > .5) return light[2]!;
      }
    } else if (d < R) {
      if (Math.abs(d - r * .22) < .4) return light[1]!;
      for (const { ax, ay, bx, by } of lines) {
        const t = clamp(((X - ax) * bx + (Y - ay) * by) / (bx * bx + by * by));
        if (Math.hypot(X - ax - bx * t, Y - ay - by * t) < .45) return light[1]!;
      }
    }
    return tone(slate, noise(x * .6, y * .6, 3) > .6 ? .3 : .2);
  };
};
/** Two rings of runes and a star of nine, drawn with chalk and walked over: only the rim is left. */
const chalkWard = ([cx, cy, r]: Circle): InlayPattern => {
  const star = 9, R = r * .78, runes = Math.max(8, Math.round(TAU * r * .89 / 6)), chalk = (n: number) => tone(pearl, .4 + n * .14);
  const lines = Array.from({ length: star }, (_, i) => { const a = i / star * TAU, b = (i + 2) / star * TAU, ax = Math.sin(a) * R, ay = -Math.cos(a) * R; return { ax, ay, bx: Math.sin(b) * R - ax, by: -Math.cos(b) * R - ay }; });
  return (x, y) => {
    const X = x - cx, Y = y - cy, d = Math.hypot(X, Y);
    if (d > r || d <= r * .763 || noise(x * .2, y * .2, 8) <= .36) return null;
    if (Math.abs(d - r + .8) < .6) return chalk(1);
    if (Math.abs(d - R) < .4) return chalk(0);
    if (d > r * .8 && d < r - 2) {
      const k = Math.atan2(X, -Y) / TAU * runes, q = (mod(k, 1) - .5) * 6, v = d - r * .89;
      if (Math.abs(v) >= r * .06 || Math.abs(q) >= 1.6) return null;
      const a = Math.floor((q + 1.6) / .8), b = Math.floor((v + r * .06) / .8);
      return hash(a + (a === 0 ? 9 : 0), b * 3 + Math.floor(mod(k, runes)) * 7, 5) > .5 ? chalk(2) : null;
    }
    for (const { ax, ay, bx, by } of lines) { const t = clamp(((X - ax) * bx + (Y - ay) * by) / (bx * bx + by * by)); if (d < R && Math.hypot(X - ax - bx * t, Y - ay - by * t) < .45) return chalk(1); }
    return null;
  };
};
/** Round rug with brass trim; `marks` diamonds run round its border. */
const roundRug = (colours: Ramp, marks: number) => ([cx, cy, r]: Circle): InlayPattern => (x, y) => {
  const X = x - cx, Y = y - cy, d = Math.hypot(X, Y);
  if (d > r) return null;
  if (d > r - .6) return tone(colours, .1);
  if (d > r - 2.4) return tone(brass, X + Y < 0 ? .74 : .54);
  if (d > r - 3) return tone(colours, .1);
  if (d > r - 9) return Math.abs(mod(Math.atan2(Y, X) / TAU * marks, 1) - .5) * 2 + Math.abs(d - r + 6) / 2.6 < .8 ? tone(brass, .7) : tone(colours, .24);
  if (Math.abs(d - r + 10) < .5) return tone(brass, .56);
  return tone(colours, noise(x * .8, y * .8, 2) > .7 ? .48 : .36);
};
/** The great rug of the library: a second rim of brass runs round it. */
const rimmedRug = (colours: Ramp, marks: number) => ([cx, cy, r]: Circle): InlayPattern => (x, y) => {
  const X = x - cx, Y = y - cy, d = Math.hypot(X, Y);
  if (d >= r) return null;
  if (d >= r - 1) return tone(brass, .56);
  if (d > r - 2) return tone(colours, .1);
  if (d > r - 4) return tone(brass, X + Y < 0 ? .74 : .54);
  if (d > r - 4.6) return tone(colours, .1);
  if (d > r - 11 && d < r - 6) return Math.abs(mod(Math.atan2(Y, X) / TAU * marks, 1) - .5) * 2 + Math.abs(d - r + 8.5) / 2.6 < .8 ? tone(brass, .7) : tone(colours, .24);
  if (Math.abs(d - r + 12) < .5) return tone(brass, .56);
  return tone(colours, noise(x * .8, y * .8, 2) > .7 ? .46 : .34);
};
/** One thin ring let into the floor. */
const brassRing = ([cx, cy, r]: Circle): InlayPattern => (x, y) => { const d = Math.hypot(x - cx, y - cy); return d <= r && d > r - 1.5 ? tone(brass, .57) : null; };
const smallStones = slabs({ base: .4, size: 9, shift: 4 });
/** Stone set in brass, for a cauldron. */
const hearth = ([cx, cy, r]: Circle): InlayPattern => (x, y) => {
  const d = Math.hypot(x - cx, y - cy);
  return d >= r ? null : d > r - .6 ? tone(brass, .2) : d > r - 2 ? tone(brass, .62) : d > r - 2.5 ? tone(brass, .2) : smallStones(x, y, 9);
};
/** Long rug; it runs along its longer side. */
const runner = (colours: Ramp) => (left: number, top: number, right: number, bottom: number): InlayPattern => {
  const down = bottom - top >= right - left;
  return (x, y) => {
    if (x < left || x > right || y < top || y > bottom) return null;
    const e = down ? Math.min(x - left, right - x) : Math.min(y - top, bottom - y), q = mod(down ? y : x, 8);
    if (e < .6) return tone(colours, .1);
    if (e < 1.6) return tone(brass, .62);
    if (e < 2.2) return tone(colours, .1);
    if (e > 3 && e < 5.4 && Math.abs(q - 4) + Math.abs(e - 4.2) < 1.3) return tone(brass, .74);
    return tone(colours, noise(x * .8, y * .8, 3) > .7 ? .46 : .36);
  };
};
/** One thin line let into the floor: round at its left end, open at the right. It follows a hall that ends in a half circle. */
const brassBow = (left: number, top: number, right: number, bottom: number): InlayPattern => {
  const r = (bottom - top) / 2, cx = left + r, cy = top + r;
  return (x, y) => { const d = x < cx ? Math.hypot(x - cx, y - cy) : Math.abs(y - cy); return x < right && d < r && d > r - 2 ? tone(brass, .56) : null; };
};
const ROUND_INLAYS: Readonly<Record<RoomRoundInlay, (circle: Circle) => InlayPattern>> = {
  moon_circle: moonCircle, rune_ward: ward(GLOW.rune, 8), hex_ward: ward(GLOW.hex, 7), seven_ward: ward(GLOW.rune, 7), chalk_ward: chalkWard, brass_ring: brassRing, hearth,
  teal_rug: rimmedRug(teal, 24), crimson_rug: roundRug(crimson, 20), violet_rug: roundRug(violet, 20), ...HOME_ROUND_INLAYS,
};
const LONG_INLAYS: Readonly<Record<RoomLongInlay, ReturnType<typeof runner>>> = { teal_runner: runner(teal), crimson_runner: runner(crimson), violet_runner: runner(violet), brass_bow: brassBow, ...HOUSE_INLAYS, ...UNION_INLAYS, ...ASHGUARD_INLAYS, ...HOME_INLAYS, ...COURT_INLAYS, ...LODGE_INLAYS, ...VILLAGE_INLAYS };
/** Holes and a frayed edge, where a pattern was worn away. */
function holes({ look, shape }: RoomInlay): (x: number, y: number) => boolean {
  if (shape.length === 4) {
    const [left, top, right, bottom] = shape, down = bottom - top >= right - left;
    return (x, y) => { const e = down ? Math.min(x - left, right - x) : Math.min(y - top, bottom - y), far = down ? x - left > e : y - top > e; return noise(x * .16, y * .13, 31) > .74 || (e < 5 && noise((down ? y : x) * .3, far ? 5 : 2, 7) > .62); };
  }
  const [cx, cy, r] = shape;
  if (look.endsWith('_ward')) return (x, y) => noise(x * .3, y * .3, 3) >= .82;
  return (x, y) => noise(x * .11, y * .12, 14) >= .7 || (Math.hypot(x - cx, y - cy) > r - 8 && noise(Math.atan2(y - cy, x - cx) * 5, 3, 6) > .62);
}
export function roomInlayPattern(inlay: RoomInlay): InlayPattern {
  const whole = wholeInlay(inlay);
  if (inlay.worn !== true) return whole;
  const gone = holes(inlay);
  return (x, y) => gone(x, y) ? null : whole(x, y);
}
function wholeInlay({ look, shape }: RoomInlay): InlayPattern {
  if (shape.length === 3 && look in ROUND_INLAYS) return ROUND_INLAYS[look as RoomRoundInlay](shape);
  if (shape.length === 4 && look in LONG_INLAYS) return LONG_INLAYS[look as RoomLongInlay](...shape);
  throw new Error(`room_inlay_shape:${look}`);
}
