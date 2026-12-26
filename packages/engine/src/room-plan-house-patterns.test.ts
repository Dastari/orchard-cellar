import { describe, expect, it } from 'vitest';
import type { RoomPlan } from '@orchard/sim/room-plan';
import { artStyleMap } from './art-styles.js';
import { paintRoomPlan } from './room-plan-painter.js';
import { HOUSE_FLOORS, HOUSE_RAMPS, HOUSE_WALLS, type HouseWall } from './room-plan-house-patterns.js';

const walls = Object.keys(HOUSE_WALLS) as HouseWall[];
const plan = (wall: HouseWall, left: number, style?: 'country'): RoomPlan => ({ arrival: [0, 0], exit: [0, 0], doors: [],
  rooms: [{ id: 'room', shapes: [[left, 96, left + 80, 144]], height: 64, wall, floor: 'old_boards', ...(style === undefined ? {} : { style }) }] });

describe('the walls of the old house', () => {
  /** What stands at a joint decides whether a window of whole tiles fits: rails, posts and panel edges, not the grain of the wood. */
  it.each(['old_oak', 'old_red_cloth', 'old_green_cloth', 'old_high_oak', 'old_great_hall', 'old_low_oak'] as const)('has a panel edge at every tile: %s', wall => {
    for (const v of [7, 9, 12]) for (let tile = -3; tile < 6; tile++) {
      const at = (u: number) => HOUSE_WALLS[wall]({ u: tile * 16 + u, v, n: 0, height: 64 });
      expect(at(.25)).toBe(at(16.25)); expect(at(2.25)).toBe(HOUSE_RAMPS.wood[0]); expect(at(13.75)).toBe(HOUSE_RAMPS.wood[4]);
    }
  });

  it.each(['old_plaster', 'old_roof_boards'] as const)('has a post at every second tile: %s', wall => {
    const dark = (u: number) => HOUSE_WALLS[wall]({ u, v: 34, n: 0, height: 64 });
    for (let post = -2; post < 3; post++) expect(dark(post * 32 + .25)).not.toBe(dark(post * 32 + 16.25));
  });

  it('counts its joints from the tiles of the map, so two rooms side by side run on', () => {
    for (const wall of walls) {
      const strip = (left: number) => paintRoomPlan(plan(wall, left), 192, 80, 32, 112).pixels;
      expect(strip(32), wall).toEqual(strip(48));
    }
  });
});

describe('the colours of a castle', () => {
  it('turns every tone of the wood, the stones, both cloths and the brass, and leaves plaster and paint', () => {
    const castle = artStyleMap('castle'), { plaster, paint, brick, ...turned } = HOUSE_RAMPS, tones = Object.values(turned).flat();
    for (const colour of tones) expect(castle(colour), colour.toString(16)).not.toBe(colour);
    expect(new Set(tones.map(castle)).size).toBe(tones.length);
    for (const colour of [...plaster, ...paint, ...brick]) expect(castle(colour)).toBe(colour);
  });
});

describe('the pale colours', () => {
  it('has a colour of its own for every tone, and no tone twice', () => {
    const pale = artStyleMap('country'), tones = Object.entries(HOUSE_RAMPS).filter(([name]) => name !== 'brass').flatMap(([, ramp]) => ramp);
    expect(new Set(tones).size).toBe(tones.length);
    for (const colour of tones) expect(pale(colour), colour.toString(16)).not.toBe(colour);
    for (const colour of [...HOUSE_RAMPS.brass, 0xd49c36, 0xffa214, 0x5a2a26]) expect(pale(colour)).toBe(colour);
  });

  it('is brighter than the dark set on every wall and floor', () => {
    const bright = (colour: number) => (colour >> 16) + (colour >> 8 & 255) + (colour & 255), pale = artStyleMap('country');
    const sum = (paint: (x: number, y: number) => number) => { let dark = 0, light = 0; for (let k = 0; k < 400; k++) { const colour = paint(k % 20 * 1.7, Math.floor(k / 20) * 1.9); dark += bright(colour); light += bright(pale(colour)); } return light / dark; };
    for (const wall of walls) expect(sum((u, v) => HOUSE_WALLS[wall]({ u, v, n: 0, height: 64 })), wall).toBeGreaterThan(1.2);
    for (const [floor, paint] of Object.entries(HOUSE_FLOORS)) expect(sum((x, y) => paint(x, y, 9)), floor).toBeGreaterThan(1.2);
  });

  it('turns walls, floor and coping stones of a room at once', () => {
    const dark = paintRoomPlan(plan('old_plaster', 32), 0, 0, 256, 320).pixels, light = paintRoomPlan(plan('old_plaster', 32, 'country'), 0, 0, 256, 320).pixels, pale = artStyleMap('country');
    expect(light.every((colour, at) => colour === pale(dark[at]!))).toBe(true);
    // Coping stones are the dressed stone of the house, not the stone of the tower.
    expect(dark.some(colour => colour === 0xb7aaab)).toBe(false); expect(dark.some(colour => colour === HOUSE_RAMPS.trim[4])).toBe(true);
  });
});
