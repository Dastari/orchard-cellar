import { beforeAll, describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, createLiveIslandMapDocument, mapDocumentSemanticHash, plantedFruitTreeId, type MapDocumentV3 } from '../packages/sim/src/index.js';
import type { ArtEntry } from './main-island/change.js';
import { GroundPlan, key } from './main-island/ground.js';
import { HIDE_MARK } from './main-island/hides.js';
import { RECORD, rightWildTrees, type WildTreeRecord } from './main-island/wild-trees.js';
import { withWoods } from './main-island/woods.js';
import { solidTiles } from './map-change-room.js';

/** A wood of 15 by 13 on level grass, made while nobody knew what stands in it. */
const LEFT = 512, TOP = 484, wood = (x: number, y: number) => x >= LEFT && x < LEFT + 15 && y >= TOP && y < TOP + 13;
const ART = ['bush_berries', 'bush_green', 'grass_green'].flatMap(plant => ['back', 'front'].map((side, i): ArtEntry => ({ assetId: 900 + i, name: `prop_hide_${plant}_${side}` })));
const registry = bootstrapContentRegistry(), tree = (id: number, x: number, y: number, kind = 'tree_oak') => ({ id, kind, tileX: x, tileY: y, spaceId: 0 });
const PLANTED = plantedFruitTreeId(0, LEFT + 2, TOP + 9);
const rows = { world_resource: [tree(1, LEFT + 3, TOP + 3), tree(2, LEFT + 5, TOP + 4, 'loose_stone'), tree(3, LEFT + 4, TOP + 6, 'wild_moonwort'), tree(4, LEFT - 8, TOP + 2), tree(5, LEFT - 6, TOP + 4), tree(6, LEFT - 4, TOP + 6),
  { ...tree(0, LEFT + 2, TOP + 9, 'tree_apple'), id: PLANTED }, { ...tree(7, LEFT + 3, TOP + 4), spaceId: 9 }] };
const record: WildTreeRecord = { gone: ['4'], moved: [['5', LEFT - 6, TOP + 4, LEFT - 6, TOP + 8], ['6', LEFT - 4, TOP + 6, LEFT + 8, TOP + 8]], plants: [['bush_green', LEFT - 7, TOP - 2], ['grass_green', LEFT + 7, TOP + 7]] };
let map: MapDocumentV3; const right = (from: MapDocumentV3, tables = rows, by = record) => rightWildTrees(from, tables, registry, ART, 'art', by);
beforeAll(() => {
  const bare = createLiveIslandMapDocument(), ground = new GroundPlan(bare), tiles = Array.from({ length: 15 * 13 }, (_, i) => [LEFT + i % 15, TOP + Math.floor(i / 15)] as const);
  for (const [x, y] of tiles) expect(ground.ground(x, y)).toBe('grass');
  map = right({ ...withWoods(bare, new Map(tiles.map(([x, y]) => [key(x, y), 'oak']))) }, { world_resource: [] }, { gone: [], moved: [], plants: [['bush_berries', LEFT - 12, TOP - 2], ['bush_green', LEFT - 7, TOP - 2]] }).document;
}, 120_000);

describe('wild trees that a map was made without', () => {
  it('takes common trees and stones off closed ground, and those of the record', () => {
    const { document, gone } = right(map); expect(gone.map(({ id }) => id).sort()).toEqual(['1', '2', '4', '6']);
    for (const id of ['1', '2', '4', '6']) expect(document.generatedSuppressions).toContain(`resource-${id}`);
  });

  it('lets a tree step aside, and takes it off where its new place is closed', () => {
    const { document, moved } = right(map); expect(moved.map(({ id }) => id)).toEqual(['5']);
    expect(document.resourcePlacements?.find(({ id }) => id === '5')).toMatchObject({ originTileX: LEFT - 6, originTileY: TOP + 4, tileX: LEFT - 6, tileY: TOP + 8 });
    // Something of a player stands there by now.
    const chest = right(map, { ...rows, world_chest: [{ id: 1, tileX: LEFT - 6, tileY: TOP + 8, spaceId: 0 }] } as typeof rows); expect(chest.moved).toEqual([]); expect(chest.gone.map(({ id }) => id)).toContain('5');
  });

  it('opens the wood round a herb, with a way out, and touches nothing that somebody planted', () => {
    const { document, kept, opened } = right(map), solid = solidTiles(document); expect(kept.map(({ id }) => id)).toEqual(['3']);
    for (const b of [-1, 0, 1]) for (const a of [-1, 0, 1]) expect(solid(LEFT + 4 + a, TOP + 6 + b)).toBe(false);
    expect(opened.some(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !wood(x + a!, y + b!)))).toBe(true); expect(opened.length).toBeLessThan(14);
    expect(document.generatedSuppressions).not.toContain(`resource-${String(PLANTED)}`); expect(document.resourcePlacements?.some(({ id }) => id === String(PLANTED)) ?? false).toBe(false);
  });

  it('sets the plants of the record in place of the others, but none in a wood', () => {
    const plants = right(map).document.objects.filter(({ id }) => id.startsWith(HIDE_MARK)); expect(map.objects.filter(({ id }) => id.startsWith(HIDE_MARK))).toHaveLength(2);
    expect(plants.map(({ tileX, tileY }) => [tileX, tileY])).toEqual([[LEFT - 7, TOP - 2]]);
  });

  it('does nothing on a map that is right already', () => {
    const once = right(map).document, again = right(once); expect(again.gone).toEqual([]); expect(again.moved).toEqual([]); expect(again.opened).toEqual([]);
    expect(mapDocumentSemanticHash(again.document)).toBe(mapDocumentSemanticHash(once)); expect(mapDocumentSemanticHash(once)).not.toBe(mapDocumentSemanticHash(map));
  });

  it('has a record of the world as it is: every tree once, and no tree that goes and steps aside', () => {
    const gone = new Set(RECORD.gone); expect(gone.size).toBe(RECORD.gone.length); expect(gone.size).toBeGreaterThan(2000); expect(RECORD.plants).toHaveLength(49);
    expect(RECORD.moved.filter(([id]) => gone.has(id))).toEqual([]); expect(new Set(RECORD.moved.map(([, , , x, y]) => key(x, y))).size).toBe(RECORD.moved.length);
    // Planted trees have numbers of their own.
    for (const id of [...RECORD.gone, ...RECORD.moved.map(([one]) => one)]) expect(Number(id)).toBeLessThan(22_000_000_000);
  });
});
