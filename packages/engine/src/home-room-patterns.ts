import type { RoomFloor, RoomLongInlay, RoomRoundInlay, RoomWall } from '@orchard/sim/room-plan';
import { hash, mod, noise, ramp, tone, type FloorPattern, type InlayPattern, type Ramp, type WallPattern } from './room-plan-tones.js';

/** Walls, floors and rugs of small homes: a tent of canvas on trodden earth, a farmhouse with tiles, a hut of boat boards. Colours of the Art Bible. */
export const HOME_RAMPS = {
  canvas: ramp('34222c 634a48 957663 c4a582 e2cba4 f5e7c8 fffaea'),
  sagecloth: ramp('10262c 1f4442 34635a 528370 7da48a b0c8a6 dfe8c8'),
  oxblood: ramp('260a1a 4e1424 7c2430 a63d3c c9644f e79a78 f9cfac'),
  timber: ramp('1c0d18 38191f 58291f 7a3f2c a05e3e c98a5a ecbc88'),
  oldwood: ramp('1f1620 3d2c33 5e4745 82675a a78a72 cbb092 ead6b6'),
  harbour: ramp('0c1c2c 173346 285062 40707c 64959a 97bcb6 d0e4d6'),
  reed: ramp('2a1a1c 50361f 7a5628 a37b38 c8a154 e4c67c f8e6ae'),
  trail: ramp('43262a 6d3f30 96603f b67d50 cc9763 e0b684'),
  tiles: ramp('24161c 4a2a2a 6f4034 94583f b0704c c98a60 dfa87c'),
} as const;
const { canvas, sagecloth, oxblood, timber, oldwood, harbour, reed, trail, tiles } = HOME_RAMPS;

const blotch = (x: number, y: number, seed: number, size: number): number =>
  noise(x / size + 40, y / size + 40, seed) * 0.7 + noise((x / size) * 2.3 + 9, (y / size) * 2.3 + 9, seed + 1) * 0.3;

/** How far apart the seams of the canvas are; every second one is held by a pole. */
const WIDTH = 26;
/** Sewn lengths of canvas between poles, laced to the poles, pegged down behind a strip of darker cloth. */
const tentCanvas: WallPattern = ({ u, v, height }) => {
  const down = height - v, seam = mod(u + WIDTH * 20 + WIDTH / 2, WIDTH), strip = Math.floor((u + WIDTH * 20 + WIDTH / 2) / WIDTH);
  const pole = mod(u + WIDTH * 20, WIDTH * 2) - WIDTH;
  // The rafter lies along the top, and its shadow under it.
  if (down < 0.5) return tone(timber, 0.1);
  if (down < 2.6) return tone(timber, down < 1.2 ? 0.72 : 0.5);
  if (Math.abs(pole) < 2) {
    if (mod(v, 15) < 1.8 && v > 5) return tone(reed, mod(v, 15) < 0.9 ? 0.6 : 0.82);
    return tone(timber, Math.abs(pole) > 1.5 ? 0.12 : pole < -0.4 ? 0.7 : pole < 0.8 ? 0.56 : 0.36);
  }
  if (v < 0.5) return tone(canvas, 0.08);
  const shade = down < 5 ? -0.14 : pole > 2 && pole < 4 ? -0.12 : 0;
  // The hem on the ground, with its ties.
  if (v < 5) return tone(canvas, (v > 4.4 ? 0.2 : 0.44 - (noise(u * 0.3, v * 0.5, 5) > 0.6 ? 0.1 : 0)) + shade);
  if (v < 8 && mod(u + 400, 13) < 1.2) return tone(reed, v < 6 ? 0.4 : 0.7);
  if (seam < 0.5) return tone(canvas, 0.4 + shade);
  if (seam < 1.5) return tone(canvas, (mod(v, 2) < 0.6 ? 0.46 : 0.86) + shade);
  // One patch, sewn on with long stitches.
  if (strip === 22 && seam > 7 && seam < 17 && v > 13 && v < 23) {
    const edge = Math.min(seam - 7, 17 - seam, v - 13, 23 - v);
    return edge < 0.5 ? tone(canvas, 0.34) : edge < 1.3 && mod(seam + v, 2.4) < 1 ? tone(oxblood, 0.6) : tone(sagecloth, 0.72);
  }
  // Slack cloth: soft folds that hang from the poles.
  const hang = noise(seam * 0.24 + strip * 3 + v * 0.02, v * 0.022 + strip, 11), broad = blotch(u, v, 4, 30);
  return tone(canvas, 0.65 + (hang > 0.7 ? 0.08 : hang < 0.26 ? -0.1 : 0) + (broad < 0.3 ? -0.06 : 0) + (v < 7 ? -0.1 : 0) + shade);
};

/** Boards of old boats: bare and dark below, faded harbour paint above a rail. */
const hutBoards: WallPattern = ({ u, v, height }) => {
  const shade = height - v < 3 ? -0.16 : 0;
  if (v < 0.6) return tone(oldwood, 0.06);
  if (v >= 15 && v < 17.4) return tone(oldwood, (v > 16.6 ? 0.76 : v < 15.5 ? 0.2 : 0.56) + shade);
  const row = Math.floor(v / 6), up = mod(v, 6), along = u + 400 + hash(row, 3) * 60, board = Math.floor(along / 46), grain = noise(along * 0.11, up * 1.3 + row * 7, 6);
  if (up < 0.5 || mod(along, 46) < 0.5) return tone(v < 15 ? oldwood : harbour, 0.24 + shade);
  const nail = up > 2.4 && up < 3.2 && (mod(along, 46) < 2.2 && mod(along, 46) > 1.4);
  if (nail) return tone(oldwood, 0.12);
  const turn = (hash(board, row, 8) - 0.5) * 0.08 + (up > 5.4 ? 0.1 : 0) - (grain > 0.72 ? 0.1 : 0) + shade;
  // Where the paint came off one sees the wood.
  if (v < 15 || blotch(u, v * 2, 9, 9) > 0.72) return tone(oldwood, 0.45 + turn);
  return tone(harbour, 0.62 + turn);
};
export const HOME_WALLS = { tent_canvas: tentCanvas, hut_boards: hutBoards } as const satisfies Partial<Record<RoomWall, WallPattern>>;

const underWall = (foot: number): number => (foot < 4 ? 0.15 : 0);
/** Earth trodden smooth, a pebble here and there. */
const troddenEarth: FloorPattern = (x, y, foot) => {
  const cell = [Math.floor(x / 9), Math.floor(y / 9)] as const, stone = hash(cell[0], cell[1], 21);
  if (stone > 0.95) {
    const px = mod(x, 9) - 2 - hash(cell[0], cell[1], 22) * 5, py = mod(y, 9) - 2 - hash(cell[0], cell[1], 23) * 5, d = Math.hypot(px, py * 1.3);
    if (d < 1.2) return tone(oldwood, (py < -0.2 ? 0.7 : 0.5) - underWall(foot));
    if (d < 1.8 && py > 0) return tone(trail, 0.2);
  }
  const broad = blotch(x, y, 14, 30), fine = noise(x * 0.35, y * 0.6, 17);
  return tone(trail, 0.44 + (broad > 0.7 ? 0.09 : 0) - (broad < 0.24 ? 0.12 : 0) - (fine > 0.9 ? 0.12 : 0) - underWall(foot));
};
/** Square clay tiles, close in colour. */
const farmTiles: FloorPattern = (x, y, foot) => {
  const size = 12, u = mod(x, size), v = mod(y, size), k = hash(Math.floor(x / size), Math.floor(y / size), 31);
  if (u < 0.5 || v < 0.5) return tone(tiles, 0.34 - underWall(foot));
  return tone(tiles, 0.5 + (k - 0.5) * 0.12 + (v < 1 ? 0.06 : 0) - (noise(x * 0.4, y * 0.5, 33) > 0.88 ? 0.07 : 0) - underWall(foot));
};
/** Broad deck boards, scrubbed pale by salt. */
const hutPlanks: FloorPattern = (x, y, foot) => {
  const row = Math.floor(y / 8), q = mod(y, 8), along = x + hash(row, 41) * 70, board = Math.floor(along / 64);
  if (q < 0.5 || mod(along, 64) < 0.5) return tone(oldwood, 0.26 - underWall(foot));
  return tone(oldwood, 0.5 + (hash(board, row, 42) - 0.5) * 0.1 + (q < 1 ? 0.08 : 0) - (noise(along * 0.1, q * 1.2 + row * 5, 43) > 0.76 ? 0.09 : 0) - underWall(foot));
};
export const HOME_FLOORS = { trodden_earth: troddenEarth, farm_tiles: farmTiles, hut_planks: hutPlanks } as const satisfies Partial<Record<RoomFloor, FloorPattern>>;

type LongInlay = (left: number, top: number, right: number, bottom: number) => InlayPattern;
/** A woven rug of a traveller: broad stripes across it, small figures between them, a fringe at both ends. */
const campRug: LongInlay = (left, top, right, bottom) => {
  const w = right - left, h = bottom - top;
  return (x, y) => {
    const u = x - left, v = y - top;
    if (u < 0 || u > w || v < 0 || v > h) return null;
    const ends = Math.min(u, w - u), sides = Math.min(v, h - v), worn = (noise(u * 0.7, v * 0.7, 3) - 0.5) * 0.12;
    if (ends < 2) return mod(Math.floor(v), 2) === 1 ? tone(canvas, 0.5) : null;
    if (ends < 2.6 || sides < 0.6) return tone(sagecloth, 0.08);
    const from = Math.abs(u - w / 2);
    if (sides < 2) return tone(sagecloth, 0.5 + worn);
    const band = mod(from, 18);
    if (band < 3) return tone(oxblood, 0.52 + worn);
    if (band < 4 || band > 17) return tone(canvas, 0.76 + worn);
    const figure = Math.abs(band - 10.5) + Math.abs(mod(v + 400, 9) - 4.5) * 1.1;
    return figure < 1.5 ? tone(oxblood, 0.6 + worn) : figure < 3.4 ? tone(canvas, 0.74 + worn) : tone(sagecloth, 0.46 + worn);
  };
};
/** A mat of old rope, laid to and fro. */
const ropeMat: LongInlay = (left, top, right, bottom) => {
  const w = right - left, h = bottom - top;
  return (x, y) => {
    const u = x - left, v = y - top;
    if (u < 0 || u > w || v < 0 || v > h || Math.min(u, w - u) + Math.min(v, h - v) < 2) return null;
    const edge = Math.min(u, w - u, v, h - v), row = mod(edge, 3);
    if (edge < 0.5) return tone(reed, 0.14);
    const twist = mod((Math.min(u, w - u) < Math.min(v, h - v) ? v : u) + row, 3) < 0.7;
    return tone(reed, row < 0.5 ? 0.3 : twist ? 0.5 : Math.floor(edge / 3) % 3 === 1 ? 0.68 : 0.62);
  };
};
export const HOME_INLAYS = { camp_rug: campRug, rope_mat: ropeMat } as const satisfies Partial<Record<RoomLongInlay, LongInlay>>;

/** Rags plaited to a long cord and sewn up in rounds. */
const braidedRug = ([cx, cy, r]: readonly [number, number, number]): InlayPattern => (x, y) => {
  const X = x - cx, Y = (y - cy) * 1.25, d = Math.hypot(X, Y);
  if (d > r) return null;
  if (d > r - 0.6) return tone(oxblood, 0.06);
  const row = Math.floor((r - d) / 3), across = mod(r - d, 3), plait = mod(Math.atan2(Y, X) * Math.max(3, d) + row * 1.7, 4);
  if (across < 0.5) return tone(timber, 0.16);
  const cloth = [oxblood, canvas, sagecloth, canvas, harbour][row % 5]!;
  return tone(cloth, (plait < 1 ? 0.42 : 0.58) + (Y < 0 ? 0.04 : 0));
};
export const HOME_ROUND_INLAYS = { braided_rug: braidedRug } as const satisfies Partial<Record<RoomRoundInlay, (circle: readonly [number, number, number]) => InlayPattern>>;

/** How long one piece of the rim of a wall is: a stone, or for cloth one length between two seams. */
export const rimPiece = (wall: RoomWall): number => (wall === 'tent_canvas' ? WIDTH : 8.5);
/** What cut walls, posts and strips are made of: hemmed canvas, brown beams, grey boards. */
export const homeTrim = (look: RoomWall | RoomFloor): Ramp | undefined =>
  look === 'tent_canvas' || look === 'trodden_earth' ? canvas : look === 'farm_tiles' || look === 'hut_boards' || look === 'hut_planks' ? timber : undefined;
