import { expect, it } from 'vitest';
import { TerrainStroke, createEmptyMapDocument, migrateMapDocumentV2, type MapDocumentV3, type MapDocumentV3CellOverride } from '@orchard/sim';
import { forestTiles, forestWarnings } from './forest-path.js';
import { paintSet } from './sets.js';

function grove(): MapDocumentV3 {
  const cells: Record<string, MapDocumentV3CellOverride> = {};
  for (let x = 3; x < 13; x++) for (let y = 3; y < 13; y++)
    cells[x + ',' + y] = { collision: 'force_block', collisionReason: 'forest', parts: [{ slot: 'forest', family: 'pine' }] };
  return { ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'wood', title: 'Wood', width: 24, height: 24 })), cells };
}

it('paints walkable tiles only on existing woods and flags each enclosed or narrow stretch', () => {
  const brush = new TerrainStroke(grove(), paintSet('forest-covered').lay(0));
  brush.add([5, 6, 7, 8].map(tileX => ({ tileX, tileY: 5 })));
  expect(forestWarnings(brush.finish(), true).map(w => w.kind)).toEqual(['forest_closed', 'forest_narrow']);
  brush.add([2, 3, 4, 5, 6, 7, 8].flatMap(tileX => [5, 6].map(tileY => ({ tileX, tileY }))));
  const result = brush.finish();
  expect(forestTiles(result)).toHaveLength(12);
  expect(result.cells['5,5']?.collision).toBeUndefined();
  expect(result.cells['5,4']?.collision).toBe('force_block');
  expect(forestWarnings(result, false)).toEqual([]);
});
