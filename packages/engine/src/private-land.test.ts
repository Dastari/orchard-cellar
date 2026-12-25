import { createEmptyMapDocument, mapRegionRows, migrateMapDocumentV2, normalizeMapDocumentV3, type MapDocumentV3, type MapRegion } from '@orchard/sim';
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
  it('leaves decks to the decks', () => expect(privateLandWithoutWayOut(land(() => false), { ...yard, deck: true })).toEqual([]));
});
