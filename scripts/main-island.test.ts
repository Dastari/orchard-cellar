import { beforeAll, describe, expect, it } from 'vitest';
import { createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, type MapDocumentV3 } from '../packages/sim/src/index.js';
import { changeMainIsland, type MainIslandChange, solidTiles } from './main-island/change.js';
import { rowsUnderMapChange } from './map-change-rows.js';
import { parseOptions } from './willowharbour-village/publish.js';

/** Grass with the two rivers where the island has them, one tile too narrow and broken where they turn, as the old generator left them. */
function oldIsland(): MapDocumentV3 {
  const cells: Record<string, { elevation: number; surface: 'water' | 'stone'; biome: 'freshwater' | 'highland' }> = {}, water = (x: number, y: number) => { cells[`${x},${y}`] = { elevation: 0, surface: 'water', biome: 'freshwater' }; };
  for (let y = 325; y <= 508; y += 1) { const x = 418 - (y > 470 ? Math.min(6, y - 470) : 0); water(x, y); water(x - 1, y); }
  for (let x = 421; x <= 510; x += 1) { water(x, 357); water(x, 358); }
  for (let y = 420; y <= 423; y += 1) for (let x = 500; x <= 503; x += 1) water(x, y);
  // A stair on the corner of its cliff.
  for (let y = 490; y <= 498; y += 1) for (let x = 444; x <= (y > 496 ? 451 : 460); x += 1) cells[`${x},${y}`] = { elevation: 1, surface: 'stone', biome: 'highland' };
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'mend-test', title: 'Mend test', width: 620, height: 620 }));
  return normalizeMapDocumentV3({ ...empty, cells, transitions: [450, 451].map(x => ({ contourLevel: 1, kind: 'slope', direction: 'up', lowerTileX: x, lowerTileY: 499, upperTileX: x, upperTileY: 498 })) });
}
const ART = { assetId: 7, name: 'prop_cf_cliff_waterfall' };
const tables = {
  world_resource: [{ id: 1, kind: 'tree_oak', tileX: 415, tileY: 474 }, { id: 2, kind: 'tree_birch', tileX: 380, tileY: 380 }, { id: 3, kind: 'fish_pool', tileX: 500, tileY: 421 }, { id: 4, kind: 'tree_oak', tileX: 430, tileY: 349, spaceId: 3 }],
  world_placeable: [{ id: 9, definitionId: 'object:chest', tileX: 419, tileY: 420 }],
};

describe('mending the main island', () => {
  const before = oldIsland(); let change: MainIslandChange;
  beforeAll(() => { change = changeMainIsland(before, tables, [[419, 440]], ART, 'art'); }, 120_000);

  it('leaves no fault on rivers, stairs and the waterfall', () => {
    expect(new Set(change.faultsBefore.map(({ kind }) => kind))).toEqual(new Set(['stair_off_straight_cliff', 'water_closed_by_banks', 'water_pinched']));
    expect(change.faultsAfter).toEqual([]);
    expect(change.document.objects).toMatchObject([{ id: 'main-island-spring-fall', tileX: 430, tileY: 350 }]);
  });

  it('keeps what stands on the island where it is, dry or wet, and the travel stones dry', () => {
    expect(change.plan.ground(500, 421)).toBe('fresh_water');
    for (const [x, y] of [[419, 420], [419, 440]] as const) expect(change.plan.ground(x, y)).toBe('grass');
    expect(rowsUnderMapChange(before, change.document, tables, { minX: 224, minY: 224, maxX: 607, maxY: 607 }, [380, 400]).rows.filter(({ fate }) => fate !== 'stays')).toEqual([]);
  }, 60_000);

  it('moves a wild tree out of the new water, through the map, and no other', () => {
    expect(change.moved).toHaveLength(1);
    const [{ from, to }] = change.moved as [MainIslandChange['moved'][number]];
    expect(from).toEqual([415, 474]); expect(solidTiles(change.document)(...to as [number, number])).toBe(false);
    expect(change.document.resourcePlacements).toEqual([{ id: '1', originTileX: 415, originTileY: 474, tileX: to[0], tileY: to[1] }]);
  });

  it('is done once, and published by its own name', () => {
    expect(() => changeMainIsland(change.document, tables, [], ART, 'art')).toThrow('already mended');
    const words = ['out', '--host', 'http://127.0.0.1:38461', '--database', 'orchard-test', '--token-file', '/t'];
    expect(parseOptions(words).change).toBe('village'); expect(parseOptions([...words, '--change', 'main-island']).change).toBe('main-island');
    expect(() => parseOptions([...words, '--change', 'moon'])).toThrow('unknown change moon');
  });
});
