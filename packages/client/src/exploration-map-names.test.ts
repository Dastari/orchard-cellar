import { mapRegionRows, type MapRegion } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { chartNames } from './exploration-map-names.js';

const SIZE = 64, rows = (x0: number, y0: number, x1: number, y1: number) => mapRegionRows(SIZE, SIZE, (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
const LAND: readonly MapRegion[] = [{ id: 'isle', name: 'Isle', kind: 'island', rows: [] }, { id: 'west', name: 'West', kind: 'region', parentId: 'isle', rows: rows(0, 0, 31, 63) }, { id: 'east', name: 'East', kind: 'region', parentId: 'isle', rows: rows(32, 0, 63, 63) }, { id: 'camp', name: 'Camp', kind: 'place', parentId: 'west', rows: rows(4, 4, 9, 9) }];
const seen = (...boxes: readonly (readonly [number, number, number, number])[]) => { const cells = new Uint8Array(SIZE * SIZE); for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y <= y1; y += 1) cells.fill(1, y * SIZE + x0, y * SIZE + x1 + 1); return cells; };

describe('names on the big map', () => {
  it('stand only on land somebody has seen, in the middle of what they know', () => {
    expect(chartNames(LAND, seen(), SIZE)).toEqual([]); expect(chartNames(LAND, seen([0, 40, 1, 41]), SIZE)).toEqual([]);
    expect(chartNames(LAND, seen([10, 40, 19, 49]), SIZE)).toEqual([{ text: 'West', x: 15, y: 44.5, kind: 'region', tiles: 2048 }]); expect(chartNames(LAND, seen([0, 0, 40, 20]), SIZE).map(({ text }) => text)).toEqual(['West', 'East', 'Camp']);
  });
  it('move to ground one knows when the middle is unknown', () => { const [west] = chartNames(LAND, seen([0, 20, 5, 40], [26, 20, 31, 40]), SIZE); expect(west!.x < 6 || west!.x > 26).toBe(true); });
});
