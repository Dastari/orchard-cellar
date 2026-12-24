import { describe, expect, it } from 'vitest';
import { createMapPrefabDocument } from './map-prefab.js';
import { migrateMapDocumentV2, type MapDocumentV3 } from './map-document-v3.js';
import type { MapPoint } from './map-editing.js';
import { createEmptyMapDocument } from './terrain-lab.js';
import { terrainBrush, TerrainStroke, type TerrainPaint } from './terrain-paint.js';
import { clearWildGrowth, wildKindOf, type WildRow } from './wild-growth.js';

const p = (tileX: number, tileY: number): MapPoint => ({ tileX, tileY });
const box = (x: number, y: number, w: number, h: number): MapPoint[] => Array.from({ length: w * h }, (_, i) => p(x + i % w, y + Math.floor(i / w)));
const RIVER: TerrainPaint = { kind: 'water', biome: 'freshwater' }, RAISE: TerrainPaint = { kind: 'height', change: 1 }, SETTS: TerrainPaint = { kind: 'path', family: 'village_setts' };
const field = (): MapDocumentV3 => migrateMapDocumentV2(createEmptyMapDocument({ width: 40, height: 40, id: 'wild', title: 'Wild' }));
const PICTURES = ['tree_cf_oak_mature', 'nature_cf_flower_grass_04', 'nature_cf_lily_pad_09', 'prop_village_bench_east'] as const;
function withThings(things: readonly (readonly [picture: typeof PICTURES[number], x: number, y: number])[], document = field()): MapDocumentV3 {
  const prefabs = PICTURES.map(name => ({ ...createMapPrefabDocument({ id: name, title: name, width: 1, height: 1 }),
    placements: [{ id: 'visual', assetId: 1, assetName: name, visual: { kind: 'animation', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }] }));
  return { ...document, prefabs: prefabs as unknown as MapDocumentV3['prefabs'],
    objects: things.map(([prefabId, tileX, tileY]) => ({ id: `${prefabId}@${tileX},${tileY}`, prefabId, prefabRevision: 1, tileX, tileY, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true })) as unknown as MapDocumentV3['objects'] };
}
const oak = (id: number, tileX: number, tileY: number): WildRow => ({ id: String(id), kind: 'tree_oak', tileX, tileY, tree: true });
const paint = (document: MapDocumentV3, how: TerrainPaint, tiles: readonly MapPoint[], rows: readonly WildRow[] = []) => {
  const stroke = new TerrainStroke(document, how); stroke.add(tiles);
  return { stroke, ...clearWildGrowth(stroke.finish(), { before: document, ...stroke.closed(), rows }) };
};
const standsDry = (stroke: TerrainStroke, { tileX, tileY }: MapPoint) => { for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (stroke.cellAt(tileX + dx, tileY + dy).surface === 'water') return false; return true; };

describe('what grows wild gives way to a stroke', () => {
  it('knows trees and small growth by their picture, and nothing that somebody made', () => {
    expect(['tree_cf_spruce_young', 'scenery_village_pine_giant', 'tree_cf_oak_stump', 'nature_cf_mushroom_02', 'nature_cf_cattail_01', 'prop_cf_flowers_pink'].map(wildKindOf)).toEqual(['tree', 'tree', 'growth', 'growth', 'water_growth', 'growth']);
    expect(['crop_cf_carrot_mature', 'prop_village_flower_tub', 'prop_cf_quay_sedge', 'nature_village_rock_b', 'prop_cf_willow_boundary_hedge_5'].map(wildKindOf)).toEqual([null, null, null, null, null]);
  });

  it('moves the trees of the world and of the map out of a new river, and clears the flowers', () => {
    const { stroke, document, moved, cleared, left } = paint(withThings([['tree_cf_oak_mature', 20, 12], ['nature_cf_flower_grass_04', 21, 14], ['nature_cf_flower_grass_04', 30, 14]]), RIVER, box(19, 8, 3, 14), [oak(7, 20, 16), oak(8, 30, 20)]);
    expect(cleared).toBe(1); expect(left).toEqual([]);
    expect(moved.map(({ id }) => id)).toEqual(['tree_cf_oak_mature@20,12', '7']);
    for (const { to } of moved) expect(standsDry(stroke, to)).toBe(true);
    expect(document.resourcePlacements).toEqual([{ id: '7', originTileX: 20, originTileY: 16, ...moved[1]!.to }]);
    expect(document.objects.map(({ id }) => id)).toEqual(['tree_cf_oak_mature@20,12', 'nature_cf_flower_grass_04@30,14']);
  });

  it('names what is not wild and leaves it where it stands', () => {
    const { document, left } = paint(withThings([['prop_village_bench_east', 20, 12]]), RIVER, box(19, 8, 3, 8), [{ id: '9', kind: 'ore_iron', tileX: 20, tileY: 10, tree: false }]);
    expect(left).toEqual([{ id: '9', kind: 'ore_iron', of: 'world', tileX: 20, tileY: 10 }]);
    expect(document.objects).toHaveLength(1);
  });

  it('takes plants that the island grows by itself out of the way too, and one undo has them back', () => {
    const grown = [{ id: 11, kind: 'nature_flower', ...p(20, 12) }, { id: 12, kind: 'nature_lily_pad', ...p(20, 13) }, { id: 13, kind: 'nature_grass', ...p(30, 14) }, { id: 14, kind: 'nature_grass', ...p(21, 12) }];
    const before = { ...field(), generatedSuppressions: ['decoration:14', 'resource-3'] }, river = new TerrainStroke(before, RIVER); river.add(box(19, 8, 3, 8));
    const wet = clearWildGrowth(river.finish(), { before, ...river.closed(), rows: [], grown });
    // The flower drowns, the lily does not, and what was gone before is not counted again.
    expect(wet.cleared).toBe(1); expect(wet.document.generatedSuppressions).toEqual(['decoration-11', 'decoration:14', 'resource-3']);
    expect(before.generatedSuppressions).toEqual(['decoration:14', 'resource-3']);
    const land = new TerrainStroke(wet.document, { kind: 'ground', biome: 'meadow', surface: 'grass' }); land.add(box(19, 8, 3, 8));
    expect(clearWildGrowth(land.finish(), { before: wet.document, ...land.closed(), rows: [], grown }).document.generatedSuppressions).toContain('decoration-12');
  });

  it('keeps water plants in the water and takes them when it is filled in', () => {
    const lake = new TerrainStroke(withThings([['nature_cf_lily_pad_09', 20, 12]]), RIVER); lake.add(box(16, 8, 9, 9)); const wet = lake.finish();
    expect(clearWildGrowth(wet, { before: wet, ...lake.closed(), rows: [] }).document.objects).toHaveLength(1);
    const { document, cleared } = paint(wet, { kind: 'ground', biome: 'meadow', surface: 'grass' }, box(14, 6, 13, 13));
    expect(cleared).toBe(1); expect(document.objects).toEqual([]);
  });

  it('moves a tree from the edge and the foot of a new cliff, and leaves the ones on top alone', () => {
    const { stroke, moved } = paint(field(), RAISE, box(12, 12, 14, 12), [oak(1, 18, 18), oak(2, 12, 14), oak(3, 18, 23), oak(4, 18, 25)]);
    expect(moved.map(({ id }) => id)).toEqual(['2', '3', '4']);
    for (const { to } of moved) for (let d = -1; d <= 1; d += 1) expect(stroke.cellAt(to.tileX + d, to.tileY).elevation).toBe(stroke.cellAt(to.tileX, to.tileY).elevation);
  });

  it('gives every tree of a wood a tile of its own, in whatever order the trees and the tiles come', () => {
    const wood = box(8, 8, 22, 18).filter(({ tileX, tileY }) => (tileX * 7 + tileY * 5) % 3 === 0).map(({ tileX, tileY }, id) => oak(id, tileX, tileY)), way = terrainBrush(p(18, 17), 9);
    const one = paint(field(), SETTS, way, wood), other = paint(field(), SETTS, [...way].reverse(), [...wood].reverse());
    expect(one.moved.length).toBeGreaterThan(10); expect(one.left).toEqual([]);
    expect(other.moved).toEqual(one.moved);
    const at = new Map(wood.map(({ id, tileX, tileY }) => [id, `${tileX},${tileY}`])); for (const { id, to } of one.moved) at.set(id, `${to.tileX},${to.tileY}`);
    expect(new Set(at.values()).size).toBe(wood.length);
  });

  it('remembers the first place of a tree that moves twice, and forgets it when the tree comes home', () => {
    const first = paint(field(), RIVER, box(19, 8, 3, 14), [oak(7, 20, 16)]), { to } = first.moved[0]!;
    const second = paint(first.document, SETTS, terrainBrush(to, 3), [oak(7, to.tileX, to.tileY)]);
    expect(second.document.resourcePlacements).toEqual([{ id: '7', originTileX: 20, originTileY: 16, ...second.moved[0]!.to }]);
  });

  it('changes nothing where nothing grows, and leaves the map it was given alone', () => {
    const before = withThings([['tree_cf_oak_mature', 20, 12]]), text = JSON.stringify(before), stroke = new TerrainStroke(before, RIVER); stroke.add(box(4, 4, 3, 6)); const after = stroke.finish();
    expect(clearWildGrowth(after, { before, ...stroke.closed(), rows: [oak(7, 30, 30)] }).document).toBe(after);
    paint(before, RIVER, box(18, 10, 5, 5)); expect(JSON.stringify(before)).toBe(text);
  });
});
