import { describe, expect, it } from 'vitest';
import { campObjects } from './camp-prefabs.js';
import { CAMP_STAMP_NAMES, campFeet, placeCamp } from './camp-stamps.js';
import { bootstrapContentDefinitions } from './content/bootstrap-registry.js';
import { parseShownList } from './content/quest-definition.js';
import { mapObjectConnectionMasks } from './connected-objects.js';
import { createEmptyMapDocument } from './index.js';
import { migrateMapDocumentV2, type MapDocumentV3 } from './map-document-v3.js';
import { mapObjectCollisionObstacles } from './object-bounds.js';
import { FIXED_UNITS_PER_PIXEL } from './state.js';

const rows = new Map(bootstrapContentDefinitions().flatMap((entry) => (entry.kind === 'object' ? [[entry.id as string, entry] as const] : []))), row = (id: string) => rows.get(id), picture = () => ({ assetId: 1, revision: 'test' });

describe.each(CAMP_STAMP_NAMES)('%s on a map', (name) => {
  const camp = placeCamp(name, { tileX: 3, tileY: 4 }, 'red'), { prefabs, objects } = campObjects(camp, 0, new Map(), row, picture, 'here');
  const document: MapDocumentV3 = { ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'camp', title: 'Camp', width: 32, height: 32 })), prefabs, objects };
  it('stops people exactly where the stamp says, and its rows join as they were drawn', () => {
    const masks = mapObjectConnectionMasks(document);
    objects.forEach((object, index) => {
      const piece = camp.pieces[index]!, px = (value: number) => value / FIXED_UNITS_PER_PIXEL;
      expect(masks.get(object.id)?.mask, object.id).toBe(piece.mask);
      expect(mapObjectCollisionObstacles(document, object).map(({ left, top, right, bottom }) => [px(left), px(top), px(right + 1), px(bottom + 1)].map(Math.round)), object.id).toEqual(campFeet(piece));
    });
  });
  it('asks for no prefab twice, and for none the map knows', () => {
    expect(new Set(prefabs.map(({ id }) => id)).size).toBe(prefabs.length);
    expect(campObjects(camp, 0, new Map(prefabs.map(({ id }) => [id, 7])), row, picture, 'here').prefabs).toEqual([]);
  });
  it('lets a quest show every thing that changes in each of its looks', () => {
    for (const { looks, tileX, tileY } of camp.touches) {
      const placed = objects.find((object) => object.tileX === tileX && object.tileY === tileY)!, there = looks.at(-1)!;
      // The game finds the thing on the map by the picture of the object that a quest names.
      expect(prefabs.find(({ id }) => id === placed.prefabId)!.placements[0]!.assetName).toBe(row(there)!.components.sprite!.asset);
      expect(parseShownList(looks.map((look, at) => ({ id: `look_${at}`, kind: 'object', object: there, spaceId: 0, tileX, tileY, look: { object: look } })))).toHaveLength(looks.length);
    }
  });
});
