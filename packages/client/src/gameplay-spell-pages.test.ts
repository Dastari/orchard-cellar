import { describe, expect, it, vi } from 'vitest';
import { TILE_SIZE_FIXED } from '@orchard/sim';
import type { LoadedAsset } from '@orchard/ui';
import {
  spellPageAssetName,
  spellPageGlintFrame,
  spellPageInteractions,
  WorldSpellPages,
  type NearbySpellPageSpot,
} from './gameplay-spell-pages.js';

const spot = (over: Partial<NearbySpellPageSpot> = {}): NearbySpellPageSpot => ({
  trailSlug: 'test_prism_spark',
  spotId: 'marker_one',
  road: 'fire',
  kind: 'world_tile',
  tileX: 10,
  tileY: 10,
  reachTiles: 2,
  ...over,
});

describe('world spell page glint & pickup', () => {
  it('runs 4 glint frames then rests for at least 3 seconds, and stands still under reduced flashes', () => {
    expect(spellPageGlintFrame(0, false)).toEqual({ animation: 'glint', frame: 0 });
    expect(spellPageGlintFrame(200, false)).toEqual({ animation: 'glint', frame: 1 });
    expect(spellPageGlintFrame(360, false)).toEqual({ animation: 'glint', frame: 2 });
    expect(spellPageGlintFrame(520, false)).toEqual({ animation: 'glint', frame: 3 });
    // Quiet rest lasts 3,200 ms (>= 3 seconds).
    expect(spellPageGlintFrame(700, false)).toEqual({ animation: 'glint', frame: 0 });
    expect(spellPageGlintFrame(3_700, false)).toEqual({ animation: 'glint', frame: 0 });
    // Reduced flashes keeps the steady still frame regardless of time.
    expect(spellPageGlintFrame(0, true)).toEqual({ animation: 'still', frame: 0 });
    expect(spellPageGlintFrame(520, true)).toEqual({ animation: 'still', frame: 0 });
    expect(spellPageGlintFrame(2_000, true)).toEqual({ animation: 'still', frame: 0 });
  });

  it('registers generic [E] pickup interactions without leaking trail or spot names', () => {
    const claim = vi.fn();
    const interactions = spellPageInteractions([spot()], claim);
    expect(interactions).toHaveLength(1);
    expect(interactions[0]!.prompt).toBe('[E] Pick up loose page');
    expect(interactions[0]!.prompt).not.toContain('test_prism_spark');
    expect(interactions[0]!.prompt).not.toContain('marker_one');
    expect(interactions[0]!.reachFixed).toBe(2 * TILE_SIZE_FIXED);
    interactions[0]!.activate();
    expect(claim).toHaveBeenCalledWith(spot());
  });

  it('maps roads to prop_spell_page_<road> and enqueues visible spots with a night glow', async () => {
    expect(spellPageAssetName('fire')).toBe('prop_spell_page_fire');
    expect(spellPageAssetName('dark')).toBe('prop_spell_page_ichor');
    expect(spellPageAssetName('unknown')).toBe('prop_spell_page_light');

    const fakeAsset = { name: 'prop_spell_page_fire', animations: { glint: [], still: [] } } as unknown as LoadedAsset;
    const load = vi.fn(async () => fakeAsset);
    const pages = new WorldSpellPages(load);
    const queued: unknown[] = [];
    const lights: unknown[] = [];
    const scene = {
      context: {} as CanvasRenderingContext2D,
      visible: { left: 0, top: 0, right: 400, bottom: 400 },
      lightVisible: { left: 0, top: 0, right: 400, bottom: 400 },
      collectLights: true,
      pointLights: lights as never[],
      projectedLight: <T,>(l: T) => l,
      cameraX: 0,
      cameraY: 0,
      scale: 2,
      nowMs: 360,
      still: false,
      enqueueWorldDepth: (_x: number, _y: number, item: unknown) => { queued.push(item); },
    };

    // First call triggers async load + adds subtle night glow; after load resolves, enqueues depth draw.
    pages.enqueue([spot()], scene);
    expect(load).toHaveBeenCalledWith('prop_spell_page_fire');
    expect(lights).toHaveLength(1);
    await Promise.resolve();
    pages.enqueue([spot()], scene);
    expect(queued).toHaveLength(1);
  });
});
