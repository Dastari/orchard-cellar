import { describe, expect, it } from 'vitest';
import { fleeTarget, groupStep, type GroupStep } from './combat-group.js';
import { TILE_SIZE_FIXED as T } from './state.js';

const victim = { x: 0, y: 0 }, at = (x: number, y = 0, home = x) => ({ x: x * T, y: y * T, homeX: home * T, homeY: 0 }), straight: GroupStep = { target: victim, activity: 'alert', moving: true };
describe('a group in a fight', () => {
  it('lets whoever has no part, or stands in front, go its own way', () => {
    expect(groupStep(undefined, straight, at(6), victim, true)).toBe(straight); expect(groupStep({ role: 'front' }, straight, at(6), victim, true)).toBe(straight);
  });
  it('sends its flanks round, one to each side, and straight on when they are near', () => {
    const left = groupStep({ role: 'flank' }, straight, at(6), victim, false).target, right = groupStep({ role: 'flank' }, straight, at(6), victim, true).target;
    expect(left.y).toBeLessThan(-2 * T); expect(right.y).toBe(-left.y); expect(Math.hypot(left.x, left.y)).toBeLessThan(6 * T);
    expect(groupStep({ role: 'flank' }, straight, at(2), victim, true)).toBe(straight);
  });
  it('comes to its victim round the side, whatever way it began', () => {
    let npc = at(8); for (let step = 0; step < 200 && Math.hypot(npc.x, npc.y) > 2 * T; step++) {
      const { target } = groupStep({ role: 'flank' }, straight, npc, victim, true), far = Math.hypot(target.x - npc.x, target.y - npc.y);
      npc = { ...npc, x: npc.x + (target.x - npc.x) / far * T / 8, y: npc.y + (target.y - npc.y) / far * T / 8 };
    }
    expect(Math.hypot(npc.x, npc.y)).toBeLessThanOrEqual(2 * T + 1); expect(Math.abs(npc.y)).toBeGreaterThan(T / 2);
  });
  it('keeps those in the back at their distance', () => {
    const back = (tiles: number) => groupStep({ role: 'back', keepTiles: 5 }, straight, at(tiles), victim, true);
    expect(back(3)).toMatchObject({ activity: 'retreat', moving: true }); expect(back(3).target.x).toBeGreaterThan(3 * T); expect(back(4.5)).toMatchObject({ activity: 'aim', moving: false }); expect(back(7)).toBe(straight);
  });
  it('keeps a guard at its place', () => {
    const guard = (x: number) => groupStep({ role: 'guard', keepTiles: 3 }, straight, at(x, 0, 10), victim, true);
    expect(guard(10)).toEqual({ target: { x: 7 * T, y: 0 }, activity: 'alert', moving: true }); expect(guard(7)).toMatchObject({ activity: 'aim', moving: false });
    expect(groupStep({ role: 'guard', keepTiles: 3 }, straight, at(3, 0, 2), victim, true)).toBe(straight);
  });
  it('runs to the nearest friend that is not beside it, and home when there is none', () => {
    expect(fleeTarget(at(0), [at(9), at(4), at(0.5)])).toMatchObject({ x: 4 * T }); expect(fleeTarget({ ...at(5), homeX: 0 }, [])).toEqual({ x: 0, y: 0 });
  });
});
