import { describe, expect, it } from 'vitest';
import type { CollisionMap } from '../packages/sim/src/state.js';
import { HULLS, circleUnderSail, lakes, measureWater, spotReport, straits, waysOut } from './sailing-room.js';

/** Sea all round an island; a harbour in it with a mouth `mouth` tiles wide, and a pond. */
const island = (mouth: number): CollisionMap => {
  const size = 80, blocked = Uint8Array.from({ length: size * size }, (_, i) => {
    const x = i % size, y = Math.floor(i / size), harbour = x >= 30 && x < 46 && y >= 30 && y < 46, channel = x >= 38 && x < 38 + mouth && y < 30, pond = x >= 50 && x < 56 && y >= 50 && y < 56;
    return x >= 20 && x < 60 && y >= 20 && y < 60 && !harbour && !channel && !pond ? 1 : 0;
  });
  return { width: size, height: size, blocked };
};
const look = (mouth: number) => { const map = island(mouth), water = measureWater(map), out = waysOut(water); return { map, water, out, at: (hull: 0 | 1 | 2) => spotReport({ name: 'harbour', tileX: 38, tileY: 42, reach: 3 }, HULLS[hull]!, map, water, out) }; };

describe('room for ships', () => {
  it('measures the narrowest place on the way out and where it is', () => {
    const { at, water, out } = look(3), report = at(0);
    expect(report).toMatchObject({ floats: true, turns: true, away: true });
    expect(Math.abs(report.narrowest - 48)).toBeLessThanOrEqual(6);
    expect(report.narrowAt![0]).toBeGreaterThanOrEqual(38); expect(report.narrowAt![1]).toBeLessThan(31);
    expect(straits(water, out, 90)[0]!.behind).toBeGreaterThan(50);
    expect(straits(water, out, 35)).toEqual([]);
  });
  it('knows that a mouth can be too narrow for the bigger hull alone', () => {
    const { at } = look(2);
    expect([at(0).away, at(2).away]).toEqual([true, false]);
    expect(look(0).at(0)).toMatchObject({ floats: true, away: false, narrowest: 0, narrowAt: null });
  });
  it('lists water that never meets the sea', () => {
    const { water, out } = look(3), [pond, ...none] = lakes(water, out, [{ name: 'pond dock', tileX: 52, tileY: 52, reach: 1 }, { name: 'sea', tileX: 5, tileY: 5, reach: 1 }]);
    expect(none).toEqual([]); expect(pond).toMatchObject({ tiles: 36, spots: ['pond dock'] }); expect(Math.abs(pond!.widest - 96)).toBeLessThanOrEqual(8);
  });
  it('needs more water for a full circle with more sail and with a longer hull', () => {
    const [half, full, bigHalf, bigFull] = [HULLS[0]!, HULLS[2]!].flatMap(([, ship]) => [circleUnderSail(ship, 1), circleUnderSail(ship, 2)]) as [number, number, number, number];
    expect(half).toBeLessThan(full); expect(half).toBeLessThan(bigHalf); expect(bigHalf).toBeLessThan(bigFull);
  });
});
