import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta,
  mapDocumentSemanticHash, parseMapDocumentV3, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type MapDocumentV3,
} from '../packages/sim/src/index.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import type { RowTables } from './map-change-rows.js';
import { boatFaultLine, boatReport } from './boat-ways.js';
import { deckWalks } from './deck-walks.js';
import { buildMillBridge, MILL_BRIDGE } from './main-island/mill-bridge.js';
import { RELEASE_STEPS } from './release-map/steps.js';
import type { ArtEntry } from './small-place.js';
import { CHANGES } from './willowharbour-village/publish.js';

const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const parse = (json: string): MapDocumentV3 => parseMapDocumentV3(json, landmarks);
const art = JSON.parse(readFileSync(new URL('../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
const artOf = (name: string): ArtEntry => art.assets.find(entry => entry.name === name)!;
/** The ground there as the island has it today: grass on both sides of a river of four tiles that runs from north to south. */
const base = (() => {
  const map = parse(JSON.stringify(createLiveIslandMapDocument())), cells = { ...map.cells }, near = (x: number, y: number) => x >= 384 && x <= 414 && y >= 388 && y <= 416;
  for (let y = 388; y <= 416; y += 1) for (let x = 384; x <= 414; x += 1) cells[`${x},${y}`] = x >= 397 && x <= 400 ? { elevation: 0, surface: 'water', biome: 'freshwater' } : { elevation: 0, surface: 'grass', biome: 'plains' };
  return parse(JSON.stringify({ ...map, cells, objects: map.objects.filter(({ tileX, tileY }) => !near(tileX, tileY)) }));
})();
const build = (map = base, tables: RowTables = {}): MapDocumentV3 => parse(JSON.stringify(buildMillBridge(map, tables, registry, artOf, art.revision).document));

describe('the first bridge of the main island', () => {
  it('leads from bank to bank on foot and both ways, where the river stopped everybody', () => {
    const over = (map: MapDocumentV3): number => { const { walk } = createIslandWalker(map); let x = 395; while (x < 404 && walk(x, 401, 1, 0) && walk(x + 1, 401, -1, 0)) x += 1; return x; };
    expect([over(base), over(build())]).toEqual([396, 404]);
    // Nobody steps over its walls into the river.
    const { walk } = createIslandWalker(build()); expect([walk(399, 401, 0, -1), walk(399, 402, 0, 1)]).toEqual([false, false]);
  });

  it('is gone over at each of its ends, in and out, on foot, on a horse and with a cart', () => {
    const walks = deckWalks(build()); expect(walks.filter(({ ok }) => !ok)).toEqual([]); expect(['foot', 'horse', 'cart'].map(who => walks.filter(({ by }) => by === who).length)).toEqual([8, 8, 4]);
  });

  it('lets boats through below: the river stays the river', () => {
    const target = build(), lines = (map: MapDocumentV3) => boatReport(map).faults.map(boatFaultLine);
    for (let y = 400; y <= 403; y += 1) for (let x = 397; x <= 400; x += 1) expect(target.cells[`${x},${y}`]).toMatchObject({ surface: 'water', biome: 'freshwater' });
    expect(lines(target)).toEqual(lines(base));
    expect(target.decks).toHaveLength(1); expect(target.decks![0]).toMatchObject({ height: 0 });
  });

  it('clears the trees of its banks, so that no crown hangs over the way, and no other', () => {
    const tree = (id: number, tileX: number, tileY: number) => ({ id, kind: 'tree_oak', tileX, tileY, spaceId: 0, growthStage: 3 });
    const rows = [tree(1, 396, 400), tree(2, 402, 405), tree(3, 405, 402), tree(4, 393, 401), tree(5, 408, 402), tree(6, 402, 410)];
    const hidden = new Set(build(base, { world_resource: rows }).generatedSuppressions); expect(rows.filter(({ id }) => hidden.has(`resource-${id}`)).map(({ id }) => id)).toEqual([1, 2, 3]);
    expect(() => build(base, { world_placeable: [{ id: 1, tileX: 398, tileY: 401, spaceId: 0 }] })).toThrow('somebody has settled');
  });

  it('can be taken off again, and refuses a bank that is no longer as it was', () => {
    const target = build();
    expect([terrainPlacementRefusal(base, target), terrainPlacementRefusal(target, base)]).toEqual([null, null]);
    expect(mapDocumentSemanticHash(parse(applyMapDocumentDelta(target, createMapDocumentDelta(target, base))))).toBe(mapDocumentSemanticHash(base));
    expect(() => build(target)).toThrow();
    const { tileX, tileY } = MILL_BRIDGE.to, paved = parse(JSON.stringify({ ...base, cells: { ...base.cells, [`${tileX},${tileY}`]: { elevation: 0, surface: 'stone', biome: 'paving', parts: [{ slot: 'surface', family: 'village_setts' }] } } }));
    expect(() => build(paved)).toThrow('is not as it was');
  });

  it('is live and no step of the next release, and names the pictures that its world has to know', async () => {
    expect(RELEASE_STEPS).not.toContain('mill-bridge');
    for (const piece of await CHANGES['mill-bridge'].pieces()) expect(art.assets.some(({ name }) => name === piece), piece).toBe(true);
  });
});
