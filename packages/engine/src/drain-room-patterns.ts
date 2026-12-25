import type { RoomFloor, RoomWall } from '@orchard/sim/room-plan';
import { DRAIN_QUARTER_FLOORS, DRAIN_QUARTER_TRIMS, DRAIN_QUARTER_WALLS } from './drain-quarter-patterns.js';
import { hash, mod, noise, ramp, tone, type Colour, type FloorPattern, type Ramp, type WallPattern } from './room-plan-tones.js';

/** The tunnel of the old drains: brick in courses with stone ribs, moss where it is wet, and paving with a channel, ported from its drawing. */
export const DRAIN_RAMPS = {
  damp: ramp('0b0c18 1a1d2e 2c3246 434c62 626e84 8a97a8 b9c4ca'),
  brick: ramp('150c14 2a171d 432429 613633 80503f a2745a c8a283'),
  murk: ramp('07100f 0e1c1a 17302a 24483c 38654e 5b8a66 93b78c'),
  moss: ramp('0c2830 174536 2a6a3c 478a42 76b052 aed070 d8e8a0'),
} as const;
const { damp, brick, murk, moss } = DRAIN_RAMPS;

/** How far apart the ribs of the vault are, and the size of a brick. */
const RIBS = 96, COURSE = 4.2, BRICK = 10;
const bricks = (u: number, v: number): number => {
  const row = Math.floor(v / COURSE), along = u + mod(row, 2) * 5 + 400, a = mod(along, BRICK), up = mod(v, COURSE), chance = hash(Math.floor(along / BRICK), row, 4);
  return up < 0.6 || a < 0.6 ? 0.14 : 0.44 + (chance - 0.5) * 0.16 + (up > 3.6 ? 0.1 : 0) - (chance > 0.9 ? 0.16 : 0);
};
const tunnel: WallPattern = ({ u, v }) => {
  if (v < 3) return tone(damp, v < 0.6 ? 0.1 : v > 2.4 ? 0.7 : 0.4);
  const rib = mod(u + 24, RIBS);
  if (rib < 9) return tone(damp, mod(v, 9) < 0.6 ? 0.2 : rib < 0.6 || rib > 8.4 ? 0.16 : 0.56 - rib * 0.02);
  const shade = bricks(u, v) - (v > 36 ? (v - 36) * 0.022 : 0), wet = 7 + noise(u * 0.1, 1, 4) * 8;
  return v < wet && noise(u * 0.4, v * 0.5, 7) > 0.42 ? tone(moss, shade * 0.7) : tone(brick, shade);
};
export const DRAIN_WALLS = { drain_brick: tunnel, ...DRAIN_QUARTER_WALLS } as const satisfies Partial<Record<RoomWall, WallPattern>>;

/** The channel in pixels of the space of the old drains: along it from the first row to the last, and a side channel that comes from the wall. */
export const DRAIN_CHANNEL = { top: 171, bottom: 218, left: 336, right: 374 } as const;
const paving = (x: number, y: number): Colour => {
  const row = Math.floor(y / 11), along = x + mod(row, 2) * 9;
  if (mod(y, 11) < 0.7 || mod(along, 18) < 0.7) return tone(damp, 0.22);
  return tone(damp, 0.48 + (hash(Math.floor(along / 18), row, 6) - 0.5) * 0.12 - (noise(x * 0.05, y * 0.07, 8) > 0.64 ? 0.1 : 0));
};
/** Paving with the bed of the channel in it; what drifts on the water is drawn over it. */
const channel: FloorPattern = (x, y, foot) => {
  const { top, bottom, left, right } = DRAIN_CHANNEL, main = y >= top && y < bottom, side = x >= left && x < right && y < bottom;
  if (main || side) {
    const back = main && !side ? y - top : 99, edge = main && side ? 9 : main ? bottom - y : Math.min(x - left, right - x);
    if (back < 7) return tone(damp, back < 0.8 ? 0.06 : mod(x, 15) < 0.7 ? 0.16 : 0.3 - back * 0.02);
    return tone(murk, edge < 1 ? 0.1 : noise(x * (main ? 0.05 : 0.3), y * (main ? 0.3 : 0.05), 4) > 0.66 ? 0.44 : 0.32);
  }
  const lip = Math.min(Math.abs(y - top), Math.abs(y - bottom), y < bottom ? Math.min(Math.abs(x - left), Math.abs(x - right)) : 9);
  if (lip < 4.6) return tone(damp, lip < 0.7 ? 0.16 : lip > 4 ? 0.3 : 0.76);
  return foot < 3 ? tone(damp, 0.2) : paving(x, y);
};
export const DRAIN_FLOORS = { drain_paving: channel, ...DRAIN_QUARTER_FLOORS } as const satisfies Partial<Record<RoomFloor, FloorPattern>>;

/** Cut walls are of the damp stone. */
export const drainTrim = (look: RoomWall | RoomFloor): Ramp | undefined => (look.startsWith('drain_') ? damp : undefined);
/** What the bed and the edge of water in a floor are made of. */
export const drainStone = (look: RoomFloor): Ramp | undefined => DRAIN_QUARTER_TRIMS[look];
