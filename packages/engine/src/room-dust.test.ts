import { bootstrapContentRegistry } from '@orchard/sim';
import type { RoomPlan } from '@orchard/sim/room-plan';
import { describe, expect, it } from 'vitest';
import { roomMotes } from './room-dust.js';

const inn = bootstrapContentRegistry().spaces.get('space:willow_inn')!.roomPlan!;
describe('dust in the light of a village house', () => {
  it('is there by day, below the windows, and not at night', () => {
    const windows = inn.things!.filter(({ object }) => /_window/u.test(object)), motes = roomMotes(inn, 12_345, false);
    expect(windows.length).toBeGreaterThan(0);
    expect(motes).toHaveLength(windows.length * 7);
    for (const { x, y } of motes) expect(windows.some(({ at }) => Math.abs(at[0] - 7 - x) < 28 && y > at[1] - 60 && y < at[1] + 32), `${x},${y}`).toBe(true);
    expect(roomMotes(inn, 12_345, true)).toEqual([]);
  });
  it('stays out of rooms that are no house of the village', () => {
    const plan: { -readonly [Key in keyof RoomPlan]: RoomPlan[Key] } = { ...inn };
    delete plan.house;
    expect(roomMotes(plan, 12_345, false)).toEqual([]);
  });
  it('drifts and never jumps where it can be seen', () => {
    for (let now = 0; now < 30_000; now += 100) {
      const [before, after] = [roomMotes(inn, now, false), roomMotes(inn, now + 16, false)];
      before.forEach((mote, index) => { const next = after[index]!; if (Math.hypot(next.x - mote.x, next.y - mote.y) > 1) expect(Math.max(mote.alpha, next.alpha)).toBeLessThan(.02); });
    }
  });
});
