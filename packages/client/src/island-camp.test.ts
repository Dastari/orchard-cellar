import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, SITE_REACH_FIXED, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { WORLD_CHUNK_STRIDE } from '@orchard/sim/world-chunk';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { CampPreview, campBedrollFrame, campPackAction, needsCampHint } from './island-camp.js';
import { KeyedStore } from './net/keyed-store.js';
import { interactionTileAtProjectedWorldPoint } from './survival-ui.js';

describe('holding the camp pack', () => {
  it('uses the pack on F at a burning fire, leaving E for the bedroll and no second F', () => {
    const pack = campPackAction('camp_pack', true)!;
    const nearby = '[E] Sleep or pack up  [F] Extinguish campfire';
    expect(pack.prompt(nearby, null)).toBe('[E] Sleep or pack up  [F] Move camp and bring your goods back');
    const move = vi.fn(), refuse = vi.fn(), tile = { tileX: 4, tileY: 7 };
    pack.use(tile, null, move, refuse);
    expect(move).toHaveBeenCalledWith(tile, expect.stringMatching(/^Camp moved/));
    expect(pack.prompt(nearby, 'camp_road')).toBe('[E] Sleep or pack up  Keep the road clear');
    pack.use(tile, 'camp_road', move, refuse);
    expect(move).toHaveBeenCalledTimes(1);
    expect(refuse).toHaveBeenCalledWith('Keep the road clear');
    expect(campPackAction('axe', true)).toBeNull();
    expect(campPackAction('camp_pack', false)?.prompt('[F] Light campfire', null)).toBe('[F] Pitch camp');
  });

  it('keeps the same cloth for a character across renders and pitches', () => {
    const colours = ['01', '02', '03'].map(id => campBedrollFrame(id.padStart(64, '0')));
    expect(colours).toEqual([1, 2, 0]);
    expect(campBedrollFrame('01'.padStart(64, '0'))).toBe(colours[0]);
  });

  it('refuses a bush one row south that hides the third garden bed', () => {
    const preview = new CampPreview(), registry = bootstrapContentRegistry();
    const view = { content: { registry }, players: [], soil: [], worldItems: [], homesteads: [], npcs: [], portals: [], placeables: [], resources: [], hives: [], chests: [] } as never;
    const biomes = new Uint8Array(WORLD_CHUNK_STRIDE ** 2).fill(SURVIVAL_BIOMES.indexOf('meadow'));
    const prefabs = [{ id: 'bush', placements: [{ assetName: 'prop_hide_bush_green_back' }] }];
    const records = [{ kind: 'objects', tileX: 443, tileY: 365, value: { prefabId: 'bush' } }];
    const source = { manifest: { width: 832, height: 832, metadata: { document: { prefabs } } }, peekChunk: () => ({ arrays: { biomes }, records }) } as never;
    const tile = { tileX: 441, tileY: 362 };
    expect(preview.at(tile, { x: tile.tileX * TILE_SIZE_FIXED, y: (tile.tileY + 3) * TILE_SIZE_FIXED }, source, view, [], () => true)).toBe('camp_cover');
  });

  it('takes a scattered mushroom for free ground, and a herb for taken', () => {
    const registry = bootstrapContentRegistry(), biomes = new Uint8Array(WORLD_CHUNK_STRIDE ** 2).fill(SURVIVAL_BIOMES.indexOf('meadow'));
    const source = { manifest: { width: 2048, height: 2048, metadata: {} }, peekChunk: () => ({ arrays: { biomes }, records: [] }) } as never;
    const on = (kind: string) => new CampPreview().at({ tileX: 480, tileY: 360 }, { x: 480 * TILE_SIZE_FIXED, y: 363 * TILE_SIZE_FIXED }, source, {
      content: { registry }, players: [], soil: [], worldItems: [], homesteads: [], npcs: [], portals: [], placeables: [], hives: [], chests: [],
      resources: [{ kind, definitionId: `resource:${kind}`, tileX: 480, tileY: 360, depleted: false }] } as never, [], () => true);
    expect(on('red_mushroom')).toBeNull(); expect(on('wild_moonwort')).toBe('camp_occupied');
  });

  it('only offers help before both the first pitch and the first farm', () => {
    expect(needsCampHint(false, false)).toBe(true);
    expect(needsCampHint(true, false)).toBe(false);
    expect(needsCampHint(false, true)).toBe(false);
    expect(needsCampHint(true, true)).toBe(false);
  });

  it('changes the outline and the explanation when a neighbour changes or the player walks away', () => {
    const registry = bootstrapContentRegistry(), preview = new CampPreview();
    const soil = new KeyedStore<string, { tileX: number; tileY: number }>();
    const worldItems = new KeyedStore<string, { x: number; y: number }>();
    const profiles = new Map<string, { online: boolean }>();
    const visitor = { shroud: 0, spaceId: TOPSIDE_SPACE_ID, identity: { toHexString: () => 'visitor' },
      x: 478.5 * TILE_SIZE_FIXED, y: 360.5 * TILE_SIZE_FIXED };
    const view = { content: { registry }, players: [visitor], profiles, soil, worldItems, homesteads: [], npcs: [], portals: [], placeables: [], resources: [], hives: [], chests: [] } as never;
    const biomes = new Uint8Array(WORLD_CHUNK_STRIDE ** 2).fill(SURVIVAL_BIOMES.indexOf('meadow'));
    const source = { manifest: { width: 2048, height: 2048, metadata: {} }, peekChunk: () => ({ arrays: { biomes }, records: [] }) } as never;
    const aim = (x = 480, visible = true) => preview.at({ tileX: 480, tileY: 360 }, { x: x * TILE_SIZE_FIXED, y: 363 * TILE_SIZE_FIXED }, source, view, [], () => visible);
    expect(aim()).toBeNull();
    profiles.set('visitor', { online: false });
    expect(aim()).toBeNull();
    profiles.set('visitor', { online: true });
    expect(aim(480, false)).toBe('camp_occupied');
    visitor.shroud = 3;
    expect(aim()).toBe('camp_occupied');
    visitor.shroud = 0;
    expect(aim()).toBe('camp_player');
    visitor.y += 3 * TILE_SIZE_FIXED;
    expect(aim()).toBeNull();
    visitor.y -= 3 * TILE_SIZE_FIXED;
    expect(aim()).toBe('camp_player');
    visitor.y += 3 * TILE_SIZE_FIXED;
    expect(preview.at({ tileX: 480, tileY: 360 }, { x: 481.5 * TILE_SIZE_FIXED, y: 360.5 * TILE_SIZE_FIXED }, source, view, [], () => true)).toBe('camp_step_back');
    expect(aim()).toBeNull();
    soil.set('corner', { tileX: 478, tileY: 362 });
    expect(aim()).toBe('camp_occupied');
    soil.delete('corner');
    expect(aim()).toBeNull();
    worldItems.set('stone', { x: 481 * TILE_SIZE_FIXED, y: 361 * TILE_SIZE_FIXED });
    expect(aim()).toBe('camp_item');
    worldItems.delete('stone');
    expect(aim()).toBeNull();
    expect(aim(468)).toBe('camp_out_of_reach');
    // Seven tiles off is near enough, for the pointer as for the camp itself. A tool reaches only three.
    expect(aim(473)).toBeNull();
    const at = (x: number, reach?: number) => interactionTileAtProjectedWorldPoint(x * TILE_SIZE_FIXED, 363 * TILE_SIZE_FIXED, 480.5 * 16, 360.5 * 16, 0, 832, reach);
    expect([at(473), at(473, SITE_REACH_FIXED), at(468, SITE_REACH_FIXED)]).toEqual([null, { tileX: 480, tileY: 360 }, null]);
  });
});
