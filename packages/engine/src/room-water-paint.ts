import { roomAt, type RoomBox, type RoomPlan, type RoomWater } from '@orchard/sim/room-plan';
import { DRAIN_WATER_RAMPS } from './drain-quarter-patterns.js';
import { hash, mod, noise, ramp, tone, type Colour, type FloorPattern, type Ramp } from './room-plan-tones.js';

/** Water in planned rooms: its bed below the floor, the stone along its edge, planks over it, and the ways that a wheel floods. */
const { murk, moss, clear, sea } = DRAIN_WATER_RAMPS;
const plank = ramp('1a0f12 38211c 68442e 7e5434 9e7046');
const within = ([left, top, right, bottom]: RoomBox, x: number, y: number): boolean => x >= left && x < right && y >= top && y < bottom;
/** How far one sees the wall of the bed below the far edge, and how wide the stones along the edge are. */
const BED = 7, EDGE = 4.4;

function surface(look: RoomWater['look'], [left, top, right, bottom]: RoomBox, x: number, y: number, back: number): Colour {
  if (look === 'pool') {
    // One sees down to the tiles.
    const tile = Math.min(mod(x + Math.sin(y * .1) * 1.4, 16), mod(y + Math.sin(x * .1) * 1.4, 16)), light = Math.sin(x * .13 + Math.sin(y * .17) * 2) + Math.sin(y * .21 + x * .05);
    return tone(clear, light > 1.86 ? .8 : tile < .9 ? .3 : .42 + (light > 1.2 ? .1 : 0) - (back < 14 ? .12 : 0));
  }
  const down = bottom - top > right - left, along = down ? y : x, across = down ? x : y, deep = noise(along * .05, across * .3, 4);
  if (look === 'basin') return noise(x * .06, y * .09, 41) > .66 ? tone(moss, .38 + (hash(Math.floor(x), Math.floor(y)) - .5) * .3) : tone(murk, deep > .66 ? .5 : .36);
  const line = across + Math.sin(along * .09) * 1.6, row = Math.floor(line / 6), streak = mod(line, 6) < .6 && mod(along + hash(row, 3) * 64, 64) < 12 + hash(row, 5) * 20;
  return look === 'brook' ? tone(clear, streak ? .74 : deep > .66 ? .46 : .34) : tone(sea, streak ? .66 : deep > .66 ? .46 : .33);
}
/** A floor with water let into it. `stone` is what its bed and its edge are made of. */
export function wetFloor(floor: FloorPattern, stone: Ramp, waters: readonly RoomWater[], bridges: readonly RoomBox[]): FloorPattern {
  if (waters.length === 0) return floor;
  const waterAt = (x: number, y: number) => { for (const water of waters) if (within(water.bounds, x, y)) return water; return undefined; };
  const wet = (x: number, y: number) => waterAt(x, y) !== undefined;
  /** How far the water goes on towards the back, over everything that joins it there. */
  const backOf = (x: number, y: number, [, top]: RoomBox): number => {
    let edge = top;
    for (let next = waterAt(x, edge - .25); next !== undefined && y - edge < 15; next = waterAt(x, edge - .25)) edge = next.bounds[1];
    return y - edge;
  };
  /** How far water is, straight across or down. */
  const shore = (x: number, y: number): number => {
    let least = Infinity;
    for (const { bounds: [left, top, right, bottom] } of waters) {
      if (y >= top && y < bottom) least = Math.min(least, x < left ? left - x : x - right); else if (x >= left && x < right) least = Math.min(least, y < top ? top - y : y - bottom);
    }
    return least;
  };
  // Most of the floor lies nowhere near water and is asked for every pixel, so that is settled first.
  const near = [...waters.map(({ bounds }) => bounds), ...bridges].map(([left, top, right, bottom]): RoomBox => [left - EDGE, top - EDGE, right + EDGE, bottom + EDGE]);
  return (x, y, foot) => {
    let close = false;
    for (const [left, top, right, bottom] of near) if (x >= left && x < right && y >= top && y < bottom) { close = true; break; }
    if (!close) return floor(x, y, foot);
    const over = bridges.find(box => within(box, x, y));
    if (over !== undefined) return planks(over, x, y);
    const water = waterAt(x, y);
    if (water !== undefined) {
      if (bridges.some(box => within(box, x, y - 3))) return tone(murk, .12);
      const back = backOf(x, y, water.bounds);
      if (back < BED) return tone(stone, back < .8 ? .06 : mod(x, 15) < .7 ? .16 : .34 - back * .02);
      return !wet(x - 1, y) || !wet(x + 1, y) || !wet(x, y + 1) ? tone(murk, .1) : surface(water.look, water.bounds, x, y, back);
    }
    const far = shore(x, y);
    return far > EDGE ? floor(x, y, foot) : tone(stone, far <= 1 ? .2 : far <= 2.4 ? .8 : mod(x + y, 15) < .7 ? .3 : .68);
  };
}
function planks([left, top, right, bottom]: RoomBox, x: number, y: number): Colour {
  const down = bottom - top > right - left, across = down ? x - left : y - top, along = down ? y - top : x - left, wide = down ? right - left : bottom - top;
  const side = mod(across, 8.5), board = Math.floor(across / 8.5);
  if (Math.min(across, wide - across) < .5 || side < .5) return tone(plank, .1);
  if (mod(along + board * 11.5, 23) < .5) return tone(plank, .3);
  return tone(plank, side < 1.5 ? .9 : Math.sin(along * .18 + board * 9) > .6 ? .5 : .7);
}

/** Two painted pixels for one native pixel, as the ground. */
const DENSITY = 2;
/** Over how many pixels a flooded way grows deep. */
const SHELVE = 9, SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** A flooded way as it lies over the floor: `0xAARRGGBB` for each painted pixel, 0 where there is no floor. */
export function floodPicture(plan: RoomPlan, [left, top, right, bottom]: RoomBox): { readonly width: number; readonly height: number; readonly pixels: Uint32Array } {
  const width = (right - left) * DENSITY, height = (bottom - top) * DENSITY, pixels = new Uint32Array(width * height), box: RoomBox = [left, top, right, bottom];
  const reach = SHELVE * DENSITY, W = width + 2 * reach, floor = new Uint8Array(W * (height + 2 * reach));
  const wet = (x: number, y: number) => (plan.waters ?? []).some(({ bounds }) => within(bounds, x, y));
  // 1 is floor, 2 is water that is always there.
  for (let j = -reach; j < height + reach; j++) for (let i = -reach; i < width + reach; i++) {
    const x = left + (i + .5) / DENSITY, y = top + (j + .5) / DENSITY;
    if (roomAt(plan, x, y) !== undefined) floor[(j + reach) * W + i + reach] = wet(x, y) ? 2 : 1;
  }
  const at = (i: number, j: number) => floor[(j + reach) * W + i + reach]!;
  /** How far it is to the end of the water, and whether a wall is there or the open floor. */
  const shore = (i: number, j: number): readonly [far: number, open: boolean] => {
    for (let far = 1; far <= reach; far++) for (const [di, dj] of SIDES) {
      const a = i + di * far, b = j + dj * far, there = at(a, b);
      if (there === 0) { if (far < 3) return [far, false]; } else if (there === 1 && (a < 0 || b < 0 || a >= width || b >= height)) return [far, true];
    }
    return [reach + 1, true];
  };
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    if (at(i, j) !== 1) continue;
    const x = left + (i + .5) / DENSITY, y = top + (j + .5) / DENSITY, [far, open] = shore(i, j), ripple = noise(x * .22, y * .22, 8) * 7;
    if (!open) { pixels[j * width + i] = (0xe6 << 24 | tone(sea, .16)) >>> 0; continue; }
    // It runs out thinly over the stones, with a broken line of foam.
    const deep = Math.min(1, (far + ripple - 3) / reach);
    if (deep <= 0) continue;
    const foam = far + ripple < 6.2 && noise(x * .5, y * .5, 5) > .3;
    pixels[j * width + i] = ((foam ? 0xb0 : Math.round(0x60 + deep * 0x72)) << 24 | (foam ? tone(sea, .82) : surface('stream', box, x, y, 99))) >>> 0;
  }
  return { width, height, pixels };
}
