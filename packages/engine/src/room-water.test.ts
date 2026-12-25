import type { RoomPlan } from '@orchard/sim/room-plan';
import { roomPlanCollision } from '@orchard/sim/room-plan';
import { sightGround } from '@orchard/sim/sight-field';
import { describe, expect, it } from 'vitest';
import { LIGHT_FIELD_TEXEL } from './light-field.js';
import { paintRoomPlan } from './room-plan-painter.js';
import { grateBars, sluiceShare, waterGlints } from './room-water.js';
import { roomPlanLights } from './room-things.js';
import { floodPicture } from './room-water-paint.js';

const room = (id: string, box: readonly [number, number, number, number]) => ({ id, shapes: [box], height: 48, wall: 'drain_quay', floor: 'drain_quay_flags' }) as const;
const plan: RoomPlan = { arrival: [4, 6], exit: [4, 6], rooms: [room('hall', [32, 64, 160, 192]), room('next', [176, 64, 304, 192])], doors: [], waters: [{ look: 'brook', bounds: [32, 112, 160, 144] }], bridges: [[88, 108, 104, 148]] };

describe('water and grates that a wheel moves', () => {
  it('rises and falls in a moment, and turns back from where it is', () => {
    const own = { ...plan };
    expect(sluiceShare(own, '7', false, 1_000)).toBe(0);
    expect(sluiceShare(own, '7', true, 1_016)).toBe(0);
    const half = sluiceShare(own, '7', true, 1_566);
    expect(half).toBeCloseTo(.5, 1);
    expect(sluiceShare(own, '7', false, 1_566)).toBeCloseTo(half, 5);
    for (let now = 1_600; now < 3_000; now += 100) sluiceShare(own, '7', false, now);
    expect(sluiceShare(own, '7', false, 3_000)).toBe(0);
    // Whoever comes later finds it done.
    expect(sluiceShare(own, '7', true, 9_000)).toBe(1); expect(sluiceShare(own, '8', true, 9_000)).toBe(1);
  });
  it('lets glints drift on the water alone, never on the planks', () => {
    const all = { left: 0, top: 0, right: 400, bottom: 400 }, seen = Array.from({ length: 40 }, (_, at) => waterGlints(plan, at * 333, all)).flat();
    expect(seen.length).toBeGreaterThan(40);
    expect(seen.filter(({ x, y }) => x < 32 || x > 160 || y < 112 || y > 144 || (x > 88 && x < 104))).toEqual([]);
    expect(waterGlints(plan, 500, { left: 200, top: 0, right: 400, bottom: 90 })).toEqual([]);
  });
  it('sets bars from end to end of a grate, across a way and along one', () => {
    const down = grateBars([240, 64, 244, 128]), along = grateBars([64, 100, 128, 104]);
    expect(down.length).toBeGreaterThan(7); expect(along).toHaveLength(down.length);
    expect(down.every(([x, foot]) => x === 242 && foot > 64 && foot <= 128)).toBe(true);
    for (let bar = 1; bar < down.length; bar++) expect(down[bar]![1] - down[bar - 1]![1]).toBeLessThan(9);
  });
  it('floods only the floor of a way', () => {
    const { width, height, pixels } = floodPicture(plan, [140, 72, 184, 88]), wet = (x: number, y: number) => pixels[(y - 72) * 2 * width + (x - 140) * 2]! !== 0;
    expect([width, height]).toEqual([88, 32]);
    expect([wet(150, 80), wet(168, 80), wet(180, 80)]).toEqual([true, false, true]);
  });
  it('paints the same water in a small part as in the whole, and planks over it', () => {
    const whole = paintRoomPlan(plan, 0, 0, 400, 400), part = paintRoomPlan(plan, 150, 190, 80, 90);
    let other = 0;
    for (let y = 0; y < part.height; y++) for (let x = 0; x < part.width; x++) if (part.pixels[y * part.width + x] !== whole.pixels[(y + 190) * 400 + x + 150]) other++;
    expect(other).toBe(0);
    const at = (x: number, y: number) => whole.pixels[y * 2 * 400 + x * 2]!, red = (colour: number) => colour >> 16 & 255, blue = (colour: number) => colour & 255;
    expect(blue(at(60, 130))).toBeGreaterThan(red(at(60, 130))); expect(red(at(96, 130))).toBeGreaterThan(blue(at(96, 130)));
  });
});
describe('lamps where one does not look through walls', () => {
  const lit = { ...plan, lamps: [{ at: [140, 96] as const, radius: 90, light: 'warm' as const }] }, ambient = { r: 0, g: 0, b: 0 }, walls = sightGround(roomPlanCollision(plan, 24));
  const light = (own: RoomPlan, behind: typeof walls | undefined, x: number, y: number) => {
    const { left, top, width, pixels } = roomPlanLights(own, ambient, false, behind)[0]!.field!;
    return pixels[(Math.floor((y - top) / LIGHT_FIELD_TEXEL) * width + Math.floor((x - left) / LIGHT_FIELD_TEXEL)) * 4]!;
  };
  it('keeps their light in the room, and on the wall that belongs to it', () => {
    const free = { ...lit }, kept = { ...lit };
    expect(light(free, undefined, 190, 100)).toBeGreaterThan(20); expect(light(kept, walls, 190, 100)).toBe(0);
    for (const [x, y] of [[120, 100], [140, 80], [140, 50], [140, 150]] as const) expect(light(kept, walls, x, y), `${x},${y}`).toBe(light(free, undefined, x, y));
  });
});
