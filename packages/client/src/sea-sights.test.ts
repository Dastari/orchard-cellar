import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { buildSea, seaOf } from '@orchard/sim/sea-streams';
import { describe, expect, it } from 'vitest';
import { SeaHaul, beaconLights, lampsLit, seaScene, type Drifting, type SeaHere } from './sea-sights.js';

const sea = buildSea({ name: 'Sea', streams: [], swells: [], buoys: [{ at: [20, 20], side: 'port' }, { at: [30, 20], side: 'starboard' }, { at: [300, 20], side: 'port' }], beacons: [{ id: 'light', name: 'Light', at: [40, 30], up: 90, reach: 20, turn: 10 }] });
const view = { left: 0, top: 0, right: 80, bottom: 60 }, here: SeaHere = { sea, spaceId: 0, seconds: 0, season: 'summer', hour: 12, foul: false, calm: false, deep: () => false, drifting: [], nets: [] };
const drift = (some: Partial<Drifting> = {}): Drifting => ({ id: 1n, spaceId: 0, x: 0, y: 0, kind: 'crate', left: 1, diveTick: 0n, ...some });
describe('what lies on the sea', () => {
  it('shows the buoys in sight by day without lamps, and lit by night, each blinking in its own time', () => {
    const day = seaScene(view, here); expect(day.standing.map(({ group }) => group)).toEqual(['red', 'green']); expect(day.lights).toEqual([]);
    const lit = Array.from({ length: 12 }, (_, at) => seaScene(view, { ...here, sea: { ...sea, beacons: [] }, hour: 22, seconds: at / 4 }).lights.length); expect(Math.max(...lit)).toBeGreaterThan(0); expect(Math.min(...lit)).toBeLessThan(2);
    expect([6, 7, 17, 18, 0].map(lampsLit)).toEqual([true, false, false, true, true]);
  });
  it('shows goods adrift in this space only', () => {
    const place = { x: 10 * TILE_SIZE_FIXED, y: 10 * TILE_SIZE_FIXED };
    expect(seaScene(view, { ...here, sea: { ...sea, buoys: [] }, drifting: [drift({ ...place, kind: 'wreck' }), drift({ ...place, spaceId: 4 })] }).standing.map(({ asset, x }) => [asset, x])).toEqual([['sea_wreck', 10]]);
  });
  it('turns two beams once in its time, as far as they reach', () => {
    const [beacon] = sea.beacons, at = (seconds: number) => beaconLights(beacon!, seconds, view);
    expect(at(0).length).toBe(15); expect(at(10).map(({ worldX }) => Math.round(worldX))).toEqual(at(0).map(({ worldX }) => Math.round(worldX))); expect(at(2.5)[7]!.worldY).not.toBeCloseTo(at(0)[7]!.worldY, 0);
    expect(Math.max(...at(0).map(({ worldX }) => worldX / 16 - 40.5))).toBeCloseTo(20, 1); expect(beaconLights(beacon!, 0, { left: 200, top: 0, right: 280, bottom: 60 })).toEqual([]);
  });
  it('turns a beam only where its tower stands', () => {
    const lit = (stands?: (x: number, y: number) => boolean) => seaScene(view, { ...here, sea: { ...sea, buoys: [] }, hour: 22, ...(stands === undefined ? {} : { stands }) }).lights.length;
    expect(lit(() => false)).toBe(0); expect(lit((x, y) => x === sea.beacons[0]!.at[0] && y === sea.beacons[0]!.at[1])).toBe(lit()); expect(lit()).toBeGreaterThan(10);
  });
  it('hoists the storm signal at a tower that has a yard for it, by day too, and only where the tower stands', () => {
    const [beacon] = sea.beacons, yard = { ...sea, buoys: [], beacons: [{ ...beacon!, signal: [15, 74] as const }] };
    const shown = (some: Partial<SeaHere>) => seaScene(view, { ...here, sea: yard, ...some }).standing.map(({ asset, group, x, y, up }) => [asset, group, x, y * 16 - up]);
    expect(shown({})).toEqual([['sea_signal', 'fair', 40.5 + 15 / 16, expect.closeTo(30.5 * 16 - 74, 5)]]); expect(shown({ foul: true })[0]![1]).toBe('foul');
    expect(shown({ stands: () => false })).toEqual([]); expect(shown({ sea: { ...sea, buoys: [] } })).toEqual([]);
    expect(seaOf(bootstrapContentRegistry(), 0)!.beacons.every(({ signal }) => signal !== undefined)).toBe(true);
  });
  it('has every buoy of the game on water with its light', () => { expect(seaOf(bootstrapContentRegistry(), 0)!.buoys.length).toBeGreaterThan(8); });
});
describe('news from the crew', () => {
  const name = (kind: string) => kind === 'rope' ? 'Rope' : kind, place = { x: 0, y: 0 };
  it('tells what came aboard from the sea, and nothing about goods somebody loads', () => {
    const haul = new SeaHaul(); expect(haul.tell(7n, [], place, [drift()], 1, name)).toBeNull();
    expect(haul.tell(7n, [{ itemKind: 'rope', quantity: 2 }], place, [], 1.1, name)).toBe('Hauled aboard: 2 Rope');
    expect(haul.tell(7n, [{ itemKind: 'rope', quantity: 9 }], place, [], 9, name)).toBeNull();
  });
  it('explains a wreck once and says when the hold is full', () => {
    const haul = new SeaHaul(), wreck = drift({ id: 5n, kind: 'wreck', x: 3 * TILE_SIZE_FIXED }); haul.tell(7n, [], place, [], 0, name);
    expect(haul.tell(7n, [], place, [wreck], 1, name)).toContain('Take in the sails'); expect(haul.tell(7n, [], place, [wreck], 2, name)).toBeNull();
    expect([3, 4, 5, 6].map(now => haul.tell(7n, [], place, [drift()], now, name))).toContain('No room in the hold for this');
  });
});
