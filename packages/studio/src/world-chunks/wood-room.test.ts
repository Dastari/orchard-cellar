import { beforeAll, describe, expect, it } from 'vitest';
import { bootstrapContentRows, buildContentRegistry, createLiveIslandMapDocument, generateSurvivalProceduralDecorations, generateSurvivalResources, mapCellKey, normalizeMapDocumentV3, type ContentRegistry, type MapDocumentV3 } from '@orchard/sim';
import { countKinds, makeWoodRoom, type WoodRow } from './wood-room.js';

let registry: ContentRegistry, island: MapDocumentV3;
beforeAll(() => { registry = buildContentRegistry([...bootstrapContentRows()]).registry; island = createLiveIslandMapDocument(); });
const forest = (tiles: readonly (readonly [number, number, string?])[], map = island): MapDocumentV3 =>
  ({ ...map, cells: { ...map.cells, ...Object.fromEntries(tiles.map(([x, y, family = 'pine']) => [mapCellKey(x, y), { parts: [{ slot: 'forest' as const, family }] }])) } });
const row = (id: string, kind: string, tileX: number, tileY: number, spaceId = 0): WoodRow => ({ id, kind, tileX, tileY, spaceId });
const ids = (things: readonly { readonly id: string }[]): string[] => things.map(({ id }) => id);

describe('room for a painted forest', () => {
  it('changes nothing on a map without forest', () => {
    expect(makeWoodRoom(island, registry, [row('1', 'tree_oak', 300, 300)])).toEqual({ document: island, gone: [], moves: [], left: [] });
  });

  it('takes wild trees off the map, lets ore go by itself, and names everything else', () => {
    const map = forest([[300, 300], [301, 300, 'under'], [302, 300], [303, 300], [304, 300]]);
    const room = makeWoodRoom(map, registry, [row('11', 'tree_oak', 300, 300), row('12', 'tree_birch', 301, 300), row('2000000003', 'ore_iron', 302, 300), row('14', 'rock_large', 303, 300), row('17', 'loose_stone', 300, 300), row('15', 'tree_oak', 310, 300), row('16', 'tree_oak', 304, 300, 7)]);
    expect(ids(room.gone.filter(({ of }) => of === 'world'))).toEqual(['11', '12', '17']);
    expect(ids(room.moves)).toEqual(['2000000003']);
    expect(ids(room.left)).toEqual(['14']);
    expect(room.document.generatedSuppressions).toEqual(expect.arrayContaining(['resource-11', 'resource-12']));
    expect(room.document.generatedSuppressions.filter(id => /resource-(?:14|15|16|2000000003)$/u.test(id))).toEqual([]);
    // What is hidden already is not named again, and the map stays the one the game reads.
    expect(makeWoodRoom(room.document, registry, [row('11', 'tree_oak', 300, 300)]).gone).toEqual([]);
    expect(normalizeMapDocumentV3(room.document).generatedSuppressions).toEqual(room.document.generatedSuppressions);
  });

  it('knows the trees of the island without rows, where the map has moved them', () => {
    const tree = generateSurvivalResources(island.provenance.generatorSeed!, registry).find(({ kind }) => kind === 'tree_oak')!, id = String(tree.id);
    expect(ids(makeWoodRoom(forest([[tree.tileX, tree.tileY]]), registry).gone)).toContain(id);
    const moved: MapDocumentV3 = { ...island, resourcePlacements: [{ id, originTileX: tree.tileX, originTileY: tree.tileY, tileX: tree.tileX + 1, tileY: tree.tileY }] };
    expect(ids(makeWoodRoom(forest([[tree.tileX, tree.tileY]], moved), registry).gone)).not.toContain(id);
    expect(ids(makeWoodRoom(forest([[tree.tileX + 1, tree.tileY]], moved), registry).gone)).toContain(id);
  });

  it('clears the small growth under the trunks, but not on a way below the crowns', () => {
    const plant = generateSurvivalProceduralDecorations(island.provenance.generatorSeed!, registry)[0]!, place = [plant.tileX, plant.tileY] as const;
    expect(makeWoodRoom(forest([place]), registry, []).document.generatedSuppressions).toContain(`decoration-${plant.id}`);
    expect(makeWoodRoom(forest([[...place, 'under']]), registry, []).gone).toEqual([]);
  });

  it('removes drawn trees, and leaves what somebody built', () => {
    const prefab = (id: string, assetName: string) => ({ schemaVersion: 2 as const, kind: 'map_prefab' as const, id, title: id, width: 1, height: 1, tileSize: 16 as const, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: '', tags: [], collection: null, behaviors: [], cells: [],
      placements: [{ id: 'visual', assetId: 1, assetName, visual: { kind: 'state' as const, name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object' as const, quarterTurns: 0 as const, flipX: false }] });
    const object = (id: string, prefabId: string, tileX: number) => ({ id, prefabId, prefabRevision: 1, tileX, tileY: 300, elevation: 0, layer: 'objects' as const, quarterTurns: 0 as const, flipX: false, enabled: true });
    const map = { ...forest([[300, 300], [301, 300]]), prefabs: [prefab('pine', 'scenery_village_pine'), prefab('well', 'prop_well')], objects: [object('a', 'pine', 300), object('b', 'well', 301), object('c', 'pine', 305)] } as unknown as MapDocumentV3;
    const room = makeWoodRoom(map, registry, []);
    expect(ids(room.document.objects)).toEqual(['b', 'c']);
    expect(room.left).toEqual([{ of: 'map', id: 'b', kind: 'prop_well', tileX: 301, tileY: 300 }]);
  });

  it('counts kinds, the most first', () => { expect(countKinds([{ kind: 'b' }, { kind: 'a' }, { kind: 'c' }, { kind: 'c' }])).toBe('c 2, a 1, b 1'); });
});
