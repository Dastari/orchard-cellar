import { mapRegionRows, type MapRegion } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import { chartNames, drawChartNames } from './exploration-map-names.js';

const SIZE = 64, rows = (x0: number, y0: number, x1: number, y1: number) => mapRegionRows(SIZE, SIZE, (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
const LAND: readonly MapRegion[] = [{ id: 'isle', name: 'Isle', kind: 'island', rows: [] }, { id: 'west', name: 'West', kind: 'region', parentId: 'isle', rows: rows(0, 0, 31, 63) }, { id: 'east', name: 'East', kind: 'region', parentId: 'isle', rows: rows(32, 0, 63, 63) }, { id: 'camp', name: 'Camp', kind: 'place', parentId: 'west', rows: rows(4, 4, 9, 9) }];
const seen = (...boxes: readonly (readonly [number, number, number, number])[]) => { const cells = new Uint8Array(SIZE * SIZE); for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y <= y1; y += 1) cells.fill(1, y * SIZE + x0, y * SIZE + x1 + 1); return cells; };

describe('names on the big map', () => {
  it('stand only on land somebody has seen, in the middle of what they know', () => {
    expect(chartNames(LAND, seen(), SIZE)).toEqual([]); expect(chartNames(LAND, seen([0, 40, 1, 41]), SIZE)).toEqual([]);
    expect(chartNames(LAND, seen([10, 40, 19, 49]), SIZE)).toEqual([{ text: 'West', x: 15, y: 44.5, kind: 'region', tiles: 2048 }]); expect(chartNames(LAND, seen([0, 0, 40, 20]), SIZE).map(({ text }) => text)).toEqual(['West', 'East', 'Camp']);
  });
  it('move to ground one knows when the middle is unknown', () => { const [west] = chartNames(LAND, seen([0, 20, 5, 40], [26, 20, 31, 40]), SIZE); expect(west!.x < 6 || west!.x > 26).toBe(true); });
  it('do not lie on each other, and places wait until one looks closer', () => {
    const written: string[] = [], context = { save() {}, restore() {}, strokeText() {}, measureText: (text: string) => ({ width: text.length * 9 }), fillText: vi.fn((text: string) => { written.push(text); }) } as unknown as CanvasRenderingContext2D, names = chartNames(LAND, seen([0, 0, 63, 63]), SIZE);
    drawChartNames(context, names, 0, 0, .5); expect(written).toEqual(['West']); written.length = 0; drawChartNames(context, names, 0, 0, 3); expect(written).toEqual(['West', 'East']); written.length = 0; drawChartNames(context, names, 0, 0, 8); expect(written).toEqual(['West', 'East', 'Camp']);
  });
  it('step above or below the dot of the player', () => {
    const lines: number[] = [], context = { save() {}, restore() {}, strokeText() {}, measureText: () => ({ width: 60 }), fillText: (_text: string, _x: number, y: number) => { lines.push(y); } } as unknown as CanvasRenderingContext2D, name = { text: 'West', x: 20, y: 20, kind: 'region' as const, tiles: 1 };
    for (const player of [undefined, { x: 20, y: 20 }, { x: 24, y: 19 }, { x: 60, y: 20 }]) drawChartNames(context, [name], 0, 0, 4, player);
    expect(lines).toEqual([80, 60.5, 95.5, 80]);
  });
});
