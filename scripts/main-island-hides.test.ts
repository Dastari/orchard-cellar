import { describe, expect, it } from 'vitest';
import { applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, mapDocumentSemanticHash, parseMapDocumentV3, plantAt, terrainPlacementRefusal, TILE_SIZE_FIXED } from '../packages/sim/src/index.js';
import { chooseHides, fullTiles, LEFT_OUT, withHides } from './main-island/hides.js';
import { GroundPlan, inMainIsland } from './main-island/ground.js';
import type { ArtEntry } from './main-island/change.js';

const registry = bootstrapContentRegistry(), map = parseMapDocumentV3(JSON.stringify(createLiveIslandMapDocument())), ground = new GroundPlan(map);
const art = ['bush_berries', 'bush_green', 'grass_green'].flatMap((plant, i) => ['back', 'front'].map((side, j) => ({ name: `prop_hide_${plant}_${side}`, assetId: 100 + i * 2 + j }) as ArtEntry));
const hides = chooseHides(map, {}, registry), next = withHides(map, hides, art, 'test');
const foot = (tileX: number, tileY: number) => ({ x: tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 });

describe('plants to stand in on the main island', () => {
  it('stand in groups on level grass, clear of everything', () => {
    expect(hides.length).toBeGreaterThan(40); expect(hides.length).toBeLessThanOrEqual(120);
    const full = fullTiles(map, {}, registry);
    for (const { tileX, tileY } of hides) for (let y = tileY - 3; y <= tileY + 1; y += 1) for (let x = tileX - 2; x <= tileX + 2; x += 1) {
      expect(inMainIsland(x, y) && ground.ground(x, y) === 'grass' && ground.level(x, y) === ground.level(tileX, tileY) && !full.has(`${x},${y}`), `${x},${y}`).toBe(true);
      expect(LEFT_OUT.some(area => x >= area.minX && x <= area.maxX && y >= area.minY && y <= area.maxY), `${x},${y}`).toBe(false);
    }
  });
  it('keep off what is there already, moved trees, and painted forest', () => {
    const { tileX, tileY } = hides[0]!, tables = { world_resource: [{ id: 1, kind: 'tree_oak', tileX, tileY, spaceId: 0 }] };
    expect(chooseHides(map, tables, registry)).not.toContainEqual(hides[0]);
    const moved = { ...map, resourcePlacements: [{ id: '999', originTileX: 300, originTileY: 300, tileX, tileY }] };
    expect(chooseHides(moved, {}, registry)).not.toContainEqual(hides[0]);
    const wooded = { ...map, cells: { ...map.cells, [`${tileX},${tileY}`]: { ...map.cells[`${tileX},${tileY}`], parts: [{ slot: 'forest' as const, family: 'under' }] } } };
    expect(chooseHides(wooded, {}, registry)).not.toContainEqual(hides[0]);
  });
  it('hide whoever stands on their tile, and nobody two tiles away', () => {
    for (const { plant, tileX, tileY } of hides) {
      expect(plantAt(next, foot(tileX, tileY))).toBe(plant === 'grass_green' ? 'tall_grass' : 'bush');
      expect(plantAt(next, foot(tileX, tileY + 1))).toBeNull(); expect(plantAt(next, foot(tileX, tileY - 1))).toBeNull(); expect(plantAt(next, foot(tileX + 2, tileY))).toBeNull();
    }
    expect(plantAt(map, foot(hides[0]!.tileX, hides[0]!.tileY))).toBeNull();
  });
  it('change nothing else, block nothing, and go away again', () => {
    expect({ ...next, objects: next.objects.filter(({ id }) => !id.startsWith('isle-hide-')), prefabs: next.prefabs.filter(({ id }) => !id.startsWith('isle-hide-')) }).toEqual(map);
    expect(next.prefabs.filter(({ id }) => id.startsWith('isle-hide-')).every(({ cells }) => cells.length === 0)).toBe(true);
    expect(terrainPlacementRefusal(map, next)).toBeNull();
    const there = parseMapDocumentV3(applyMapDocumentDelta(map, createMapDocumentDelta(map, next)));
    expect(mapDocumentSemanticHash(there)).toBe(mapDocumentSemanticHash(next));
    expect(mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(next, createMapDocumentDelta(next, map))))).toBe(mapDocumentSemanticHash(map));
    expect(() => withHides(next, hides, art, 'test')).toThrow('already');
  });
});
