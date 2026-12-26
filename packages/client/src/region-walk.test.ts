import { mapRegionRows, type MapRegion } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { REGION_QUIET_MS, RegionWalk } from './region-walk.js';

const rows = (x0: number, y0: number, x1: number, y1: number) => mapRegionRows(80, 40, (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
const LAND: readonly MapRegion[] = [{ id: 'isle', name: '', kind: 'island', rows: [] }, { id: 'port', name: 'Port Island', kind: 'island', rows: [] },
  { id: 'west', name: 'West', kind: 'region', parentId: 'isle', rows: rows(0, 0, 19, 39) }, { id: 'east', name: 'East', kind: 'region', parentId: 'isle', rows: rows(20, 0, 39, 39) },
  { id: 'camp', name: 'The Camp', kind: 'place', parentId: 'west', rows: rows(4, 4, 11, 11) }, { id: 'quay', name: 'The Quay', kind: 'region', parentId: 'port', rows: rows(60, 0, 79, 39) }];
function walk(regions = LAND) {
  const follower = new RegionWalk(); let now = 1000;
  return { to: (x: number, y: number, water = false) => { now += 250; return follower.step(regions, x, y, () => water ? 'The sea' : undefined, now); }, wait: (ms: number) => { now += ms; } };
}

describe('walking over named land', () => {
  it('knows at once where somebody wakes up, and does not announce it', () => { expect(walk().to(15, 20)).toEqual({ title: 'West', arrival: null }); expect(walk([]).to(15, 20)).toEqual({ arrival: null }); });
  it('names a region a few tiles behind its border, and only once', () => {
    const w = walk(); w.to(18, 20); for (const x of [19, 20, 21, 22]) expect(w.to(x, 20).title, `${x}`).toBe('West'); const there = w.to(23, 20); expect(there).toMatchObject({ title: 'East', arrival: { id: 'east', title: 'East' } }); expect(there.arrival!.above).toBeUndefined();
    const first = there.arrival; for (const x of [22, 20, 18, 16]) w.to(x, 20); expect(w.to(15, 20).title).toBe('West'); for (let x = 16; x < 25; x += 1) w.to(x, 20); expect(w.to(25, 20).title).toBe('East');
    // West was new to the eye, East had only just been read.
    expect(w.to(26, 20).arrival!.id).toBe('west'); expect(first!.id).toBe('east'); w.wait(REGION_QUIET_MS); for (let x = 25; x > 10; x -= 1) w.to(x, 20); expect(w.to(10, 20).arrival!.at).toBeGreaterThan(first!.at + REGION_QUIET_MS);
  });
  it('stays silent when one walks along a border', () => { const w = walk(); w.to(19, 0); for (let y = 1; y < 40; y += 1) expect(w.to(19 + y % 2, y)).toEqual({ title: 'West', arrival: null }); });
  it('says where a place belongs, and gives the region back in silence', () => {
    const w = walk(); w.to(16, 8); for (let x = 15; x > 8; x -= 1) w.to(x, 8); const camp = w.to(8, 8); expect(camp).toMatchObject({ title: 'The Camp', arrival: { title: 'The Camp', above: 'West' } });
    for (let x = 9; x < 16; x += 1) w.to(x, 8); expect(w.to(16, 8)).toEqual({ title: 'West', arrival: camp.arrival });
  });
  it('gets there at once by a jump, and calls the water between two islands the sea', () => {
    const w = walk(); w.to(30, 20); expect(w.to(70, 20)).toMatchObject({ title: 'The Quay', arrival: { above: 'Port Island' } }); for (let x = 69; x > 54; x -= 1) w.to(x, 20, x < 60); expect(w.to(54, 20, true)).toMatchObject({ title: 'The sea', arrival: { id: 'quay' } });
  });
  it('says nothing on land without a name', () => {
    const w = walk(); expect(w.to(50, 20)).toEqual({ arrival: null }); expect(w.to(15, 20).title).toBe('West'); expect(w.to(50, 20).title).toBeUndefined();
  });
  it('arrives on narrow land after some steps', () => { const w = walk([...LAND, { id: 'spit', name: 'The Spit', kind: 'region', parentId: 'isle', rows: rows(40, 10, 59, 11) }]); w.to(38, 10); let title: string | undefined; for (let x = 39; x < 58; x += 1) title = w.to(x, 10).title; expect(title).toBe('The Spit'); });
});

it('names charted water without a painted region and leaves uncharted water blank', () => {
  const walk = new RegionWalk();
  expect(walk.step([], 398, 80, () => 'Home Waters', 1)).toEqual({ title: 'Home Waters', arrival: null });
  expect(walk.step([], 670, 1092, () => undefined, 2)).toEqual({ arrival: null });
  expect(walk.step(LAND, 15, 20, () => 'Home Waters', 3).title).toBe('West');
});
