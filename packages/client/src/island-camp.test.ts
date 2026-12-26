import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { WORLD_CHUNK_STRIDE } from '@orchard/sim/world-chunk';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { CampPreview, needsCampHint } from './island-camp.js';
import { KeyedStore } from './net/keyed-store.js';

describe('holding the camp pack', () => {
  it('only offers help before both the first pitch and the first farm', () => {
    expect(needsCampHint(false, false)).toBe(true);
    expect(needsCampHint(true, false)).toBe(false);
    expect(needsCampHint(false, true)).toBe(false);
    expect(needsCampHint(true, true)).toBe(false);
  });

  it('changes the outline and the explanation when a neighbour changes or the player walks away', () => {
    const registry = bootstrapContentRegistry(), preview = new CampPreview();
    const soil = new KeyedStore<string, { tileX: number; tileY: number }>();
    const view = { content: { registry }, soil, homesteads: [], npcs: [], portals: [], placeables: [], resources: [], hives: [], chests: [] } as never;
    const biomes = new Uint8Array(WORLD_CHUNK_STRIDE ** 2).fill(SURVIVAL_BIOMES.indexOf('meadow'));
    const source = { manifest: { width: 2048, height: 2048, metadata: {} }, peekChunk: () => ({ arrays: { biomes }, records: [] }) } as never;
    const aim = (x = 480) => preview.at({ tileX: 480, tileY: 360 }, { x: x * TILE_SIZE_FIXED, y: 360 * TILE_SIZE_FIXED }, source, view, []);
    expect(aim()).toBeNull();
    soil.set('corner', { tileX: 478, tileY: 362 });
    expect(aim()).toBe('camp_occupied');
    soil.delete('corner');
    expect(aim()).toBeNull();
    expect(aim(468)).toBe('camp_out_of_reach');
  });
});
