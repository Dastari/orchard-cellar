import { expect, it } from 'vitest';
import { TILE_SIZE_FIXED, type MapDocumentV3 } from '@orchard/sim';
import { forestPlan, layForestPath } from './forest-path.js';

it('fails clearly without a private plan and refuses creatures on a path', async () => {
  await expect(forestPlan('')).rejects.toThrow('Set FOREST_PATHS');
  const plan = { landmarks: ['tree'], tiles: [[3, 4] as [number, number]] };
  const map = { objects: [{ id: 'tree', enabled: true, tileX: 1, tileY: 4 }],
    cells: { '3,4': { parts: [{ slot: 'forest', family: 'oak' }] } } } as unknown as MapDocumentV3;
  expect(layForestPath(map, plan, {}).cells['3,4']?.parts?.[0]?.family).toBe('covered');
  expect(() => layForestPath(map, plan, { world_npc: [{ homeX: TILE_SIZE_FIXED * 3, homeY: TILE_SIZE_FIXED * 4 }] })).toThrow('free of creatures');
});
