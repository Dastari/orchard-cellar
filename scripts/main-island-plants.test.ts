import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, applyMapDocumentDelta, generateSurvivalProceduralDecorations, mapDocumentSemanticHash, parseMapDocumentV3, terrainPlacementRefusal, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { wetPlants, wetTrees, withoutPlants } from './main-island/plants.js';

const registry = bootstrapContentRegistry(), map = createLiveIslandMapDocument();
const all = generateSurvivalProceduralDecorations(map.provenance.generatorSeed!, registry), before = new Set(wetPlants(map, registry).map(({ id }) => id));
const dry = (kind: RegExp) => all.find(one => kind.test(one.kind) && !before.has(`decoration-${one.id}`))!;
/** The same map with water on these tiles. */
const flood = (tiles: readonly { tileX: number; tileY: number }[]): MapDocumentV3 => ({ ...map, cells: { ...map.cells, ...Object.fromEntries(tiles.map(({ tileX, tileY }) => [`${tileX},${tileY}`, { elevation: 0, surface: 'water' as const, biome: 'freshwater' as const }])) } });

describe('plants in the water', () => {
  const flower = dry(/^nature_flower$/u), grass = dry(/^nature_grass$/u), lily = dry(/^nature_lily_pad$/u), wet = flood([flower, grass, lily]);
  const added = wetPlants(wet, registry).filter(({ id }) => !before.has(id));

  it('finds what a new river runs over, and leaves water plants alone', () => {
    expect(added.map(({ id }) => id).sort()).toEqual([`decoration-${flower.id}`, `decoration-${grass.id}`].sort());
  });
  it('hides them and nothing else, and once is enough', () => {
    const base = parseMapDocumentV3(JSON.stringify(wet)), next = withoutPlants(base, wetPlants(base, registry));
    expect(wetPlants(next, registry)).toEqual([]);
    expect({ ...next, generatedSuppressions: base.generatedSuppressions }).toEqual(base);
    expect(terrainPlacementRefusal(base, next)).toBeNull();
    // There and back again as the small change that the world gets.
    const there = parseMapDocumentV3(applyMapDocumentDelta(base, createMapDocumentDelta(base, next)));
    expect(mapDocumentSemanticHash(there)).toBe(mapDocumentSemanticHash(next));
    expect(mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(next, createMapDocumentDelta(next, base))))).toBe(mapDocumentSemanticHash(base));
  });
  it('names trees in the water, for they need a new place', () => {
    const { tileX, tileY } = flower;
    expect(wetTrees(wet, { world_resource: [{ id: 1, kind: 'tree_oak', tileX, tileY, spaceId: 0 }, { id: 2, kind: 'fish_pool', tileX, tileY, spaceId: 0 }, { id: 3, kind: 'tree_oak', tileX, tileY, spaceId: 7 }] })).toEqual([`tree_oak at ${tileX},${tileY}`]);
  });
});
