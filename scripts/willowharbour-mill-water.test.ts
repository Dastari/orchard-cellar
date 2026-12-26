import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, mapDocumentSemanticHash, mapObjectCollisionCells, parseMapDocumentV3,
  resolvedMapBiomeAt, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type MapDocumentV3,
} from '../packages/sim/src/index.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { VILLAGE_SAW } from '../packages/engine/src/village-saw.js';
import { RELEASE_STEPS } from './release-map/steps.js';
import { buildMillWater, MILL_BANK, MILL_WATER, WHEEL } from './willowharbour-village/mill-water.js';
import { CHANGES } from './willowharbour-village/publish.js';

const landmarks = activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID), parse = (value: unknown): MapDocumentV3 => parseMapDocumentV3(JSON.stringify(value), landmarks);
/** The yard of the sawmill as the village was drawn, on an empty piece of the live island. */
const yard = ((): MapDocumentV3 => {
  const near = (x: number, y: number) => x >= 128 && x <= 158 && y >= 382 && y <= 408;
  const { cells, prefabs, objects } = JSON.parse(gunzipSync(readFileSync(new URL('./willowharbour-village/island.json.gz', import.meta.url))).toString()) as Pick<MapDocumentV3, 'cells' | 'prefabs' | 'objects'>;
  const map = parse(createLiveIslandMapDocument()), known = new Set(map.prefabs.map(({ id }) => id)), drawn = new Set([...known, ...prefabs.map(({ id }) => id)]);
  // Pieces that the island had before the village was drawn are not in the file.
  const here = objects.filter(({ tileX, tileY, prefabId }) => near(tileX, tileY) && drawn.has(prefabId)), used = new Set(here.map(({ prefabId }) => prefabId));
  const ground = Object.fromEntries(Object.entries(cells).filter(([tile]) => { const [x, y] = tile.split(',').map(Number); return near(x!, y!); }));
  return parse({ ...map, cells: { ...map.cells, ...ground }, prefabs: [...map.prefabs, ...prefabs.filter(({ id }) => used.has(id) && !known.has(id))], objects: [...map.objects.filter(({ tileX, tileY }) => !near(tileX, tileY)), ...here] });
})();
const river = (map: MapDocumentV3, x: number, y: number): boolean => resolvedMapBiomeAt(map, x, y) === 'freshwater';
/** The tiles under and right below the paddles: the western of the two tiles of the wheel, and what its picture hangs over. */
const under: readonly (readonly [number, number])[] = [[141, 393], [141, 394], [141, 395]];

describe('the wheel of the village sawmill (BUG-263)', () => {
  const target = parse(buildMillWater(yard));
  it('hangs in the river from its foot down, where grass was below the paddles', () => {
    expect(target.objects.find(({ id }) => id === WHEEL.id)).toMatchObject({ tileX: WHEEL.at[0], tileY: WHEEL.at[1] });
    expect(under.map(([x, y]) => river(yard, x, y))).toEqual([true, false, false]); expect(under.map(([x, y]) => river(target, x, y))).toEqual([true, true, true]);
  });

  it('leaves a bank in one straight line, and nothing else of the map is touched', () => {
    // The water ends at the same column in every row of the yard.
    expect(Array.from({ length: 11 }, (_, row) => { let x = 138; while (river(target, x + 1, 390 + row)) x += 1; return x; })).toEqual(Array(11).fill(141));
    expect(Object.keys(target.cells).filter(tile => JSON.stringify(target.cells[tile]) !== JSON.stringify(yard.cells[tile]))).toEqual([...MILL_WATER, ...MILL_BANK].map(([x, y]) => `${x},${y}`));
    expect(target.objects).toEqual(yard.objects);
    // The grass between the river and the yard is as wide there as it was, so it has all its edges.
    const faults = (map: MapDocumentV3) => surveyMapDocument(map, { minX: 130, minY: 384, maxX: 156, maxY: 404 }).flatMap(({ kind, tiles }) => tiles.map(tile => `${kind} ${tile.join(',')}`)), before = new Set(faults(yard));
    expect(faults(target).filter(fault => !before.has(fault))).toEqual([]);
  });

  it('shuts nobody\'s way: the bank beside it and the place at the saw stay open', () => {
    const { walk } = createIslandWalker(target), { tileX, tileY } = VILLAGE_SAW.workplace;
    const reach = new Set([`${tileX},${tileY}`]); for (const tile of reach) { const [x, y] = tile.split(',').map(Number) as [number, number]; for (const [a, b] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) if (x + a >= 128 && x + a <= 158 && y + b >= 382 && y + b <= 408 && walk(x, y, a, b)) reach.add(`${x + a},${y + b}`); }
    for (const tile of ['142,394', '142,395', '142,396', '148,396', '151,390']) expect(reach.has(tile), tile).toBe(true);
    for (const [x, y] of MILL_WATER) expect(reach.has(`${x},${y}`)).toBe(false);
  });

  it('has its shaft and its saw where the rule for them looks, and a free place for whoever works there', () => {
    const asset = new Map(target.prefabs.map(({ id, placements }) => [id, placements[0]!.assetName]));
    for (const part of VILLAGE_SAW.parts) expect(target.objects.some(({ prefabId, tileX, tileY }) => asset.get(prefabId) === part.asset && tileX === part.tileX && tileY === part.tileY), JSON.stringify(part)).toBe(true);
    // Wheel, shaft and saw stand side by side without a gap.
    const solid = new Set(target.objects.filter(({ prefabId }) => /waterwheel|shaft|sawmill/u.test(asset.get(prefabId)!)).flatMap(object => mapObjectCollisionCells(target, object).filter(({ tileY }) => tileY === 393).map(({ tileX }) => tileX)));
    expect([...solid].sort((a, b) => a - b)).toEqual([141, 142, 143, 144, 145, 146, 147]);
    expect(VILLAGE_SAW.workplace).toEqual({ spaceId: 0, tileX: 148, tileY: 393 });
  });

  it('can be taken back, and refuses a second time, a bank with something on it and a wheel somewhere else', () => {
    expect([terrainPlacementRefusal(yard, target), terrainPlacementRefusal(target, yard)]).toEqual([null, null]);
    expect(mapDocumentSemanticHash(parse(JSON.parse(applyMapDocumentDelta(target, createMapDocumentDelta(target, yard)))))).toBe(mapDocumentSemanticHash(yard));
    expect(() => buildMillWater(target)).toThrow('water already');
    const wheel = yard.objects.find(({ id }) => id === WHEEL.id)!, others = yard.objects.filter(({ id }) => id !== WHEEL.id);
    expect(() => buildMillWater({ ...yard, objects: [...yard.objects, { ...yard.objects.find(({ id }) => id === 'village-scenery-village-shaft-143-393')!, id: 'crate', tileX: 141, tileY: 395 }] })).toThrow('crate stands at 141,395');
    expect(() => buildMillWater({ ...yard, objects: [...others, { ...wheel, tileX: 150 }] })).toThrow('not where this step knows it');
  });

  it('is a step of the next release and needs no new picture', async () => { expect(RELEASE_STEPS).toContain('village-mill-water'); expect((await CHANGES['village-mill-water'].pieces()).size).toBe(0); });
});
