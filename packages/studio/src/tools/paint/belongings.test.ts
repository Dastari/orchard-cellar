import { createEmptyMapDocument, migrateMapDocumentV2, TerrainStroke, TILE_SIZE_FIXED, type MapDocumentV3, type MapPoint } from '@orchard/sim';
import { MAP_CHANGE_TABLES, type MapChangeRowTables } from '@orchard/engine';
import { describe, expect, it } from 'vitest';
import { belongingsUnder, changedBoxes, quietRows } from './belongings.js';

const box = (x: number, y: number, w: number, h: number): MapPoint[] => Array.from({ length: w * h }, (_, i) => ({ tileX: x + i % w, tileY: y + Math.floor(i / w) }));
const map: MapDocumentV3 = migrateMapDocumentV2(createEmptyMapDocument({ width: 160, height: 160, id: 'gate', title: 'Gate' }));
const river = (tiles: readonly MapPoint[], from = map) => { const stroke = new TerrainStroke(from, { kind: 'water', biome: 'freshwater' }); stroke.add(tiles); return stroke.finish(); };
const EMPTY: MapChangeRowTables = Object.fromEntries(Object.keys(MAP_CHANGE_TABLES).map(table => [table, []]));
const at = (tileX: number, tileY: number) => ({ id: 1n, spaceId: 0, tileX, tileY });
const asked = (tables: MapChangeRowTables) => () => Promise.resolve(tables);

describe('the gate before a map goes live', () => {
  it('opens only when every table was read and nobody loses anything', async () => {
    const after = river(box(40, 40, 6, 6));
    expect(await belongingsUnder(map, after, [], asked({ ...EMPTY, world_chest: [at(60, 50)] }))).toMatchObject({ state: 'clear', harmed: [], unseen: [] });
    const { player_spawn: _hidden, ...seen } = EMPTY; void _hidden;
    expect(await belongingsUnder(map, after, [], asked(seen))).toMatchObject({ state: 'unseen', unseen: ['player spawn'] });
  });

  it('names a chest in the new water, and one on an island nobody can reach', async () => {
    const ring = box(38, 38, 9, 9).filter(({ tileX, tileY }) => tileX < 41 || tileX > 43 || tileY < 41 || tileY > 43);
    const found = await belongingsUnder(map, river(ring), [], asked({ ...EMPTY, world_chest: [at(39, 40), { ...at(42, 42), id: 2n }] }));
    expect(found.state).toBe('harm'); expect(found.harmed.map(({ key, fate }) => `${key} ${fate}`)).toEqual(['1 blocked', '2 cut-off']);
  });

  it('sees a far corner that lost its way, and a landing under water', async () => {
    const across = box(0, 100, 160, 4), found = await belongingsUnder(map, river(across), [[20, 20]], asked({ ...EMPTY, world_chest: [at(150, 150)] }));
    expect(found.harmed.map(({ tileX, fate }) => [tileX, fate])).toEqual([[150, 'cut-off']]);
    expect((await belongingsUnder(map, river(box(18, 18, 5, 5)), [[20, 20]], asked(EMPTY))).harmed.map(({ label }) => label)).toEqual(['place where people arrive']);
  });

  it('asks nothing when nothing changed, and passes on a world that does not answer', async () => {
    expect((await belongingsUnder(map, map, [], () => Promise.reject(new Error('asked')))).state).toBe('clear');
    await expect(belongingsUnder(map, river(box(40, 40, 3, 3)), [], () => Promise.reject(new Error('no answer')))).rejects.toThrow('no answer');
  });

  it('looks around every change by itself', () => {
    expect(changedBoxes(map, river(box(120, 120, 3, 3), river(box(20, 20, 3, 3))))).toHaveLength(2);
    expect(changedBoxes(map, river(box(40, 40, 3, 3), river(box(20, 20, 3, 3))))).toHaveLength(1);
  });

  it('knows the quiet things of players by their tile', () => {
    expect(quietRows({ world_hive: [at(3, 4)], world_item: [{ x: 5 * TILE_SIZE_FIXED + 100, y: 6 * TILE_SIZE_FIXED }] }).map(({ kind, tileX }) => [kind, tileX])).toEqual([['hive', 3], ['dropped_thing', 5]]);
  });
});
