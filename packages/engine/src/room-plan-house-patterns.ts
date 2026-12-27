import type { RoomFloor, RoomLongInlay, RoomWall } from '@orchard/sim/room-plan';
import { hash, mod, noise, ramp, tone, type Colour, type FloorPattern, type InlayPattern, type Ramp, type WallPattern, type WallPoint } from './room-plan-tones.js';

/**
 * Walls and floors for the inside of an old house (wiki: Roadmap/Home). Ten walls, six floors and two rugs that run along
 * any room. Every wall repeats after one or two tiles (the arches after four), counted from the tile grid, so windows, doors and arches of whole
 * tiles always meet the same joint. The dark colours below are the set as drawn; the pale ones are the style `country` in
 * `art-styles.ts`, a second table of colours over the same drawings.
 */
export const HOUSE_RAMPS = {
  wood: ramp('0e080c 1c1014 2e1a1a 452a24 624034 86614c b08f74'), stone: ramp('13121c 252430 393843 524f59 706b70 928b89 b9b0a4'),
  trim: ramp('1b1d28 2f323e 474c57 636a71 82877f a2a394 c6c1ae'), cloth: ramp('14080f 280f1a 421a27 5c2835 794049 9a6466 bf9a92'),
  moss: ramp('0a1416 122424 1e3834 2e5046 446a58 6a8c70 a0b494'), brass: ramp('1c120c 3a2617 5e4022 86602f ab8445 cfae6e ecd9a4'),
  plaster: ramp('241c22 40343a 645450 8a786a ab9a84 c8b99e e4d9c0'), paint: ramp('0e1618 1a2828 2a3e3a 3e564e 587264 7c947e a8b89c'),
  // The red of the cloth but for a hair's breadth, so that a style can turn the cloth and leave the bricks red.
  brick: ramp('150810 290f1b 431a28 5d2836 7a404a 9b6467 c09a93'),
} as const;
const { wood, stone, trim, cloth, moss, brass, plaster, paint, brick } = HOUSE_RAMPS;

/** Height of the panels in a common room, and in a room that is meant to be seen. */
const RAIL = 24, HIGH_RAIL = 42;
/** A stretch of wall: `u` along it, `v` over the floor. */
type Stretch = (u: number, v: number) => Colour;
const grain = (u: number, v: number, seed: number): number => (noise(u * .4, v * .07, seed) - .5) * .12;
const soft = (x: number, y: number, seed: number, size: number): number =>
  noise(x / size + 40, y / size + 40, seed) * .7 + noise(x / size * 2.3 + 9, y / size * 2.3 + 9, seed + 1) * .3;

/** Rough courses. Some stones are cut in two, some are as long as two, so no row looks like the next. */
const courses = (seed: number, base: number, h = 8, w = 16): Stretch => (u, v) => {
  const U0 = u + 300, row = Math.floor(v / h), down = mod(v, h), U = U0 + hash(row, seed, 3) * w * 2, column = Math.floor(U / w), offset = mod(U, w);
  const split = hash(column, row, seed + 7), next = hash(column + 1, row, seed + 7), last = hash(column - 1, row, seed + 7);
  let id = column, across = offset, length = w;
  if (split < .28) { const middle = w * (.4 + split); if (offset < middle) length = middle; else { across = offset - middle; length = w - middle; id += .5; } }
  else if (split > .72 && next <= .72 && next >= .28) length = w * 2;
  else if (last > .72 && split <= .72) { across = offset + w; length = w * 2; id = column - 1; }
  const own = hash(id * 2, row, seed), damp = noise(u * .3, v * .04, seed) > .64 ? -.08 : 0;
  if (down < .5 || (across < .5 && length > 2)) return tone(stone, base - .15 - (soft(U0, v, seed + 20, 11) > .6 ? .05 : 0) + damp);
  let t = base + (own - .5) * .2 * (own > .86 || own < .12 ? 1.25 : .7);
  if (down > h - 1) t += .1; else if (across < 1) t += .05; else if (down < 1.1) t -= .07;
  if (noise(U0 * .55, v * .7, seed) > .76) t -= .1;
  return tone(stone, t + damp);
};
/** Square panels, one for each tile, between a skirting and a rail at `top`. */
const panels = (top: number): Stretch => {
  const rows = Math.max(1, Math.round((top - 6) / 18)), size = (top - 5.8) / rows;
  return (u, v) => {
    if (v < 3) return tone(wood, v < .6 ? .1 : v > 2.4 ? .7 : .46);
    if (v > top - 2.8) return tone(wood, v > top - .8 ? .86 : v > top - 1.7 ? .66 : .28);
    const a = mod(u, 16), b = mod(v - 3, size);
    if (a < 1.8 || a > 14.2 || b < 1.6 || b > size - 1.4) return tone(wood, a < .5 || (b < .5 && v > 4) ? .2 : .55 + grain(u, v, 2));
    if (a < 2.6 || b > size - 2.2) return tone(wood, .13);
    if (a > 13.4 || b < 2.4) return tone(wood, .68);
    return tone(wood, .4 + grain(u, v, 4));
  };
};
/** Wall cloth with a rose in every lozenge, threadbare here and there. */
const damask = (colours: Ramp): Stretch => (u, v) => {
  const x = mod(u, 16) - 8, y = mod(v, 20) - 10, r = Math.hypot(x, Math.abs(y) * .9);
  if (r < 1) return tone(colours, .66);
  if (r < 2.8 && mod(Math.atan2(y, x) * 2.5, 3.14) < 2.1) return tone(colours, .56);
  if (Math.abs(Math.abs(x) / 8 + Math.abs(y) / 10 - 1) < .1) return tone(colours, .54);
  return tone(colours, .4 + (noise(u * .1, v * .12, 6) > .7 ? .07 : 0));
};
const over = (low: Stretch, high: Stretch, line: Ramp): Stretch => (u, v) =>
  v < RAIL ? low(u, v) : v < RAIL + 1.4 ? tone(line, v < RAIL + .6 ? .3 : .6) : high(u, v - RAIL);
type Look = (at: WallPoint) => Colour;
const plain = (stretch: Stretch): Look => ({ u, v }) => stretch(u, v);
/** The beam under the ceiling. */
const beamed = (stretch: Stretch): Look => ({ u, v, height }) => v > height - 5
  ? tone(wood, v > height - 1.4 ? .3 : v > height - 2.4 ? .74 : v > height - 4.4 ? .5 : .16) : stretch(u, v);

const lowPanels = panels(RAIL), highPanels = panels(HIGH_RAIL);
const oakRows = new Map<number, Stretch>();
const fullPanels = (top: number): Stretch => { let rows = oakRows.get(top); if (rows === undefined) oakRows.set(top, rows = panels(top)); return rows; };
/** Rooms of those who work here: painted boards, plaster, a post every two tiles. */
const plastered: Look = ({ u, v, height }) => {
  const a = mod(u + 1.5, 32);
  if (a < 3) return tone(wood, a < .5 ? .16 : a > 2.4 ? .3 : .5 + grain(v, u, 3));
  if (v > height - 6) return tone(wood, v > height - 1.4 ? .3 : v > height - 2.4 ? .72 : v > height - 5.4 ? .48 : .14);
  if (v < 2.6) return tone(wood, v < .6 ? .1 : .5);
  if (v < RAIL) { const b = mod(u, 4); return tone(paint, b < .5 ? .16 : b < 1.1 ? .62 : .46 + (hash(Math.floor(u / 4), 3) - .5) * .12); }
  if (v < RAIL + 2.4) return tone(wood, v < RAIL + .6 ? .2 : v > RAIL + 1.7 ? .74 : .54);
  return tone(plaster, .66 - (a < 4 ? .14 : 0) + (noise(u * .09, v * .11, 8) - .5) * .16 - (noise(u * .3, v * .3, 5) > .82 ? .1 : 0));
};
const cellarStones = courses(6, .5, 9, 16);
const bareStone: Stretch = (u, v) => v < 4 ? tone(trim, v < .6 ? .1 : v > 3.3 ? .66 : .4) : cellarStones(u, v);
/** The underside of the roof: boards between rafters. */
const roofBoards: Stretch = (u, v) => {
  const a = mod(u + 2, 32), b = mod(v, 7);
  if (a < 4) return tone(wood, a < .5 ? .14 : a > 3.4 ? .28 : .58 + grain(v, u, 7));
  return tone(wood, b < .6 ? .12 : .3 + (hash(Math.floor(v / 7), Math.floor(u / 32), 3) - .5) * .1 + grain(u, v * 2, 5) - (a < 5.4 ? .1 : 0));
};
const highStones = courses(7, .54), hallStones = courses(9, .52, 9, 32);
const highOak: Stretch = (u, v) => v < HIGH_RAIL ? highPanels(u, v) : highStones(u, v);
/** A hall two storeys high: a carved band where the upper floor begins. */
const greatHall: Stretch = (u, v) => {
  if (v < HIGH_RAIL) return highPanels(u, v);
  if (v >= 48) return hallStones(u, v);
  const a = mod(u, 16) - 8, r = Math.hypot(a, v - 45);
  return tone(trim, v < 42.8 ? .2 : v > 47.2 ? .74 : r < .7 ? .3 : r < 1.9 ? .7 : Math.abs(a) > 7.4 ? .22 : .44);
};

/** Panels to the shoulder, and over them a row of flat arches that were walled up long ago. Each is four tiles wide and needs a wall of four tiles. */
const archStones = courses(5, .37), overArches = courses(11, .52, 6, 9);
const blindArches: Stretch = (u, v) => {
  const a = Math.abs(mod(u, 64) - 32) + 14, b = v - RAIL, r = Math.hypot(a, b);
  if (r < 40) return archStones(u, b);
  if (r < 44) return tone(trim, r < 40.7 ? .2 : mod(Math.atan2(b, a) * 42, 9) < .6 ? .26 : .5);
  return overArches(u, b);
};

export const HOUSE_WALLS = {
  old_oak: at => beamed(fullPanels(at.height - 4))(at),
  old_red_cloth: beamed(over(lowPanels, damask(cloth), brass)), old_green_cloth: beamed(over(lowPanels, damask(moss), brass)),
  old_low_oak: plain(over(lowPanels, courses(4, .54), wood)), old_plaster: plastered, old_bare_stone: plain(bareStone),
  old_roof_boards: plain(roofBoards), old_high_oak: plain(highOak), old_great_hall: plain(greatHall),
  old_blind_arches: plain(over(lowPanels, (u, v) => blindArches(u, v + RAIL), wood)),
} as const satisfies Partial<Record<RoomWall, WallPattern>>;

/** The shadow of the far wall. */
const under = (foot: number): number => foot < 4 ? .16 : 0;
const boards: FloorPattern = (x, y, foot) => {
  const row = Math.floor(y / 8), X = x + hash(row, 8) * 60, board = Math.floor(X / 48);
  return tone(wood, (mod(y, 8) < .6 || mod(X, 48) < .6 ? .14 : .56 + (hash(board, row, 2) - .5) * .12 + (noise(x * .05, y * .5, 5) - .5) * .14) - under(foot));
};
/** Laid wood: squares of one tile, the grain turns from square to square. */
const laidWood: FloorPattern = (x, y, foot) => {
  const i = Math.floor(x / 16), j = Math.floor(y / 16), turned = mod(i + j, 2) === 1, a = mod(x, 16), b = mod(y, 16), q = turned ? a : b, along = turned ? b : a, strip = Math.floor(q / 4);
  if (a < .5 || b < .5) return tone(wood, .16);
  if (mod(q, 4) < .5) return tone(wood, .26 - under(foot));
  return tone(wood, (turned ? .54 : .62) + (hash(strip + i * 7, j, 3) - .5) * .12 + (noise(along * .16, q * 1.2 + strip, 6) - .5) * .1 - under(foot));
};
const flagstones: FloorPattern = (x, y, foot) => {
  const row = Math.floor(y / 16), X = x + mod(row, 2) * 16, slab = Math.floor(X / 32);
  return tone(stone, (mod(y, 16) < .7 || mod(X, 32) < .7 ? .16 : .42 + (hash(slab, row, 2) - .5) * .1 - (noise(x * .1, y * .1, 5) > .68 ? .05 : 0)) - under(foot));
};
/** Two stones laid across. Calm, for the first room one steps into. */
const twoStones: FloorPattern = (x, y, foot) => {
  const i = Math.floor(x / 16), j = Math.floor(y / 16), light = mod(i + j, 2) === 1, a = mod(x, 16), b = mod(y, 16);
  if (a < .5 || b < .5) return tone(stone, .14);
  const worn = noise(x * .12 + i, y * .3 + j * 3, 5) > .7 ? (light ? -.045 : .03) : 0;
  return tone(light ? trim : stone, (light ? .5 : .32) + (hash(i, j, 4) - .5) * .06 + worn - under(foot));
};
const bricks: FloorPattern = (x, y, foot) => {
  const row = Math.floor(y / 8), X = x + mod(row, 2) * 8;
  return tone(brick, (mod(y, 8) < .7 || mod(X, 16) < .7 ? .1 : .46 + (hash(Math.floor(X / 16), row, 6) - .5) * .16 + (noise(x * .2, y * .2, 4) > .7 ? .06 : 0)) - under(foot));
};
/** Wide planks with a nail at each end. */
const planks: FloorPattern = (x, y, foot) => {
  const row = Math.floor(y / 11), X = x + hash(row, 5) * 64, a = mod(X, 64), b = mod(y, 11);
  if (b < .9 || a < .8) return tone(wood, .1);
  if (b > 4.6 && b < 5.8 && ((a < 3.4 && a > 2.2) || a > 61)) return tone(wood, .2);
  return tone(wood, .44 + (hash(Math.floor(X / 64), row, 2) - .5) * .1 + (noise(x * .05, y * .6, 5) - .5) * .2 - under(foot));
};
export const HOUSE_FLOORS = {
  old_boards: boards, old_laid_wood: laidWood, old_flagstones: flagstones, old_two_stones: twoStones, old_brick: bricks, old_planks: planks,
} as const satisfies Partial<Record<RoomFloor, FloorPattern>>;

/** Carpet for corridors and stairs; the lozenges run along its longer side. */
const runner = (left: number, top: number, right: number, bottom: number): InlayPattern => (x, y) => {
  const e = Math.min(x - left, right - x, y - top, bottom - y);
  if (e < 0) return null;
  const n = (noise(x * .7, y * .7, 3) - .5) * .12, wide = right - left > bottom - top;
  if (e < .5) return tone(cloth, .1);
  if (e < 2.6) return tone(brass, .44 + n);
  if (e < 3.2) return tone(cloth, .16);
  const length = wide ? x - left : y - top, across = wide ? y - (top + bottom) / 2 : x - (left + right) / 2;
  const q = Math.abs(mod(length, 16) - 8) + Math.abs(across) * .9;
  return q < 2 ? tone(brass, .52 + n) : q > 6 && q < 7 ? tone(brass, .36 + n) : tone(cloth, .5 + n);
};
type Middle = (x: number, y: number, n: number) => Colour;
/** Rug with a border and fringes at both sides; `middle` answers for the part inside, `n` is the unevenness of the weave. */
const rug = (middle: (width: number, height: number) => Middle) => (left: number, top: number, right: number, bottom: number): InlayPattern => {
  const width = right - left, height = bottom - top, inner = middle(width, height);
  return (x, y) => {
    const u = x - left, v = y - top, side = Math.min(u - 1.5, width - 1.5 - u), e = Math.min(side, v, height - v), n = (noise(u * .7, v * .7, 3) - .5) * .14;
    if (u < 0 || u > width || v < 0 || v > height) return null;
    if (side < 0) return mod(Math.floor(y), 2) === 1 ? tone(cloth, .3) : null;
    return e < .5 ? tone(cloth, .1) : e < 3 ? tone(brass, .56 + n) : e < 3.5 ? tone(cloth, .2) : inner(u, v, n);
  };
};
/** One large lozenge in the middle: for two chairs and a small table. */
const lozenge = rug((width, height) => (u, v, n) => {
  const q = Math.abs(u - width / 2) / width + Math.abs(v - height / 2) / height;
  return q < .1 ? tone(wood, .7 + n) : q < .2 ? tone(brass, .5 + n) : q < .24 ? tone(wood, .6 + n) : tone(cloth, .5 + n);
});
/** Small lozenges all over, for rugs that much stands on. */
const strewn = rug(() => (u, v, n) => {
  const q = Math.abs(mod(u, 12) - 6) + Math.abs(mod(v, 10) - 5) * 1.1;
  return q < 1.6 ? tone(wood, .7 + n) : q < 2.6 ? tone(brass, .5 + n) : tone(cloth, .5 + n);
});
export const HOUSE_INLAYS = { old_runner: runner, old_rug: lozenge, old_carpet: strewn } as const satisfies Partial<Record<RoomLongInlay, (left: number, top: number, right: number, bottom: number) => InlayPattern>>;

/** The coping stones round a room and the posts of a doorway are cut from the stone of the house. */
export const houseTrim = (look: RoomWall | RoomFloor): Ramp | undefined => look.startsWith('old_') ? trim : undefined;
/** The strip under a door and between two floors is old brass there, duller than the tower's. */
export const houseBrass = (look: RoomFloor): Ramp | undefined => look.startsWith('old_') ? brass : undefined;
/** Whether a wall counts its pattern from the tile grid instead of the middle of the room. */
export const onTileGrid = (look: RoomWall): boolean => look.startsWith('old_') || look.startsWith('drain_') && look !== 'drain_brick';
export type HouseWall = keyof typeof HOUSE_WALLS;
