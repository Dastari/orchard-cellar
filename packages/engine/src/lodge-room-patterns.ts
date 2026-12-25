import type { RoomFloor, RoomLongInlay, RoomWall } from '@orchard/sim/room-plan';
import { hash, mod, noise, ramp, tone, type FloorPattern, type InlayPattern, type Ramp, type WallPattern } from './room-plan-tones.js';

/** Walls of round logs on a stone foot, a floor of old planks and the green rug of the wood lodge, ported from its drawing. */
export const LODGE_RAMPS = {
  logwood: ramp('1a1016 2f1e20 4c3129 6b4935 8c6747 b08c62 d6b98a'),
  oldwood: ramp('1f1620 3d2c33 5e4745 82675a a78a72 cbb092 ead6b6'),
  stone: ramp('2a1c2a 4d3a42 75605d 9c8779 c1ae95 e0d1b3 f6ecd2'),
  hides: ramp('2a1a1a 4e332a 7a5439 a37a50 c6a072 e0c69a f3e6c6'),
  green: ramp('0a1c1a 143328 1f4d36 306b42 4d8a50 7dae69 b9d494'),
  bronze: ramp('241812 463020 6f4e2c 987340 bf9a5c dcc084 f2e2b4'),
} as const;
const { logwood, oldwood, stone, hides, green, bronze } = LODGE_RAMPS;

/** How far apart the standing posts are, and how thick one log is. */
const POSTS = 64, LOG = 6;
const logs: WallPattern = ({ u, v, height }) => {
  const shade = height - v < 3 ? -0.14 : 0, along = mod(u + POSTS * 20, POSTS);
  if (along < 5) return tone(logwood, (along < 0.5 || along > 4.5 ? 0.1 : along < 1.6 ? 0.76 : 0.62 - (noise(v * 0.16 + 35, along * 1.5, 5) > 0.66 ? 0.15 : 0)) + shade);
  if (v < 7) return tone(stone, (mod(u + 400 + Math.floor(v / 3.5) * 5, 11) < 0.7 || mod(v, 3.5) < 0.5 ? 0.2 : 0.38 + (hash(Math.floor((u + 400 + Math.floor(v / 3.5) * 5) / 11), Math.floor(v / 3.5), 7) - 0.5) * 0.14) + shade);
  const row = Math.floor(v / LOG), up = mod(v, LOG) / LOG, grain = noise(u * 0.12 + row * 9, up * 3, 7);
  if (up < 0.1) return tone(logwood, 0.1);
  if (up < 0.2) return tone(oldwood, 0.3 + shade);
  // Each log is lit along its upper side; a post throws its shadow to the right.
  return tone(logwood, 0.5 + (hash(row, 7) - 0.5) * 0.12 + (up > 0.78 ? 0.16 : up < 0.4 ? -0.12 : 0) - (grain > 0.68 ? 0.13 : 0) + (grain < 0.26 ? 0.06 : 0) - (along < 7 ? 0.14 : 0) + shade);
};
export const LODGE_WALLS = { lodge_logs: logs } as const satisfies Partial<Record<RoomWall, WallPattern>>;

const underWall = (foot: number): number => (foot < 4 ? 0.14 : 0);
/** Worn boards, each a little different, with a dark joint. */
const planks: FloorPattern = (x, y, foot) => {
  const board = Math.floor(y / 7), along = x + hash(board, 9) * 70, piece = Math.floor(along / 62), up = mod(y, 7), grain = noise(along * 0.13 + board * 7, up * 1.4, 9);
  if (up < 0.5 || mod(along, 62) < 0.5) return tone(oldwood, 0.2 - underWall(foot));
  return tone(oldwood, 0.5 + (hash(board, piece, 3) - 0.5) * 0.1 + (up < 1.2 ? 0.1 : 0) - (grain > 0.72 ? 0.11 : 0) - underWall(foot));
};
/** The same boards with the curls that fall from the shaving horse, thickest round (419, 238), where it stands. */
const shavings: FloorPattern = (x, y, foot) => {
  const far = Math.hypot(x - 419, (y - 238) * 1.5), a = Math.floor(x / 2.5), b = Math.floor(y / 1.5);
  return hash(a, b, 4) > 0.62 + far * 0.009 && mod(x + y * (hash(a, b) > 0.5 ? 1 : -1), 2.5) < 1.3 ? tone(hides, 0.74) : planks(x, y, foot);
};
export const LODGE_FLOORS = { lodge_planks: planks, lodge_shavings: shavings } as const satisfies Partial<Record<RoomFloor, FloorPattern>>;

type LongInlay = (left: number, top: number, right: number, bottom: number) => InlayPattern;
/** The mat behind the door: green, with a border of hide and one bronze lozenge. */
const rug: LongInlay = (left, top, right, bottom) => (x, y) => {
  const u = x - left, v = y - top, w = right - left, h = bottom - top;
  if (u < 0 || u > w || v < 0 || v > h) return null;
  const edge = Math.min(u, w - u, v - 1, h - 1 - v), worn = (noise(u * 0.7, v * 0.7, 3) - 0.5) * 0.14;
  if (edge < 0) return mod(Math.floor(u), 2) === 1 ? tone(hides, 0.4) : null;
  if (edge < 0.5) return tone(green, 0.1);
  if (edge < 3) return tone(hides, 0.56 + worn);
  if (edge < 3.6) return tone(green, 0.18);
  const far = Math.abs(u - w / 2) / w + Math.abs(v - h / 2) / h;
  return far < 0.09 ? tone(hides, 0.66 + worn) : far < 0.2 ? tone(bronze, 0.56 + worn) : far < 0.25 ? tone(green, 0.24) : tone(green, 0.5 + worn);
};
export const LODGE_INLAYS = { lodge_rug: rug } as const satisfies Partial<Record<RoomLongInlay, LongInlay>>;

/** Cut walls, the posts of doorways and the strips between two floors are of the same logs. */
export const lodgeTrim = (look: RoomWall | RoomFloor): Ramp | undefined => (look.startsWith('lodge_') ? logwood : undefined);
