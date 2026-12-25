import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { headingBetween } from './sailing.js';
import { clockWords, passageEnd, passageNow, passageOf, passagePlace, seaPassages, type SeaPassage } from './sea-passage.js';

const leg = (spaceId: number, line: readonly (readonly [number, number])[]) => { const far = [0]; line.forEach(([x, y], at) => { if (at > 0) far.push(far[at - 1]! + Math.hypot(x - line[at - 1]![0], y - line[at - 1]![1])); }); return { spaceId, line, far, long: far.at(-1)! }; };
const way = (...legs: ReturnType<typeof leg>[]) => ({ takes: 40, waits: 20, legs, long: legs.reduce((sum, { long }) => sum + long, 0) }), T = AUTHORITY_HZ;
const bend = way(leg(0, [[10, 10], [60, 10], [60, 60]])), registry = bootstrapContentRegistry();
describe('a passage that goes by the clock', () => {
  it('lies at one end, goes over, lies at the other and comes back', () => {
    const at = (second: number) => { const { end, waiting, left, x, y } = passageNow(bend, second * T); return [end, waiting, left / T, x, y]; };
    expect(at(0)).toEqual([0, true, 20, 10.5, 10.5]); expect(at(19)).toEqual([0, true, 1, 10.5, 10.5]); expect(at(60)).toEqual([1, true, 20, 60.5, 60.5]); expect(at(120)).toEqual(at(0));
    expect(at(40)).toEqual([1, false, 20, 60.5, 10.5]); expect(at(100)).toEqual([0, false, 20, 60.5, 10.5]);
  });
  it('never jumps, gathers speed and loses it again', () => {
    let most = 0, before = passageNow(bend, 0);
    for (let tick = 1; tick <= 120 * T; tick += 1) { const now = passageNow(bend, tick), step = Math.hypot(now.x - before.x, now.y - before.y); most = Math.max(most, step); if (Math.abs(tick - 20 * T) < 4) expect(step).toBeLessThan(.02); before = now; }
    expect(most * T).toBeLessThan(100 / 40 * 1.12); expect(most).toBeGreaterThan(0);
  });
  it('points where it goes and turns through a corner', () => {
    const heading = (second: number) => passageNow(bend, second * T).heading;
    expect(heading(30)).toBe(16_384); expect(heading(50)).toBe(32_768); expect(heading(110)).toBe(49_152); expect(heading(90)).toBe(0);
    let turn = 0; for (let tick = 21 * T; tick < 59 * T; tick += 1) turn = Math.max(turn, Math.abs(headingBetween(passageNow(bend, tick).heading, passageNow(bend, tick + 1).heading))); expect(turn).toBeLessThan(2_000);
  });
  it('goes on in another space where its line does', () => {
    const north = way(leg(0, [[10, 40], [10, 0]]), leg(5, [[100, 90], [100, 50]])), spaces = Array.from({ length: 41 }, (_, second) => passageNow(north, (20 + second) * T).spaceId);
    expect(spaces.filter((space, at) => at > 0 && space !== spaces[at - 1])).toEqual([5]); expect(passageEnd({ ...north, ends: [{ name: 'A', at: [12, 40] }, { name: 'B', at: [98, 50] }] } as never, 1)).toEqual({ name: 'B', spaceId: 5, tileX: 98, tileY: 50 });
    expect(passageNow(north, 40 * T)).toMatchObject({ waiting: false }); expect(passageNow(north, 60 * T)).toMatchObject({ spaceId: 5, x: 100.5, y: 50.5 });
  });
  it('has a place of its own for everybody on deck', () => { const places = Array.from({ length: 8 }, (_, at) => passagePlace('ship', 9_000, at).map(Math.round).join()); expect(new Set(places).size).toBe(8); });
  it('says the time as a clock', () => { expect([0, 1, 20 * 65].map(clockWords)).toEqual(['0:00', '0:01', '1:05']); });
});
it('has passages in the game whose ends lie beside their quays', () => {
  const passages: readonly SeaPassage[] = seaPassages(registry); expect(passages.length).toBeGreaterThan(0);
  for (const passage of passages) for (const end of [0, 1] as const) {
    const { spaceId, tileX, tileY } = passageEnd(passage, end), at = passageNow(passage, end * (passage.takes + passage.waits) * T);
    expect(at).toMatchObject({ end, waiting: true, spaceId }); expect(Math.hypot(at.x - tileX - .5, at.y - tileY - .5), passage.id).toBeLessThan(6);
  }
  expect(passageOf(registry, 'gone')).toBeNull();
});
