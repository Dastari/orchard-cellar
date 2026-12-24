import { describe, expect, it } from 'vitest';
import { applyMapDocumentDelta, createMapDocumentDelta, mapDocumentSemanticHash, mergeMapDocuments } from './map-document-delta.js';
import { createLiveIslandMapDocument, normalizeMapDocumentV3, parseMapDocumentV3, serializeMapDocumentV3 } from './map-document-v3.js';
import type { WorldChunkManifest } from './world-chunk.js';
import {
  mapRegionAt, mapRegionContains, mapRegionRows, mapRegionTileCount, mapRegionWarnings, parseMapRegions, settleMapRegions, validateMapRegions, worldChunkMapRegions,
  type MapRegion,
} from './map-regions.js';

const box = (x0: number, y0: number, x1: number, y1: number) => mapRegionRows(20, 20, (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
const ISLAND: MapRegion = { id: 'west', name: 'West Isle', kind: 'island', rows: [] };
const MEADOW: MapRegion = { id: 'meadow', name: 'The Meadow', kind: 'region', parentId: 'west', color: '#88cc44', rows: box(2, 2, 9, 9) };
const WOOD: MapRegion = { id: 'wood', name: 'The Wood', kind: 'region', parentId: 'west', rows: box(10, 2, 15, 9) };
const CAMP: MapRegion = { id: 'camp', name: 'The Camp', kind: 'place', parentId: 'meadow', rows: box(4, 4, 6, 6) };
const ALL = [ISLAND, MEADOW, WOOD, CAMP];

describe('region at a tile', () => {
  it('answers with the smallest name, or with the kind that is asked for', () => {
    expect(mapRegionAt(ALL, 5, 5)?.id).toBe('camp');
    expect(mapRegionAt(ALL, 5.9, 6.99)?.id).toBe('camp');
    expect(mapRegionAt(ALL, 7, 5)?.id).toBe('meadow');
    expect(mapRegionAt(ALL, 5, 5, 'region')?.id).toBe('meadow');
    expect(mapRegionAt(ALL, 5, 5, 'island')?.id).toBe('west');
    expect(mapRegionAt(ALL, 7, 5, 'place')).toBeNull();
    expect([mapRegionAt(ALL, 9, 9)?.id, mapRegionAt(ALL, 10, 9)?.id]).toEqual(['meadow', 'wood']);
    for (const [x, y] of [[0, 0], [16, 5], [5, 10], [-1, 5], [5, 500], [Number.NaN, 5]] as const) {
      expect(mapRegionAt(ALL, x, y)).toBeNull(); expect(mapRegionAt(ALL, x, y, 'island')).toBeNull();
    }
    expect(mapRegionAt([], 5, 5)).toBeNull();
  });
  it('tells whether a tile lies in an island, a region or a place', () => {
    expect(['west', 'meadow', 'camp', 'wood', 'nowhere'].map(id => mapRegionContains(ALL, id, 5, 5))).toEqual([true, true, true, false, false]);
  });
  it('agrees with a plain look at every tile for ragged regions', () => {
    const owner = (x: number, y: number): number => (x * 7 + y * 13 + (x * y) % 5) % 4;
    const regions = [0, 1, 2].map((which): MapRegion => ({ id: `r${which}`, name: `Region ${which}`, kind: 'region', rows: mapRegionRows(20, 20, (x, y) => owner(x, y) === which) }));
    expect(validateMapRegions(regions, 20, 20)).toEqual([]);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) expect(mapRegionAt(regions, x, y)?.id ?? 'r3').toBe(`r${owner(x, y)}`);
    expect(regions.reduce((sum, region) => sum + mapRegionTileCount(region), 0)).toBe(Array.from({ length: 400 }, (_, i) => owner(i % 20, Math.floor(i / 20))).filter(value => value < 3).length);
  });
});

describe('checks', () => {
  it('accepts a full list and sorts it', () => {
    expect(parseMapRegions(ALL, 20, 20).map(({ id }) => id)).toEqual(['camp', 'meadow', 'west', 'wood']);
    expect(parseMapRegions([{ ...ISLAND, name: '' }, MEADOW], 20, 20)).toHaveLength(2);
  });
  it.each<[string, readonly MapRegion[]]>([
    ['duplicate_map_region:wood', [ISLAND, WOOD, { ...WOOD, rows: [] }]],
    ['map_region_overlap:meadow:wood', [ISLAND, MEADOW, { ...WOOD, rows: box(9, 9, 12, 12) }]],
    ['map_region_place_outside_region:camp', [ISLAND, MEADOW, { ...CAMP, rows: box(8, 8, 10, 8) }]],
    ['invalid_map_region_parent:camp', [ISLAND, { ...CAMP, parentId: 'west' }]],
    ['invalid_map_region_parent:wood', [WOOD]],
    ['invalid_map_region_name:meadow', [ISLAND, { ...MEADOW, name: '' }]],
    ['invalid_map_region_name:meadow', [ISLAND, { ...MEADOW, name: ' x' }]],
    ['invalid_map_region_color:meadow', [ISLAND, { ...MEADOW, color: 'red' }]],
    ['map_region_island_has_tiles:west', [{ ...ISLAND, rows: box(1, 1, 1, 1) }]],
    ['invalid_map_region_runs:meadow', [ISLAND, { ...MEADOW, rows: [[1, 2, 20]] }]],
    ['invalid_map_region_runs:meadow', [ISLAND, { ...MEADOW, rows: [[1, 2, 4, 5, 6]] }]],
    ['invalid_map_region_row_order:meadow', [ISLAND, { ...MEADOW, rows: [[2, 2, 4], [1, 2, 4]] }]],
    ['invalid_map_region_rows:meadow', [ISLAND, { ...MEADOW, rows: [[2, 2]] }]],
  ])('refuses %s', (fault, regions) => {
    expect(validateMapRegions(regions, 20, 20)).toEqual([fault]);
    expect(() => parseMapRegions(regions, 20, 20)).toThrow(fault);
  });
  it.each([null, {}, [null], [{}], [{ ...MEADOW, music: 'x' }], [{ ...MEADOW, rows: 'x' }], [{ ...ISLAND, name: 3 }]])('refuses malformed data %#', value => {
    expect(() => parseMapRegions(value, 20, 20)).toThrow(/map_region/u);
  });
  it('only warns about land without a region, an empty region and a name used twice', () => {
    const regions = [ISLAND, MEADOW, { ...WOOD, name: 'The Meadow', rows: [] }];
    expect(validateMapRegions(regions, 20, 20)).toEqual([]);
    expect(mapRegionWarnings(regions, 20, 20, (x, y) => y === 5 && x < 12)).toEqual([
      { code: 'same_name', regionId: 'wood' }, { code: 'empty_region', regionId: 'wood' },
      { code: 'land_without_region', tiles: 4, tileX: 0, tileY: 5 }]);
    expect(mapRegionWarnings([], 20, 20, () => true)).toEqual([]);
  });
});

describe('regions in the map', () => {
  const base = createLiveIslandMapDocument();
  it('leaves a map without regions exactly as it was', () => {
    expect('regions' in base).toBe(false);
    expect(serializeMapDocumentV3({ ...base, regions: [] })).toBe(serializeMapDocumentV3(base));
    expect(mapDocumentSemanticHash({ ...base, regions: [] })).toBe(mapDocumentSemanticHash(base));
  });
  it('travels through text and through a published change, and can be taken away again', () => {
    const map = normalizeMapDocumentV3({ ...base, regions: ALL });
    expect(parseMapDocumentV3(serializeMapDocumentV3(map))).toEqual(map);
    const delta = createMapDocumentDelta(base, map);
    expect(Object.keys(delta.collections!)).toEqual(['regions']);
    expect(parseMapDocumentV3(applyMapDocumentDelta(base, delta)).regions).toEqual(map.regions);
    expect(createMapDocumentDelta(map, { ...map, regions: map.regions!.map(region => region.id === 'wood' ? { ...region, name: 'Old Wood' } : region) }).collections)
      .toEqual({ regions: { wood: { ...WOOD, name: 'Old Wood' } } });
    expect(parseMapDocumentV3(applyMapDocumentDelta(map, createMapDocumentDelta(map, base)))).toEqual(base);
    expect(() => parseMapDocumentV3(JSON.stringify({ ...base, regions: [WOOD] }))).toThrow('invalid_map_region_parent');
  });
  it('is read from a published manifest, the same list every time; an older manifest has none', () => {
    const manifest = (document: unknown) => ({ metadata: { document } }) as unknown as WorldChunkManifest;
    const published = manifest({ id: 'live-island', regions: ALL });
    expect(worldChunkMapRegions(published)).toBe(worldChunkMapRegions(published));
    expect(mapRegionAt(worldChunkMapRegions(published), 5, 5)?.id).toBe('camp');
    for (const document of [undefined, null, [], {}]) expect(worldChunkMapRegions(manifest(document))).toEqual([]);
  });
  it('puts two paintings together: mine keep their tiles, and what was lost is named', () => {
    const start = normalizeMapDocumentV3({ ...base, regions: ALL });
    const change = (id: string, rows: MapRegion['rows']) => ({ ...start, regions: start.regions!.map(region => region.id === id ? { ...region, rows } : region) });
    const mine = change('meadow', box(2, 2, 9, 12)), theirs = change('wood', box(8, 11, 15, 12));
    const { document, clashes } = mergeMapDocuments(start, mine, theirs);
    expect(clashes).toEqual([{ collection: 'regions', key: 'wood' }]);
    expect(mapRegionAt(document.regions!, 9, 11)?.id).toBe('meadow');
    expect(mapRegionAt(document.regions!, 10, 11)?.id).toBe('wood');
    expect(mergeMapDocuments(start, mine, start).clashes).toEqual([]);
  });
  it('drops a place without its region and cuts it to what is left of it', () => {
    expect(settleMapRegions([ISLAND, CAMP], new Set()).map(({ id }) => id)).toEqual(['west']);
    const settled = settleMapRegions([ISLAND, { ...MEADOW, rows: box(2, 2, 5, 9) }, CAMP], new Set(['meadow']));
    expect(settled.find(({ id }) => id === 'camp')!.rows).toEqual(box(4, 4, 5, 6));
    expect(validateMapRegions(settled, 20, 20)).toEqual([]);
  });
});
