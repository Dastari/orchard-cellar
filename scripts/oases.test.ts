import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, surveyMapDocument, type MapBiomeId, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { changeOases } from './main-island/change.js';
import { MAIN_ISLAND } from './main-island/ground.js';
import { boatsUnderMapChange } from './map-change-room.js';
import { rowsUnderMapChange } from './map-change-rows.js';
import { parseOptions } from './willowharbour-village/publish.js';

/** Two green ponds, as the mended island has them: one in dry grass with a corner of desert beside it, one in a meadow. */
function island(): MapDocumentV3 {
  const cells: Record<string, { elevation: number; surface: 'water' | 'grass'; biome: MapBiomeId }> = {}, fill = (cx: number, cy: number, far: number, biome: MapBiomeId) => {
    for (let y = cy - far; y <= cy + far; y += 1) for (let x = cx - far; x <= cx + far; x += 1) if ((x - cx) ** 2 + (y - cy) ** 2 <= far * far + 1) cells[`${x},${y}`] = { elevation: 0, surface: biome === 'freshwater' ? 'water' : 'grass', biome }; };
  fill(344, 476, 26, 'savanna');
  for (let y = 463; y <= 474; y += 1) for (let x = 324; x <= 333; x += 1) cells[`${x},${y}`] = { elevation: 0, surface: 'grass', biome: 'desert' };
  fill(344, 476, 5, 'freshwater'); fill(499, 490, 5, 'freshwater');
  return normalizeMapDocumentV3({ ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'oases-test', title: 'Oases', width: 620, height: 620 })), cells });
}
const tables = { world_resource: [{ id: 1, kind: 'tree_oak', tileX: 506, tileY: 490 }, { id: 2, kind: 'tree_palm', tileX: 492, tileY: 490 }, { id: 3, kind: 'fish_pool', tileX: 499, tileY: 489 }, { id: 4, kind: 'tree_oak', tileX: 499, tileY: 501 }, { id: 5, kind: 'tree_palm', tileX: 505, tileY: 490 }] };
const NOTHING = { tiles: [], areas: [] };

describe('the shores of the oases', () => {
  const before = island(), { document, plan, moved, faultsAfter } = changeOases(before, tables, NOTHING);

  it('puts two tiles of sand or more around every pool, and dry grass around the sand', () => {
    for (const [cx, cy] of [[344, 476], [499, 490]] as const) {
      expect(plan.biome(cx, cy)).toBe('oasis_water');
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const way = Array.from({ length: 14 }, (_, i) => plan.biome(cx + dx * i, cy + dy * i)), sand = way.filter(biome => biome === 'desert_shore').length, dry = way.indexOf('oasis');
        expect(way.indexOf('desert_shore')).toBe(6); expect(sand).toBeGreaterThanOrEqual(2); expect(dry).toBe(6 + sand);
      }
    }
    expect(faultsAfter).toEqual([]); expect(surveyMapDocument(document, MAIN_ISLAND)).toEqual([]);
  }, 30_000);

  it('changes nothing far from them, and moves only the trees that do not grow on sand or would stand in the waterline', () => {
    for (const [x, y] of plan.changed()) expect(Math.min(Math.hypot(x - 344, y - 476), Math.hypot(x - 499, y - 490))).toBeLessThan(17);
    expect(moved.map(({ id }) => id)).toEqual(['1', '5']); expect(plan.ground(...moved[0]!.to as [number, number])).toBe('grass');
    expect(document.resourcePlacements).toMatchObject([{ id: '1', originTileX: 506, originTileY: 490 }, { id: '5', originTileX: 505, originTileY: 490 }]);
    const [px, py] = moved[1]!.to; expect(Math.hypot(px - 505, py - 490)).toBeLessThan(4);
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) expect(plan.biome(px + dx, py + dy)).not.toBe('oasis_water');
  });

  it('leaves a boat on the pool afloat with its landing, and whoever is away on the bank on dry ground', () => {
    const at = (x: number, y: number) => ({ x: x * 256 + 128, y: y * 256 + 128, spaceId: 0 }), boat = { ...at(503, 490), id: 100, kind: 'boat', facing: 'right' };
    const rows = { world_npc: [boat], player_position: [{ ...at(505, 491), identity: 'away' }], player_spawn: [{ tileX: 506, tileY: 489 }], memory_mark: [{ tileX: 344, tileY: 482 }] };
    const change = changeOases(before, { ...tables, ...rows }, NOTHING); expect(change.faultsAfter).toEqual([]);
    expect(boatsUnderMapChange(before, change.document)(rows)).toEqual([]);
    expect(rowsUnderMapChange(before, change.document, rows, MAIN_ISLAND, [380, 400]).rows.map(({ fate }) => fate)).toEqual(['stays', 'stays', 'stays', 'stays']);
  }, 60_000);

  it('leaves the ground of a camp alone, is done once, and has its own name for publishing', () => {
    const camp = { minX: 512, minY: 484, maxX: 516, maxY: 496 }, near = changeOases(before, tables, { tiles: [], areas: [camp] });
    for (let y = camp.minY; y <= camp.maxY; y += 1) for (let x = camp.minX; x <= camp.maxX; x += 1) expect(near.plan.biome(x, y)).toBe('plains');
    expect(() => changeOases(document, tables, NOTHING)).toThrow('already have their shores');
    const words = ['out', '--host', 'http://127.0.0.1:38461', '--database', 'orchard-test', '--token-file', '/t', '--change'];
    expect(parseOptions([...words, 'oases']).change).toBe('oases');
  }, 30_000);
});
