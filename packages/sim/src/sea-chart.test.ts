import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { drawStream, seaKnown, STREAM_PARTS, STREAM_SAILED, streamDrawn, streamMark, streamPart, streamSailed, waterPiece, waterSeen, type SeaMark } from './sea-chart.js';
import { buildSeaStreams, seaOf } from './sea-streams.js';
import { TILE_SIZE_FIXED } from './state.js';

const tile = (x: number, y: number) => ({ x: x * TILE_SIZE_FIXED, y: y * TILE_SIZE_FIXED });
const line = (points: readonly (readonly [number, number])[]) => buildSeaStreams([{ id: 'way', name: 'Way', open: true, halfWidth: 8, gain: 300, line: points }])[0]!;

describe('what a sailor knows of the sea', () => {
  it('knows the water round every place the boat has been, also north and west of the map', () => {
    for (const [x, y] of [[100, 100], [-3, -130]] as const) {
      const known = seaKnown({ streams: [] }, waterSeen(waterPiece(tile(x, y))));
      expect([known.water(x, y), known.water(x + 8, y), known.water(x, y - 8), known.water(x + 24, y), known.water(x, y + 24)]).toEqual([true, true, true, false, false]);
      expect(known.bounds!.left).toBeLessThanOrEqual(x); expect(known.bounds!.bottom).toBeGreaterThan(y);
    }
  });
  it('keeps a square of 64 by 64 tiles in one row, and a second visit adds nothing', () => {
    const marks = new Map<string, bigint>();
    for (let x = 0; x < 64; x += 1) for (const { mark, bits } of waterSeen(waterPiece(tile(x, 32)))) marks.set(mark, (marks.get(mark) ?? 0n) | bits);
    expect([...marks.keys()].sort()).toEqual(['water:-1:0', 'water:0:0', 'water:1:0']);
    for (const { mark, bits } of waterSeen(waterPiece(tile(20, 32)))) expect((marks.get(mark)! | bits) === marks.get(mark)).toBe(true);
    for (const bits of marks.values()) expect(bits >= 0n && bits < 1n << 64n).toBe(true);
  });
  it('counts the parts of a stream along its length, whatever its corners', () => {
    const bent = line([[0, 0], [90, 0], [90, 30]]);
    expect(streamPart(bent, tile(0, 3))).toBe(0); expect(streamPart(bent, tile(55, -5))).toBe(5); expect(streamPart(bent, tile(95, 30))).toBe(STREAM_PARTS - 1);
    let bits = 0n;
    for (let x = 0; x <= 90; x += 1) bits |= 1n << BigInt(streamPart(bent, tile(x, 0)));
    expect(streamSailed(bits)).toBe(false);
    for (let y = 0; y <= 30; y += 1) bits |= 1n << BigInt(streamPart(bent, tile(90, y)));
    expect([streamSailed(bits), streamDrawn(bits), streamDrawn(drawStream(bits)), bits]).toEqual([true, false, true, STREAM_SAILED]);
  });
  it('shows the printed streams on every chart, the others once they are drawn', () => {
    const sea = seaOf(bootstrapContentRegistry(), 0)!, names = (marks: readonly SeaMark[]) => seaKnown(sea, marks).streams.map(({ id }) => id);
    expect(names([])).toEqual(['harbour_road']);
    expect(names([{ mark: streamMark('north_road'), bits: STREAM_SAILED }])).toEqual(['harbour_road']);
    expect(names([{ mark: streamMark('north_road'), bits: drawStream(STREAM_SAILED) }])).toEqual(['harbour_road', 'north_road']);
  });
});
