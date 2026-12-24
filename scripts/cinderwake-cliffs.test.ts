import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyMapDocumentDelta, createMapDocumentDelta, mapDocumentSemanticHash, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { ash } from './cinderwake-geology-art.js';
import { sheetFrames } from './cinderwake/cliff-art.js';
import { inIsland, ISLAND, key, PAVING, readCinderGround } from './cinderwake/ground.js';
import { type CinderMend, mendCinderwake } from './cinderwake/mend.js';
import { type CinderFaultKind, cliffSheet, openCliffFrames, surveyCinderwake } from './cinderwake/survey.js';
import { parseOptions } from './willowharbour-village/publish.js';

/** The island as it was live on 2026-12-23, cut out of the map of that day (revision 16). */
const before = parseMapDocumentV3(gunzipSync(readFileSync(new URL('./cinderwake/before.json.gz', import.meta.url))).toString());
const ART = ['tile_cf_cinder_escarpment', 'tile_cf_cinder_geology', PAVING].map((name, i) => ({ assetId: i + 1, name })), sheet = cliffSheet();
const kinds = (map: MapDocumentV3): CinderFaultKind[] => [...new Set(surveyCinderwake(map, sheet).map(({ kind }) => kind))];
let mend: CinderMend; beforeAll(() => { mend = mendCinderwake(before, ART, 'art'); }, 120_000);

describe('the cliffs of Cinderwake', () => {
  it('had every kind of fault that the eye found, and has none now', () => {
    expect(kinds(before)).toEqual(['rim_covered', 'coast_without_edge', 'coast_wall_crowned', 'coast_wall_missing', 'coast_tooth', 'wall_on_flat_ground', 'lava_too_thin', 'gap_in_lava_too_thin', 'lava_picture_missing', 'lava_seam', 'fall_off_river', 'river_off_bridge', 'road_into_rail', 'kerb_loose', 'stairs_covered', 'sea_over_land', 'sea_faded_twice', 'sea_hole']);
    expect(surveyMapDocument(before, ISLAND)).toHaveLength(13);
    expect(surveyCinderwake(mend.document, sheet)).toEqual([]);
    expect(surveyMapDocument(mend.document, ISLAND)).toEqual([]);
  }, 120_000);

  it('knows the faults of a careless mend, too', () => {
    const { document } = mend, id = (prefix: string, x: number, y: number) => document.objects.find(object => object.id.startsWith(prefix) && object.tileX === x && object.tileY === y)!;
    const road = document.cells['691,170']!, open = document.cells['660,160']!, wall = id('summit-wall-', 718, 226), surf = id('summit-surf-', 713, 228);
    const careless = { ...document, objects: [...document.objects.filter(object => object !== wall), { ...surf, id: 'summit-surf-x', tileX: 700, tileY: 63 }], // Behind the high north coast.
      cells: { ...document.cells, '691,170': { ...road, biome: 'lava' as const, collision: 'force_block' as const, collisionReason: 'lava' as const }, '660,160': { ...open, collision: 'force_block' as const } } };
    expect(kinds(careless)).toEqual(expect.arrayContaining(['coast_wall_missing', 'lava_under_road', 'sea_over_land', 'feet_stopped']));
  }, 120_000);

  it('changes the island alone, and what stands on it keeps its place', () => {
    const { document } = mend, outside = (map: MapDocumentV3) => ({ cells: Object.entries(map.cells).filter(([at]) => !inIsland(...at.split(',').map(Number) as [number, number])), objects: map.objects.filter(({ tileX, tileY }) => !inIsland(tileX, tileY)) });
    expect(outside(document)).toEqual(outside(before)); expect(document.transitions).toEqual(before.transitions);
    const things = (map: MapDocumentV3) => map.objects.filter(({ id, layer }) => !id.startsWith('summit-') || layer !== 'ground'), after = new Map(things(document).map(object => [object.id, object]));
    const moved = things(before).filter(object => { const now = after.get(object.id); return now === undefined || now.tileX !== object.tileX || now.tileY !== object.tileY; });
    expect(moved).toHaveLength(mend.gone.length + 6 + 2 + 1); // The posts and two torches of the middle bridge, and the fall below it.
    expect(mend.gone).toHaveLength(6); expect(moved.every(({ id }) => id.startsWith('summit-'))).toBe(true);
  }, 60_000);

  it('keeps lava away from whoever stands in its way', () => {
    const [x, y] = mend.molten[200]!.split(',').map(Number) as [number, number], around = mendCinderwake(before, ART, 'art', new Set([key(x, y)]));
    expect(readCinderGround(mend.document).kind(x, y)).toBe('lava'); expect(readCinderGround(around.document).kind(x, y)).toBe('ash');
  }, 60_000);

  it('goes there and back again by the rules of the ground, and only once', () => {
    expect(terrainPlacementRefusal(before, mend.document)).toBeNull(); expect(terrainPlacementRefusal(mend.document, before)).toBeNull();
    const back = applyMapDocumentDelta(mend.document, createMapDocumentDelta(mend.document, before)); expect(mapDocumentSemanticHash(parseMapDocumentV3(back))).toBe(mapDocumentSemanticHash(before));
    expect(() => mendCinderwake(mend.document, ART, 'art')).toThrow('already mended');
  }, 60_000);

  it('draws walls that close by themselves, from the program that is checked in', () => {
    expect(sheet.frames.base).toEqual(sheetFrames()); expect(openCliffFrames(sheet)).toEqual(new Set());
    expect(sheet.frames.base[31]).toEqual(Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (__, x) => ash(x, y, false)).join('')));
    // The old wall had a black edge with a gap at both ends, which is what the eye saw at every step.
    const gap = sheet.frames.base.map((frame, i) => i === 9 ? frame.map(row => `.${row.slice(1)}`) : frame); expect(openCliffFrames({ frames: { base: gap } })).toEqual(new Set([9]));
  });

  it('is published by its own word', () => {
    const words = ['out', '--host', 'http://127.0.0.1:38461', '--database', 'orchard-test', '--token-file', '/private/token', '--change'];
    for (const change of ['cinderwake', 'cinder-gate', 'cinder-woods']) expect(parseOptions([...words, change])).toMatchObject({ change, mode: 'publish' }); expect(() => parseOptions([...words, 'toString'])).toThrow('unknown change');
  });
});

it('draws every tile of the cliffs whole, and the sheet is what the program draws', () => {
  const frames = sheetFrames(), sheet = JSON.parse(readFileSync(new URL('../packages/assets/tiles/tile_cf_cinder_escarpment.tile.json', import.meta.url), 'utf8')) as { frames: { base: string[][] }; sourcePalette: Record<string, string> };
  expect(frames.flatMap((frame, i) => frame.length === 16 && frame.every(row => row.length === 16) ? [] : [i])).toEqual([]);
  expect(sheet.frames.base).toEqual(frames);
  expect(Object.keys(sheet.sourcePalette).sort()).toEqual([...new Set(frames.flat().join('').replaceAll('.', ''))].sort());
});
