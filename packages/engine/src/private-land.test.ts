import { createEmptyMapDocument, mapRegionRows, migrateMapDocumentV2, normalizeMapDocumentV3, type MapDeck, type MapDocumentV3, type MapRegion } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { privateLandWithoutWayOut } from './private-land.js';

const SIZE = 24, box = (x0: number, y0: number, x1: number, y1: number) => mapRegionRows(SIZE, SIZE, (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
const yard: MapRegion = { id: 'yard', name: 'the yard', kind: 'private', color: '#f2c14e', rows: box(6, 6, 14, 14) };
/** A meadow with a pit or a hill in it, without stairs. */
function land(uneven: (x: number, y: number) => boolean, by = -1, region: MapRegion = yard): MapDocumentV3 {
  const cells: Record<string, { readonly elevation: number }> = {}; for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) if (uneven(x, y)) cells[`${x},${y}`] = { elevation: 1 + by };
  return normalizeMapDocumentV3({ ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'yard', title: 'Yard', width: SIZE, height: SIZE })), baseBiome: 'plains', baseElevation: 1, cells, regions: [region] });
}
const middle = (x: number, y: number): boolean => x >= 8 && x <= 12 && y >= 8 && y <= 12;
describe('a private place of the land', () => {
  it('is good when one can walk out of every corner of it', () => expect(privateLandWithoutWayOut(land(() => false), yard)).toEqual([]));
  it('is no good with a pit in it from which nobody gets out', () => {
    const caught = privateLandWithoutWayOut(land(middle), yard); expect(caught.length).toBeGreaterThan(4); for (const { tileX, tileY } of caught) expect(middle(tileX, tileY), `${tileX},${tileY}`).toBe(true);
  });
  it('is good with a hill at its edge, for one can climb down', () => expect(privateLandWithoutWayOut(land((x, y) => x >= 8 && x <= 12 && y >= 11 && y <= 14, 1), yard)).toEqual([]));
  it('is no good when its only way out is its own hole', () => {
    const pit = (region: MapRegion) => privateLandWithoutWayOut(land(middle, -1, region), region), ring: MapRegion = { ...yard, rows: mapRegionRows(SIZE, SIZE, (x, y) => middle(x, y) && !(x >= 9 && x <= 11 && y >= 9 && y <= 11)) };
    const caught = pit(ring); expect(caught.length).toBeGreaterThan(4); for (const { tileX, tileY } of caught) expect(ring.rows.some(([y, ...spans]) => y === tileY && spans.some((from, at) => at % 2 === 0 && tileX >= from && tileX <= spans[at + 1]!))).toBe(true);
    // The same ring on open ground.
    expect(privateLandWithoutWayOut(land(() => false, -1, ring), ring)).toEqual([]);
  });
  it('is good in two pieces, and with a corner one tile wide', () => {
    const odd: MapRegion = { ...yard, rows: mapRegionRows(SIZE, SIZE, (x, y) => (x === 6 && y >= 6 && y <= 12) || (y === 12 && x >= 6 && x <= 10) || (x >= 14 && x <= 16 && y >= 5 && y <= 6)) }; expect(privateLandWithoutWayOut(land(() => false, -1, odd), odd)).toEqual([]);
  });
});
describe('a private place on a deck', () => {
  /** Over an open way, with whatever leads down from it. */
  const over = (ends: MapDeck['ends'], region: MapRegion, more: readonly MapDeck[] = [], uneven: (x: number, y: number) => boolean = () => false): MapDocumentV3 => normalizeMapDocumentV3({ ...land(uneven, -1, region), decks: [{ id: 'walk', tileX: 8, tileY: 8, height: 4, rows: ['......', '......'], ends }, ...more] });
  const walk: MapRegion = { ...yard, id: 'walk', deck: true, rows: box(10, 8, 13, 9) }, caught = (ends: MapDeck['ends'], region = walk, more: readonly MapDeck[] = []) => privateLandWithoutWayOut(over(ends, region, more), region);
  const stairs = { tileX: 8, tileY: 8, side: 'w', way: 'stairs' } as const, door = { tileX: 13, tileY: 9, side: 'e', way: 'door' } as const;
  it('is good with stairs, a ladder or a door somewhere on that deck, and no good without', () => {
    expect(caught([stairs])).toEqual([]); expect(caught([{ ...stairs, way: 'ladder' }])).toEqual([]); expect(caught([door])).toEqual([]);
    expect(caught([])).toHaveLength(8); expect(caught([])[0]).toEqual({ tileX: 10, tileY: 8 });
  });
  it('is good in a ring round a hole, and in two pieces at the two ends', () => {
    const ring: MapRegion = { ...walk, rows: mapRegionRows(SIZE, SIZE, (x, y) => x >= 8 && x <= 13 && y >= 8 && y <= 9 && x !== 10) }; expect(caught([stairs], ring)).toEqual([]); expect(caught([], ring)).toHaveLength(10);
  });
  it('leaves the ground below to itself, and the ground leaves the deck to itself', () => {
    const below: MapRegion = { ...yard, rows: box(9, 7, 12, 10) }, one = over([], below); expect(privateLandWithoutWayOut(one, below)).toEqual([]);
    const pit = over([stairs], below, [], (x, y) => x >= 9 && x <= 12 && y >= 8 && y <= 10); expect(privateLandWithoutWayOut(pit, below).length).toBeGreaterThan(4);
  });
});
