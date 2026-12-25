import { describe, expect, it } from 'vitest';
import items from '../../assets/content/items.json' with { type: 'json' };
import recipes from '../../assets/content/recipes.json' with { type: 'json' };
import shops from '../../assets/content/shops.json' with { type: 'json' };
import { bootstrapContentRegistry } from '@orchard/sim';
import { drawStream, seaKnown, STREAM_SAILED, streamMark, waterPiece, waterSeen, type SeaMark } from '@orchard/sim/sea-chart';
import { seaOf } from '@orchard/sim/sea-streams';
import { chartSheet, chartSight } from './sea-chart.js';
import { SeaChartNews } from './sea-chart-news.js';
import { chartFrame, chartPlace, LAND_SEEN, NOT_SEEN, paintSeaChart, streamNamePlace, WATER_SEEN } from './sea-chart-sheet.js';

const sea = seaOf(bootstrapContentRegistry(), 0)!, water = waterSeen(waterPiece({ x: 240 * 256, y: 400 * 256 }));
const north = (bits: bigint): SeaMark => ({ mark: streamMark('north_road'), bits });

describe('the Sea Chart', () => {
  it('is made at the workbench from a compass, ink and parchment, or bought at the village store', () => {
    expect(items.find(({ id }) => id === 'item:sea_chart')?.maxStack).toBe(1);
    expect(recipes.find(({ id }) => id === 'recipe:sea_chart')).toMatchObject({ stationRequirement: { objectTag: 'station.workbench' }, pattern: [['item:compass', 'item:ink'], ['item:parchment', 'item:parchment']] });
    expect(shops.find(({ id }) => id === 'shop:willow_storekeeper')?.offers).toContainEqual({ item: 'item:sea_chart' });
  });
  it('has the whole of the known sea on the sheet, on a phone and on a wide screen', () => {
    for (const [width, height, density] of [[1170, 2400, 3], [2400, 1080, 3], [1280, 720, 1], [2560, 1440, 1], [3840, 2160, 2]] as const) {
      const { pixel, letter, x, y, columns, rows } = chartSheet(width, height, density), known = seaKnown(sea, [...water, north(drawStream(0n))]), frame = chartFrame(columns, rows, known, { x: 200, y: 400 }, null);
      expect(x).toBeGreaterThanOrEqual(0); expect(x + columns * pixel).toBeLessThanOrEqual(width); expect(y).toBeGreaterThan(0); expect(y + rows * pixel).toBeLessThanOrEqual(height - 60 * density);
      expect(letter / density).toBeGreaterThanOrEqual(1);
      for (const stream of known.streams) for (const [tileX, tileY] of stream.line) {
        const [px, py] = chartPlace(frame, tileX, tileY); expect(px > 16 && py > 16 && px < columns - 16 && py < rows - 16).toBe(true);
      }
      for (const stream of known.streams) { const [px, py] = streamNamePlace(stream, frame); expect(px > 16 && py > 16 && px < columns - 16 && py < rows - 16).toBe(true); }
    }
  });
  it('paints water one has sailed and land one has seen, and leaves the rest bare', () => {
    const known = seaKnown(sea, water), frame = chartFrame(300, 300, known, null, null), at = (data: Uint8ClampedArray, tileX: number, tileY: number) => { const [x, y] = chartPlace(frame, tileX, tileY); return [...data.slice((Math.round(y) * 300 + Math.round(x)) * 4, (Math.round(y) * 300 + Math.round(x)) * 4 + 3)] as [number, number, number]; };
    const data = paintSeaChart(frame, { ...known, seen: (x) => x < 232 && x > 222 ? LAND_SEEN : NOT_SEEN });
    const blue = ([r, , b]: [number, number, number]) => b > r;
    expect(blue(at(data, 232 + 2, 404))).toBe(true); expect(blue(at(data, 227, 404))).toBe(false); expect(blue(at(data, 330, 500))).toBe(false);
  });
  it('looks closer round a place, with the same place in the middle', () => {
    const known = seaKnown(sea, water), whole = chartFrame(300, 300, known, null, null), close = chartFrame(300, 300, known, null, { x: 240, y: 330 });
    expect(close.tiles).toBeLessThan(whole.tiles); expect(chartPlace(close, 240, 330).map(Math.round)).toEqual([150, 150]);
  });
  it('reads the memory of the round map, and nothing beyond its edges', () => {
    const cells = new Uint8Array(4); cells[1] = 1; cells[2] = 5;
    const seen = chartSight({ cells, width: 2, height: 2 }, new Set([1]));
    expect([seen(0, 0), seen(1, 0), seen(0, 1), seen(-1, 0), seen(0, -40), seen(2, 0)]).toEqual([NOT_SEEN, WATER_SEEN, LAND_SEEN, NOT_SEEN, NOT_SEEN, NOT_SEEN]);
  });
});

describe('news about the chart', () => {
  it('tells of a stream sailed and of a stream drawn, once, and not what was known before', () => {
    const news = new SeaChartNews(), tell = (marks: readonly SeaMark[], who: string | null = 'me') => news.tell(who, marks, sea, true);
    expect(tell([north(3n)])).toBeNull(); expect(tell([north(7n)])).toBeNull();
    expect(tell([north(STREAM_SAILED)])).toBe('You have sailed the whole North Road. With ink and parchment aboard you can draw it');
    // While a row is replaced it is away for a moment.
    expect(tell([])).toBeNull(); expect(tell([north(STREAM_SAILED)])).toBeNull();
    expect(tell([north(drawStream(STREAM_SAILED))])).toBe('You draw the North Road. It is on your Sea Chart now');
    expect(tell([north(drawStream(STREAM_SAILED))])).toBeNull(); expect(tell([north(drawStream(STREAM_SAILED))], 'another')).toBeNull();
  });
});
