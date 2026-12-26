import { describe, expect, it } from 'vitest';
import { authoredMapObstacles } from './authored-map-obstacles.js';
import { combatSegmentObstructed } from './combat-actions.js';
import { solidPartFamily } from './map-cell-parts.js';
import { migrateMapDocumentV2, parseMapDocumentV3, serializeMapDocumentV3, terrainDocumentForMapV3, type MapDocumentV3 } from './map-document-v3.js';
import { compileMapDocument } from './map-compiler.js';
import { positionCollidesObstacle, positionCollidesTerrain } from './movement.js';
import { TILE_SIZE_FIXED, type CollisionMap, type Vec2Fixed } from './state.js';
import { createEmptyMapDocument } from './terrain-lab.js';

/** The south edge of a forest: closed rows above, one trunk in the north half of the open tile (4,4). */
function forestEdge(): MapDocumentV3 {
  const document = migrateMapDocumentV2(createEmptyMapDocument({ id: 'wood', title: 'Wood', width: 10, height: 8 }));
  const cells = Object.fromEntries([2, 3].flatMap(y => [3, 4, 5].map(x => [`${x},${y}`, { collision: 'force_block', collisionReason: 'forest', parts: [{ slot: 'forest', family: 'pine' }] }] as const)));
  return parseMapDocumentV3(JSON.stringify({ ...document, cells: { ...document.cells, ...cells,
    '5,4': { parts: [{ slot: 'forest', family: 'pine' }, { slot: 'solid', family: solidPartFamily(['.##.', '.##.', '....', '....']) }] },
    '4,4': { parts: [{ slot: 'forest', family: 'pine' }, { slot: 'solid', family: solidPartFamily(['.##.', '.##.', '....', '....']) }] } } }))!;
}
const place = (tileX: number, tileY: number): Vec2Fixed => ({ x: Math.round(tileX * TILE_SIZE_FIXED), y: Math.round(tileY * TILE_SIZE_FIXED) });

describe('painted trunks and walls on open tiles', () => {
  const document = forestEdge(), rows = authoredMapObstacles(document, 'ground');
  const compiled = compileMapDocument(terrainDocumentForMapV3(document));
  const map: CollisionMap = { width: compiled.width, height: compiled.height, blocked: compiled.blocked, obstacles: rows.map(({ obstacle }) => obstacle) };
  const free = (position: Vec2Fixed): boolean => !positionCollidesTerrain(position, map) && !positionCollidesObstacle(position, map);

  it('blocks the drawn quarter tiles and nothing else, in a fixed order, on the ground only', () => {
    const quarter = TILE_SIZE_FIXED / 4, top = 4 * TILE_SIZE_FIXED;
    expect(rows).toEqual([4, 5].map(x => ({ sourceId: `cell:${x},4`,
      obstacle: { left: x * TILE_SIZE_FIXED + quarter, top, right: x * TILE_SIZE_FIXED + 3 * quarter - 1, bottom: top + 2 * quarter - 1 } })));
    expect(authoredMapObstacles(document, 'water')).toEqual([]);
    expect(authoredMapObstacles(migrateMapDocumentV2(createEmptyMapDocument({ id: 'wood', title: 'Wood', width: 10, height: 8 })), 'ground')).toEqual([]);
  });

  it('survives storing and reading the map', () => {
    expect(authoredMapObstacles(parseMapDocumentV3(serializeMapDocumentV3(document))!, 'ground')).toEqual(rows);
  });

  it('lets people and animals stand before the trunk, not in it and not in the closed wood', () => {
    // The feet are the 6 pixels that end 6 pixels above the position.
    expect(free(place(4.5, 5.3))).toBe(true);
    expect(positionCollidesTerrain(place(4.5, 4.9), map)).toBe(false);
    expect(positionCollidesObstacle(place(4.5, 4.9), map)).toBe(true);
    expect(positionCollidesTerrain(place(4.5, 3.9), map)).toBe(true);
    // The grass between two trunks stays open: whole tiles would be an unseen wall.
    expect(free(place(5, 4.9))).toBe(true);
  });

  it('stops an attack that would go through the trunk', () => {
    expect(combatSegmentObstructed(place(3.5, 4.3), place(5, 4.3), map)).toBe(true);
    expect(combatSegmentObstructed(place(3.5, 4.8), place(5, 4.8), map)).toBe(false);
  });

  it('blocks boats on water for map objects marked water in object-bounds.json, and leaves land objects out of water', () => {
    const base = migrateMapDocumentV2(createEmptyMapDocument({ id: 'lake', title: 'Lake', width: 20, height: 20 }));
    const ferryPrefab = {
      schemaVersion: 2 as const, kind: 'map_prefab' as const, id: 'isle-ferry', title: 'prop_isle_ferry', width: 1, height: 1, tileSize: 16,
      pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: 'art', tags: ['authored.scenery'],
      collection: { id: 'main-island', label: 'Main island', color: '#5fa8d3' }, behaviors: [{ kind: 'static' as const }],
      placements: [{ id: 'visual', assetId: 1, assetName: 'prop_isle_ferry', visual: { kind: 'state' as const, name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object' as const, quarterTurns: 0 as const, flipX: false }],
      cells: [{ id: 'solid-0-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: 65535 }],
    };
    const cratePrefab = { ...ferryPrefab, id: 'isle-crate', title: 'prop_isle_crate', placements: [{ ...ferryPrefab.placements[0]!, assetId: 2, assetName: 'prop_isle_crate' }] };
    const doc = parseMapDocumentV3(JSON.stringify({
      ...base, prefabs: [ferryPrefab, cratePrefab],
      objects: [
        { id: 'ferry-1', prefabId: 'isle-ferry', prefabRevision: 1, tileX: 10, tileY: 10, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true },
        { id: 'crate-1', prefabId: 'isle-crate', prefabRevision: 1, tileX: 5, tileY: 5, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true },
      ],
    }))!;
    expect(authoredMapObstacles(doc, 'water').map(({ sourceId }) => sourceId)).toEqual(['object:ferry-1']);
    expect(authoredMapObstacles(doc, 'ground').map(({ sourceId }) => sourceId)).toEqual(['object:crate-1', 'object:ferry-1']);
  });
});
