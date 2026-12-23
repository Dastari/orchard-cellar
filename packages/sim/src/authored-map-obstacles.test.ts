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
      obstacle: { left: x * TILE_SIZE_FIXED + quarter, top, right: x * TILE_SIZE_FIXED + 3 * quarter - 1, bottom: top + 2 * quarter - 1, wall: true } })));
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
});
