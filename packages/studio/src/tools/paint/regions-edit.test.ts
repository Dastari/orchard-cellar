import { createEmptyMapDocument, mapPrivateRegionAt, mapRegionAt, mapRegionRows, mapRegionTileCount, migrateMapDocumentV2, normalizeMapDocumentV3, validateMapRegions, type MapDocumentV3, type MapRegion } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { eraseRegions, mergeRegions, paintRegion, regionFill, regionId, regionMiddle, regionNameFault, regionOwners, regionParent, regionsOf, regionTree, removeRegion } from './regions-edit.js';

const SIZE = 24, rows = (x0: number, y0: number, x1: number, y1: number) => mapRegionRows(SIZE, SIZE, (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
const tiles = (x0: number, y0: number, x1: number, y1: number) => new Set(rows(x0, y0, x1, y1).flatMap(([y, from, to]) => Array.from({ length: to! - from! + 1 }, (_, i) => y! * SIZE + from! + i)));
const REGIONS: readonly MapRegion[] = [{ id: 'isle', name: 'Isle', kind: 'island', rows: [] }, { id: 'east', name: 'East', kind: 'region', parentId: 'isle', rows: rows(10, 2, 17, 9) },
  { id: 'west', name: 'West', kind: 'region', parentId: 'isle', rows: rows(2, 2, 9, 9) }, { id: 'camp', name: 'Camp', kind: 'place', parentId: 'west', rows: rows(6, 4, 8, 6) }];
const map = (regions: readonly MapRegion[] = REGIONS, cells: MapDocumentV3['cells'] = {}): MapDocumentV3 => normalizeMapDocumentV3({ ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'regions', title: 'Regions', width: SIZE, height: SIZE })), regions, cells });
const at = (regions: readonly MapRegion[], x: number, y: number) => mapRegionAt(regions, x, y)?.id ?? null;
const good = (regions: readonly MapRegion[]) => { expect(validateMapRegions(regions, SIZE, SIZE)).toEqual([]); return regions; };

describe('painting the names of the land', () => {
  it('gives tiles to a region, takes them from its neighbour and cuts the place that stood there', () => {
    const after = good(paintRegion(map(), 'east', tiles(7, 2, 9, 9)));
    expect([at(after, 6, 5), at(after, 7, 5), at(after, 5, 5)]).toEqual(['camp', 'east', 'west']); expect(after.find(({ id }) => id === 'camp')!.rows).toEqual(rows(6, 4, 6, 6));
    const document = map(); expect(paintRegion(document, 'east', tiles(12, 4, 13, 5))).toBe(regionsOf(document)); expect(paintRegion(document, 'isle', tiles(0, 0, 1, 1))).toBe(regionsOf(document));
  });
  it('keeps a place inside its region', () => { const after = good(paintRegion(map(), 'camp', tiles(8, 4, 12, 4))); expect([at(after, 9, 4), at(after, 10, 4)]).toEqual(['camp', 'east']); });
  it('erases a region with what lies in it, or only the place', () => {
    const land = good(eraseRegions(map(), 'region', tiles(6, 4, 6, 6))); expect(at(land, 6, 5)).toBeNull(); expect(at(land, 7, 5)).toBe('camp');
    expect(at(good(eraseRegions(map(), 'place', tiles(6, 4, 6, 6))), 6, 5)).toBe('west'); const document = map(); expect(eraseRegions(document, 'region', tiles(20, 20, 21, 21))).toBe(regionsOf(document));
  });
  it('fills up to water, a cliff or another region', () => {
    const cells: Record<string, MapDocumentV3['cells'][string]> = {}; for (let y = 0; y < SIZE; y += 1) { cells[`12,${y}`] = { biome: 'freshwater', surface: 'water' }; for (let x = 0; x < SIZE; x += 1) if (y > 15) cells[`${x},${y}`] = { ...cells[`${x},${y}`], elevation: 1 }; }
    const document = map([{ id: 'west', name: 'West', kind: 'region', rows: rows(0, 0, 3, 23) }], cells), found = regionFill(document, { tileX: 6, tileY: 5 }, 'region')!;
    expect(found).toEqual(tiles(4, 0, 11, 15)); expect(regionFill(document, { tileX: 12, tileY: 5 }, 'region')).toEqual(tiles(12, 0, 12, 15));
  });
});
describe('private areas', () => {
  const with2 = [...REGIONS, { id: 'yard', name: 'Yard', kind: 'private' as const, rows: [] }, { id: 'wall', name: 'Wall', kind: 'private' as const, deck: true as const, rows: [] }, { id: 'store', name: 'Store', kind: 'private' as const, rows: rows(8, 4, 9, 4) }];
  it('lie over regions and places and take nothing from them, on the ground and on a deck at the same spot', () => {
    let next = good(paintRegion(map(with2), 'yard', tiles(6, 4, 8, 6))); next = good(paintRegion(map(next), 'wall', tiles(6, 4, 8, 6)));
    expect([at(next, 6, 5), mapPrivateRegionAt(next, 6, 5)?.id, mapPrivateRegionAt(next, 6, 5, true)?.id]).toEqual(['camp', 'yard', 'wall']); expect([mapPrivateRegionAt(next, 8, 4)?.id, mapPrivateRegionAt(next, 9, 4)?.id]).toEqual(['yard', 'store']);
    const bare = good(eraseRegions(map(next), 'raised', tiles(0, 0, 23, 23))); expect([mapPrivateRegionAt(bare, 6, 5, true), mapPrivateRegionAt(bare, 6, 5)?.id, at(bare, 6, 5)]).toEqual([null, 'yard', 'camp']);
  });
  it('join only on the same level, and stand at the end of the list', () => {
    const document = map(with2); expect(mergeRegions(document, 'yard', 'wall')).toBe(regionsOf(document)); expect(mapRegionTileCount(good(mergeRegions(document, 'yard', 'store')).find(({ id }) => id === 'yard')!)).toBe(2);
    expect(regionTree(with2).slice(-3).map(({ region }) => region.id)).toEqual(['store', 'wall', 'yard']); expect(regionParent(REGIONS, REGIONS[2], 'private')).toBeUndefined();
  });
});
describe('the list of names', () => {
  it('makes an id once, and says why a name does not do', () => {
    expect([regionId(REGIONS, "The Giants' Wood"), regionId(REGIONS, 'West'), regionId(REGIONS, '***')]).toEqual(['the-giants-wood', 'west-2', 'region']);
    expect(regionNameFault(REGIONS, 'west')).toMatch(/already/u); expect(regionNameFault(REGIONS, 'west', 'west')).toBeNull(); expect(regionNameFault(REGIONS, '')).toMatch(/needs/u); expect(regionNameFault(REGIONS, 'x'.repeat(60))).toMatch(/letters/u);
  });
  it('knows where a new one belongs', () => {
    const [isle, , west, camp] = REGIONS; expect([regionParent(REGIONS, isle, 'region'), regionParent(REGIONS, west, 'region'), regionParent(REGIONS, camp, 'region'), regionParent(REGIONS, camp, 'place'), regionParent(REGIONS, isle, 'place'), regionParent(REGIONS, undefined, 'region')]).toEqual(['isle', 'isle', 'isle', 'west', undefined, undefined]);
  });
  it('merges two regions with their places, and drops a region with its places', () => {
    const one = good(mergeRegions(map(), 'east', 'west')); expect(one.map(({ id }) => id).sort()).toEqual(['camp', 'east', 'isle']); expect(one.find(({ id }) => id === 'camp')!.parentId).toBe('east'); expect(mapRegionTileCount(one.find(({ id }) => id === 'east')!)).toBe(128);
    const document = map(); expect(mergeRegions(document, 'east', 'camp')).toBe(regionsOf(document)); expect(good(removeRegion(REGIONS, 'west')).map(({ id }) => id)).toEqual(['isle', 'east']); expect(good(removeRegion(REGIONS, 'isle')).every(({ parentId }) => parentId !== 'isle')).toBe(true);
  });
  it('reads as islands, regions and places, and puts a name in the middle', () => {
    expect(regionTree(REGIONS).map(({ region, depth }) => `${depth}${region.id}`)).toEqual(['0isle', '1east', '1west', '2camp']); expect(regionMiddle({ rows: rows(2, 2, 8, 8) })).toEqual({ tileX: 5, tileY: 5 }); expect(regionMiddle({ rows: [] })).toBeNull();
    const { region, place } = regionOwners(map()); expect([region[5 * SIZE + 7], place[5 * SIZE + 7], region[0]]).toEqual([4, 1, 0].map((_, i) => i === 2 ? 0 : i === 0 ? regionsOf(map()).findIndex(({ id }) => id === 'west') + 1 : regionsOf(map()).findIndex(({ id }) => id === 'camp') + 1));
  });
});
