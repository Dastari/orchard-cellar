import { describe, expect, it } from 'vitest';
import { BEAST_BEHIND, Beasts, DOG_BEHIND, LIES_AFTER_MS } from './gameplay-people-beast.js';

const walk = (beasts: Beasts, way: readonly (readonly [number, number])[], from = 0) => way.map(([x, y], index) => beasts.follow('pedlar', { x, y, facing: 'right' }, from + index * 50));
const line = (x0: number, y0: number, dx: number, dy: number, count: number) => Array.from({ length: count }, (_, index) => [x0 + dx * index, y0 + dy * index] as const);

describe('the animal of somebody who travels', () => {
  it('waits behind them and does not move while they stand', () => {
    const beasts = new Beasts(), [first, second] = walk(beasts, [[100, 100], [100, 100]]);
    expect(first).toMatchObject({ x: 100 - BEAST_BEHIND, facing: 'right', moving: false }); expect(second).toEqual(first);
  });
  it('walks in their steps around a corner, never across it', () => {
    const beasts = new Beasts(), spots = walk(beasts, [...line(0, 0, 2, 0, 40), ...line(78, 2, 0, 2, 40)]);
    for (const spot of spots) expect(Math.abs(spot.x - 78) < 2.1 || Math.abs(spot.y) < 1.1, `${spot.x},${spot.y}`).toBe(true);
    expect(spots[30]).toMatchObject({ facing: 'right', moving: true }); expect(spots.at(-1)).toMatchObject({ facing: 'down', moving: true });
    expect(80 - spots.at(-1)!.y).toBeCloseTo(BEAST_BEHIND, 0);
  });
  it('stops when they stop, and is with them again when they were out of sight', () => {
    const beasts = new Beasts(); walk(beasts, line(0, 0, 2, 0, 30));
    expect(beasts.follow('pedlar', { x: 58, y: 0, facing: 'right' }, 10_000).moving).toBe(false);
    expect(beasts.follow('pedlar', { x: 900, y: 300, facing: 'left' }, 10_050)).toMatchObject({ x: 900 + BEAST_BEHIND, moving: false });
  });
  it('keeps a dog at the heel, and says how long it has stood', () => {
    const beasts = new Beasts(); for (const [index, [x, y]] of line(0, 0, 2, 0, 30).entries()) beasts.follow('shepherd', { x, y, facing: 'right' }, index * 50, DOG_BEHIND);
    const rests = beasts.follow('shepherd', { x: 58, y: 0, facing: 'right' }, 1_450 + LIES_AFTER_MS, DOG_BEHIND);
    expect(rests.x).toBeCloseTo(58 - DOG_BEHIND, 0); expect(rests.moving).toBe(false); expect(rests.still).toBeGreaterThanOrEqual(LIES_AFTER_MS);
  });
  it('forgets whoever has gone', () => {
    const beasts = new Beasts(); walk(beasts, line(0, 0, 2, 0, 30)); beasts.keep(new Set());
    expect(beasts.follow('pedlar', { x: 60, y: 0, facing: 'left' }, 5_000).x).toBe(60 + BEAST_BEHIND);
  });
});
