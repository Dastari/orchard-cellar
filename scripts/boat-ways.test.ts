import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, type MapDocumentV3, type MapPrefabDocumentV2 } from '../packages/sim/src/index.js';
import { boatFaultLine, boatReport } from './boat-ways.js';

const SIZE = 48;
const prefab = (name: string): MapPrefabDocumentV2 => ({
  schemaVersion: 2, kind: 'map_prefab', id: name.replaceAll('_', '-'), title: name, width: 3, height: 2, tileSize: 16, pivot: { tileX: 1, tileY: 1 }, revision: 1, assetRegistryRevision: 'art', tags: [], collection: { id: 'test', label: 'Test', color: '#ffffff' },
  behaviors: [{ kind: 'static' }], cells: name.startsWith('tile_') ? [] : [0, 1, 2].map(tileX => ({ id: `solid-${tileX}`, tileX, tileY: 1, elevation: 0, collisionMask: 65535 })), placements: [{ id: 'visual', assetId: 1, assetName: name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 1, tileY: 1, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
});
type Land = (x: number, y: number) => 'land' | 'lake' | 'sea';
function map(land: Land, things: readonly (readonly [name: string, x: number, y: number])[]): MapDocumentV3 {
  const empty = migrateMapDocumentV2(createEmptyMapDocument({ id: 'boat-test', title: 'Boat test', width: SIZE, height: SIZE })), cells: Record<string, MapDocumentV3['cells'][string]> = {};
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) cells[`${x},${y}`] = { land: { surface: 'grass', biome: 'meadow' }, lake: { surface: 'water', biome: 'freshwater' }, sea: { surface: 'water', biome: 'water' } }[land(x, y)] as MapDocumentV3['cells'][string];
  return normalizeMapDocumentV3({ ...empty, cells, prefabs: [...new Set(things.map(([name]) => name))].map(prefab), objects: things.map(([name, tileX, tileY], i) => ({ id: `thing-${i}`, prefabId: name.replaceAll('_', '-'), prefabRevision: 1, tileX, tileY, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true })) });
}
const faults = (land: Land, things: Parameters<typeof map>[1]) => boatReport(map(land, things)).faults.map(boatFaultLine);
/** Land in the west with a basin of 7 by 5 tiles; `gap` rows of its eastern wall are open to the sea. */
const basin = (gap: number): Land => (x, y) => x >= 22 ? 'sea' : x >= 13 && x < 20 && y >= 20 && y < 25 ? 'sea' : x >= 20 && y >= 20 && y < 20 + gap ? 'sea' : 'land';
const BOAT = ['prop_village_rowboat_red', 16, 22] as const;

describe('the way of a boat to the sea', () => {
  it('finds the boat in a closed basin, and lets it out through a gap wider than the boat', () => {
    expect(faults(basin(0), [BOAT])).toEqual(['prop_village_rowboat_red at 16,22: is shut in: no way to the open sea as wide as itself']);
    expect(faults(basin(1), [BOAT])).toHaveLength(1); expect(faults(basin(2), [BOAT])).toEqual([]);
  });
  it('sees what stands in the gap: a rock, piles, another boat', () => {
    expect(faults(basin(2), [BOAT, ['nature_village_searock_a', 21, 21]])).toHaveLength(1);
    expect(faults(basin(2), [BOAT, ['tile_village_quay_front', 20, 20], ['tile_village_quay_front', 21, 20]])).toHaveLength(1);
    expect(faults(basin(2), [BOAT, ['vehicle_cf_boat', 21, 20]])).toEqual([expect.stringContaining('prop_village_rowboat_red')]);
  });
  it('asks the same of a post to tie up at, and of a ship on the slip', () => {
    expect(faults(basin(0), [['prop_willow_dolphin', 12, 22]])).toEqual([expect.stringContaining('a rowing boat tied up here is shut in')]); expect(faults(basin(2), [['prop_willow_dolphin', 12, 22]])).toEqual([]);
    expect(faults(basin(0), [['prop_willow_dolphin', 4, 4]])).toEqual([expect.stringContaining('has no water to float on')]);
    expect(faults(basin(0), [['scenery_village_ship_on_slip', 20, 32]])).toEqual([]); expect(faults(() => 'land', [['scenery_village_ship_on_slip', 20, 32]])).toHaveLength(1);
  });
  it('lets a boat stay on its lake when it gets around it, and leaves boats ashore alone', () => {
    const lake: Land = (x, y) => x > 8 && x < 40 && y > 14 && y < 28 ? 'lake' : 'land', wall = Array.from({ length: 5 }, (_, i) => ['nature_village_searock_a', 21, 17 + 2 * i] as const);
    expect(faults(lake, [['prop_village_rowboat_blue', 14, 20]])).toEqual([]); expect(faults(lake, [['prop_village_rowboat_blue', 14, 20], ...wall, ['nature_village_searock_a', 21, 16], ['nature_village_searock_a', 21, 27]])).toEqual([expect.stringContaining('the end of its lake')]);
    expect(faults(() => 'land', [['prop_village_boat_ashore', 20, 20]])).toEqual([]);
  });
  it('does not overlook a vessel nobody told it about, nor the boat of a player', () => {
    expect(faults(basin(2), [['prop_new_fishing_boat', 16, 22]])).toEqual([expect.stringContaining('is in no list')]);
    const tables = { world_npc: [{ id: '1', kind: 'boat', spaceId: 0, x: 16 * 256, y: 22 * 256, facing: 'right' }] }; expect(boatReport(map(basin(0), []), tables)).toMatchObject({ players: 1, faults: [{ what: 'the boat of a player' }] });
    expect(boatReport(map(basin(2), []), tables).faults).toEqual([]);
  });
});
