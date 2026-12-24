import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeResourceDefinition } from './content/runtime.js';
import { plantedFruitTreeId } from './fruit-seeds.js';
import { changeLandTrees, LAND_TREES } from './land-trees.js';
import { applyMapDocumentV3Edit, migrateMapDocumentV2, parseMapDocumentV3, serializeMapDocumentV3, type MapDocumentV3 } from './map-document-v3.js';
import { mapObjectCollisionCells } from './map-object-records.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';
import { createEmptyMapDocument } from './terrain-lab.js';
import { clearWildGrowth, type WildRow } from './wild-growth.js';

const field = (): MapDocumentV3 => migrateMapDocumentV2(createEmptyMapDocument({ width: 40, height: 40, id: 'trees', title: 'Trees' }));
const row = (id: string, kind: string, tileX: number, tileY = 5, tree = true): WildRow => ({ id, kind, tileX, tileY, tree });
const line = (tileY = 5) => Array.from({ length: 40 }, (_, tileX) => ({ tileX, tileY }));
const PICTURES = ['oak_mature', 'oak_young', 'birch_mature', 'birch_young', 'spruce_mature', 'spruce_young', 'palm_mature', 'acacia_mature'].map(name => `tree_cf_${name}`);
const picture = (assetName: string) => PICTURES.includes(assetName) ? { assetId: PICTURES.indexOf(assetName) + 1, assetName, revision: 'art' } : undefined;
const paint = (document: MapDocumentV3, land: string, rows: readonly WildRow[] = []) => changeLandTrees(document, { land, tiles: line(), rows, picture });
const prefab = (id: string, assetName: string, mask = 1632): MapPrefabDocumentV2 => ({ schemaVersion: 2, kind: 'map_prefab', id, title: assetName, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: 'art', tags: [], collection: null, behaviors: [{ kind: 'static' }],
  placements: [{ id: 'visual', assetId: 9, assetName, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'canopy', quarterTurns: 0, flipX: false }], cells: [{ id: 'solid', tileX: 0, tileY: 0, elevation: 0, collisionMask: mask }] });
const wood = (...things: readonly (readonly [string, string, number, number?])[]): MapDocumentV3 => { let map = field(); for (const [id, assetName, tileX, mask] of things) {
  map = applyMapDocumentV3Edit(map, { kind: 'embed_prefab', prefab: prefab(id, assetName, mask) }).document;
  map = applyMapDocumentV3Edit(map, { kind: 'place_object', object: { id: `thing-${id}`, prefabId: id, prefabRevision: 1, tileX, tileY: 5, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true } }).document;
} return map; };
const pictureAt = (map: MapDocumentV3, tileX: number) => { const object = map.objects.find(one => one.tileX === tileX)!; return map.prefabs.find(({ id }) => id === object.prefabId)!.placements[0]!.assetName; };

describe('trees under a painted land', () => {
  it('become trees of that land where they stand, and what they were before is kept', () => {
    const map = field(), made = paint(map, 'snow', [row('7', 'resource:tree_oak', 3), row('8', 'tree_spruce', 6), row('9', 'resource:tree_oak', 3, 9), row('10', 'resource:ore_iron', 8, 5, false)]);
    expect(made.document.resourcePlacements).toEqual([{ id: '7', originTileX: 3, originTileY: 5, tileX: 3, tileY: 5, originKind: 'tree_oak', kind: 'tree_spruce' }]);
    expect(made.changed).toEqual([{ id: '7', of: 'world', from: 'tree_oak', to: 'tree_spruce', tileX: 3, tileY: 5 }]);
    expect(made.left).toEqual([]);
    // Taking it back is dropping the new map.
    expect(map).toEqual(field());
    expect(parseMapDocumentV3(serializeMapDocumentV3(made.document))?.resourcePlacements).toEqual(made.document.resourcePlacements);
  });

  it('are what they were when the first land comes back, and never forget it on the way', () => {
    const rows = [row('7', 'tree_birch', 3)], snow = paint(field(), 'snow', rows).document, desert = paint(snow, 'desert', rows).document;
    expect(desert.resourcePlacements).toMatchObject([{ originKind: 'tree_birch', kind: expect.stringMatching(/^tree_(?:palm|acacia)$/u) }]);
    expect(paint(desert, 'green', rows).document.resourcePlacements).toBeUndefined();
    // A tree that was moved is still moved afterwards.
    const moved = applyMapDocumentV3Edit(snow, { kind: 'move_resource', placement: { id: '7', originTileX: 3, originTileY: 5, tileX: 8, tileY: 5 } }).document;
    expect(moved.resourcePlacements).toEqual([{ id: '7', originTileX: 3, originTileY: 5, tileX: 8, tileY: 5, originKind: 'tree_birch', kind: 'tree_spruce' }]);
    expect(paint(moved, 'green', [row('7', 'tree_birch', 8)]).document.resourcePlacements).toEqual([{ id: '7', originTileX: 3, originTileY: 5, tileX: 8, tileY: 5 }]);
    // And a changed tree that makes room for a river keeps its kind.
    const aside = clearWildGrowth(snow, { before: snow, closed: [{ tileX: 3, tileY: 5 }], rows }).document.resourcePlacements!;
    expect(aside).toMatchObject([{ originKind: 'tree_birch', kind: 'tree_spruce' }]); expect([aside[0]!.tileX, aside[0]!.tileY]).not.toEqual([3, 5]);
  });

  it('stay when a player planted them, or when the land has no tree yet', () => {
    const planted = String(plantedFruitTreeId(0, 4, 5));
    expect(paint(field(), 'snow', [row(planted, 'tree_apple', 4)])).toMatchObject({ changed: [], left: [{ id: planted, kind: 'tree_apple', reason: 'planted' }] });
    const map = wood(['oak', 'tree_cf_oak_mature', 12]);
    for (const land of ['mushroom', 'nowhere']) { const made = paint(map, land, [row('7', 'tree_oak', 3)]); expect(made.document).toBe(map); expect(made.left.map(({ of, reason }) => [of, reason])).toEqual([['world', 'no_tree'], ['map', 'no_tree']]); }
    // Ashwood has no picture for the map yet, but it grows in the world.
    expect(paint(map, 'volcanic', [row('7', 'tree_oak', 3)])).toMatchObject({ changed: [{ of: 'world', to: 'tree_ashwood' }], left: [{ of: 'map', reason: 'no_tree' }] });
  });

  it('are drawn as trees of the land in their own size, and block no more than before', () => {
    const map = wood(['oak', 'tree_cf_oak_mature', 3], ['small', 'tree_cf_oak_young', 6], ['giant', 'scenery_village_pine_giant', 9, 65535], ['stump', 'tree_cf_oak_stump', 12], ['bench', 'prop_bench', 15]);
    const snow = paint(map, 'snow').document;
    expect([3, 6, 9, 12, 15].map(x => pictureAt(snow, x))).toEqual(['tree_cf_spruce_mature', 'tree_cf_spruce_young', 'scenery_village_pine_giant', 'tree_cf_oak_stump', 'prop_bench']);
    const desert = paint(map, 'desert').document;
    for (const x of [3, 6, 9]) expect(pictureAt(desert, x)).toMatch(/^tree_cf_(?:palm|acacia)_mature$/u);
    const blocks = (document: MapDocumentV3) => new Map(document.objects.flatMap(object => mapObjectCollisionCells(document, object).map(({ tileX, tileY, collisionMask }) => [`${tileX},${tileY}`, collisionMask] as const)));
    const before = blocks(map); for (const [tile, mask] of blocks(desert)) expect((before.get(tile) ?? 0) & mask, tile).toBe(mask);
    const read = parseMapDocumentV3(serializeMapDocumentV3(desert))!;
    expect(read.objects.map(({ id, prefabId }) => [id, prefabId])).toEqual(desert.objects.map(({ id, prefabId }) => [id, prefabId]));
    // A tree picture that the map has already is used again.
    expect(paint(wood(['oak', 'tree_cf_oak_mature', 3], ['pine', 'tree_cf_spruce_mature', 30]), 'snow').document.prefabs).toHaveLength(2);
  });

  it('become the same kinds in any order, in the shares of the land', () => {
    const rows = Array.from({ length: 400 }, (_, index) => row(String(index + 1), 'tree_spruce', index % 40, 5)), one = paint(field(), 'desert', rows), other = paint(field(), 'desert', [...rows].reverse());
    expect(other.document).toEqual(one.document);
    const palms = one.changed.filter(({ to }) => to === 'tree_palm').length; expect(palms).toBeGreaterThan(240); expect(palms).toBeLessThan(320);
  });

  it('only name trees that the game has, each a tree one can chop', () => {
    const registry = bootstrapContentRegistry();
    for (const [land, { trees, also = [] }] of Object.entries(LAND_TREES)) for (const kind of [...trees.map(tree => tree.kind), ...also]) expect(runtimeResourceDefinition(registry, kind)?.visual.kind, `${land}: ${kind}`).toBe('tree');
  });
});
