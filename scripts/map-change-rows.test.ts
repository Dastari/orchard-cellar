import { describe, expect, it } from 'vitest';
import { createLiveIslandMapDocument, createMapPrefabDocument, TILE_SIZE_FIXED, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { rowQueries, rowsUnderMapChange } from './map-change-rows.js';

const box = { minX: 100, minY: 100, maxX: 115, maxY: 111 }, start = [102, 105] as const;
const grass = { elevation: 0, surface: 'grass', feature: 'none', biome: 'meadow' } as const;
function island(change: (cells: Record<string, MapDocumentV3['cells'][string]>) => void = () => undefined): MapDocumentV3 {
  const cells: Record<string, MapDocumentV3['cells'][string]> = {};
  for (let y = box.minY; y <= box.maxY; y++) for (let x = box.minX; x <= box.maxX; x++) cells[`${x},${y}`] = { ...grass };
  change(cells);
  return { ...createLiveIslandMapDocument(), cells, transitions: [], prefabs: [], objects: [] };
}
const here = (tile: number) => tile * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2;
/** The same map with a lake at 108,105, a path at 104,103 and a pond all round 112,108. */
const changed = island(cells => {
  cells['108,105'] = { ...grass, surface: 'water', biome: 'freshwater' };
  cells['104,103'] = { ...grass, surface: 'dirt', biome: 'paving' };
  for (let y = 106; y <= 110; y++) for (let x = 110; x <= 114; x++) if (x !== 112 || y !== 108) cells[`${x},${y}`] = { ...grass, surface: 'water', biome: 'freshwater' };
});
const place = (id: number, tileX: number, tileY: number, extra: object = {}) => ({ id, tileX, tileY, spaceId: 0, ...extra });

describe('what players own on ground a new map changes', () => {
  it('names each row that would be lost, and lets the others stay', () => {
    const report = rowsUnderMapChange(island(), changed, {
      world_placeable: [place(1, 108, 105, { kind: 'chest', placedBy: { __identity__: '0xabc' } }), place(2, 103, 104), place(3, 112, 108), place(4, 108, 105, { spaceId: 7 }), place(5, 300, 300)],
      world_soil: [place(6, 104, 103), place(7, 105, 103)],
      world_item: [{ id: 8, x: here(108), y: here(105), space_id: 0, item_kind: 'coal' }],
    }, box, start);
    expect(report.rows.map(({ key, fate }) => `${key} ${fate}`)).toEqual(['1 blocked', '2 stays', '3 cut-off', '8 blocked', '6 ground', '7 stays']);
    expect(report.rows[0]).toMatchObject({ what: 'chest', owner: '0xabc', tileX: 108, tileY: 105 });
  });

  it('judges a tree where the map puts it, and at its first place when the map lets go of it', () => {
    const moved = { ...changed, resourcePlacements: [{ id: '1', originTileX: 108, originTileY: 105, tileX: 105, tileY: 107 }] }, fate = (before: MapDocumentV3, after: MapDocumentV3, x: number, y: number) =>
      rowsUnderMapChange(before, after, { world_resource: [place(1, x, y, { kind: 'tree_oak' })] }, box, start).rows.map(row => row.fate);
    expect(fate(island(), moved, 108, 105)).toEqual(['stays']);
    expect(fate(moved, island(), 105, 107)).toEqual(['stays']);
    expect(fate(moved, changed, 105, 107)).toEqual(['blocked']);
  });

  it('does not miss a wild tree that the map takes away, nor ore, which finds another place', () => {
    const rows = [place(1, 108, 105, { kind: 'tree_oak' }), place(2, 108, 105, { kind: 'tree_oak' }), place(2_000_000_003, 108, 105, { kind: 'ore_iron' }), place(4, 108, 105, { kind: 'rock_large' })];
    const report = rowsUnderMapChange(island(), { ...changed, generatedSuppressions: ['resource-1', 'decoration-2'] }, { world_resource: rows }, box, start);
    expect(report.rows.map(({ key, fate }) => `${key} ${fate}`)).toEqual(['2 blocked', '4 blocked']);
  });

  it('says which tables it was not given instead of calling them empty', () => {
    const { missingTables, rows } = rowsUnderMapChange(island(), changed, { worldPlaceable: [], worldChest: [] }, box, start);
    expect(rows).toEqual([]);
    expect(missingTables).toContain('world_item');
    expect(missingTables).not.toContain('world_placeable');
  });

  it('counts a new house as solid ground', () => {
    const prefab = { ...createMapPrefabDocument({ id: 'house', title: 'House' }), cells: [{ id: 'floor', tileX: 0, tileY: 0, elevation: 0, collisionMask: 0xffff }] };
    const housed = { ...island(), prefabs: [prefab], objects: [{ id: 'house', prefabId: 'house', prefabRevision: prefab.revision, tileX: 106, tileY: 104, elevation: 0,
      layer: 'objects', quarterTurns: 0 as const, flipX: false, enabled: true }] } as unknown as MapDocumentV3;
    expect(rowsUnderMapChange(island(), housed, { world_chest: [place(1, 106, 104)] }, box, start).rows.map(({ fate }) => fate)).toEqual(['blocked']);
  });

  it('finds a row whose number a new street lamp needs, wherever it stands', () => {
    const prefab = { ...createMapPrefabDocument({ id: 'lamp', title: 'Lamp' }), placements: [{ id: 'visual', assetId: 1, assetName: 'prop_cf_hearth_streetlamp', visual: { kind: 'state' as const, name: 'base', frameIndex: 0 },
      tileX: 0, tileY: 0, elevation: 0, layer: 'object' as const, quarterTurns: 0 as const, flipX: false }] };
    const lit = { ...island(), prefabs: [prefab], objects: [{ id: 'lamp', prefabId: 'lamp', prefabRevision: prefab.revision, tileX: 106, tileY: 104, elevation: 0, layer: 'objects', quarterTurns: 0 as const, flipX: false, enabled: true }] } as unknown as MapDocumentV3;
    const id = 3_400_000_000 + 104 * 512 + 106;
    const { rows } = rowsUnderMapChange(island(), lit, { world_placeable: [place(id, 300, 300, { definitionId: 'object:chest' }), place(id + 1, 300, 301, { definitionId: 'object:chest' })] }, box, start);
    expect(rows.map(({ key, fate }) => [key, fate])).toEqual([[String(id), 'number']]);
  });

  it('only ever reads', () => {
    for (const { sql } of rowQueries()) expect(sql).toMatch(/^SELECT \* FROM [a-z_]+$/u);
  });
});
