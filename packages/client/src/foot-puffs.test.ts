import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import type { LoadedAsset } from '@orchard/ui';
import { FOOT_PUFF_FRAMES, FOOT_PUFF_LIFE_MS, FootPuffs, footPuffKind, type Walker } from './foot-puffs.js';

/** Walks to the right for `ms` at 60 pictures a second. */
function walk(puffs: FootPuffs, pixelsPerSecond: number, ms: number, ground: string, extra: Partial<Walker> = {}, season = 'summer'): number {
  let born = 0, before = new Set(puffs.active);
  for (let t = 0; t <= ms; t += 1_000 / 60) {
    puffs.step([{ id: 'a', x: 100 + pixelsPerSecond * t / 1_000, y: 80, mounted: false, ...extra }], t, () => ground, season);
    born += puffs.active.filter(puff => !before.has(puff)).length;
    before = new Set(puffs.active);
  }
  return born;
}

describe('what a foot throws up', () => {
  it('knows the grounds by the names of the footstep sounds', () => {
    expect(['dirt', 'volcanic_ash', 'village_trail'].map(ground => footPuffKind(ground, 'summer'))).toEqual(['dust', 'dust', 'dust']);
    expect(['beach', 'desert', 'desert_shore', 'black_beach'].map(ground => footPuffKind(ground, 'summer'))).toEqual(['sand', 'sand', 'sand', 'sand']);
    expect(['snow', 'snow_deep'].map(ground => footPuffKind(ground, 'summer'))).toEqual(['snow', 'snow']);
    expect(['water', 'freshwater', 'oasis_water', 'river'].map(ground => footPuffKind(ground, 'summer'))).toEqual(['water', 'water', 'water', 'water']);
    expect(['plains', 'meadow', 'forest'].map(ground => footPuffKind(ground, 'spring'))).toEqual(['grass', 'grass', 'grass']);
    expect(footPuffKind('forest', 'autumn')).toBe('leaves');
  });

  it('raises nothing from boards, stone, moss or lava', () => {
    for (const ground of ['boardwalk', 'oak_bridge', 'stone_bridge', 'stone', 'wood', 'paving', 'orchard_moss', 'desert_ridge', 'dirt_ridge', 'lava']) expect(footPuffKind(ground, 'autumn'), ground).toBeNull();
  });

  it('leaves a walk quiet and follows a run', () => {
    for (const pace of [40, 60, 68]) expect(walk(new FootPuffs(), pace, 2_000, 'dirt'), `${pace}`).toBe(0);
    for (const pace of [79, 90]) {
      const run = walk(new FootPuffs(), pace, 2_000, 'dirt');
      expect(run, `${pace}`).toBeGreaterThanOrEqual(7);
      expect(run, `${pace}`).toBeLessThanOrEqual(12);
    }
  });

  it('splashes at every pace, and under hooves at a walk', () => {
    expect(walk(new FootPuffs(), 40, 2_000, 'river')).toBeGreaterThan(2);
    expect(walk(new FootPuffs(), 60, 2_000, 'dirt', { mounted: true })).toBeGreaterThan(3);
  });

  it('rises under the feet of a person and behind the hind hooves of a horse', () => {
    for (const [mounted, least, most] of [[false, -3, 3], [true, 6, 12]] as const) {
      const puffs = new FootPuffs();
      for (let t = 0, x = 0; t < 1_000 && puffs.active.length === 0; t += 16, x += 1.5) {
        puffs.step([{ id: 'a', x, y: 80, mounted }], t, () => 'dirt', 'summer');
        for (const puff of puffs.active) { expect(x - puff.x).toBeGreaterThanOrEqual(least); expect(x - puff.x).toBeLessThanOrEqual(most); expect(puff.y).toBe(80); }
      }
      expect(puffs.active).toHaveLength(1);
    }
  });

  it('takes a jump through a door for no step, and forgets who is gone', () => {
    const puffs = new FootPuffs();
    puffs.step([{ id: 'a', x: 0, y: 0, mounted: true }], 0, () => 'dirt', 'summer');
    puffs.step([{ id: 'a', x: 400, y: 0, mounted: true }], 16, () => 'dirt', 'summer');
    expect(puffs.active).toHaveLength(0);
    puffs.step([], 32, () => 'dirt', 'summer');
    puffs.step([{ id: 'a', x: 415, y: 0, mounted: true }], 48, () => 'dirt', 'summer');
    puffs.step([{ id: 'a', x: 427, y: 0, mounted: true }], 64, () => 'dirt', 'summer');
    expect(puffs.active).toHaveLength(0);
  });

  it('is gone after its last picture and after clear', () => {
    const puffs = new FootPuffs();
    walk(puffs, 90, 1_000, 'snow');
    expect(puffs.active.length).toBeGreaterThan(0);
    puffs.step([], 1_000 + FOOT_PUFF_LIFE_MS, () => 'snow', 'summer');
    expect(puffs.active).toHaveLength(0);
    walk(puffs, 90, 1_000, 'snow');
    puffs.clear();
    expect(puffs.active).toHaveLength(0);
  });

  it('lies behind the heel on land and round the legs in water', async () => {
    const load = vi.fn(async () => ({}) as LoadedAsset);
    for (const [ground, sign] of [['dirt', -1], ['river', 1]] as const) {
      const puffs = new FootPuffs(load), items: WorldDepthItem[] = [];
      const scene = { context: {} as CanvasRenderingContext2D, visible: { left: 0, top: 0, right: 2_000, bottom: 2_000 }, cameraX: 0, cameraY: 0, scale: 1,
        enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => { items.push(item); } };
      walk(puffs, 90, 600, ground);
      puffs.enqueue(scene, 600);
      expect(items).toHaveLength(0);
      await Promise.resolve();
      puffs.enqueue(scene, 600);
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) expect(Math.sign(item.footY - 80)).toBe(sign);
    }
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('has a picture for every kind, in two shapes', () => {
    const sprite = JSON.parse(readFileSync(new URL('../../assets/effects/effect_foot_puff.sprite.json', import.meta.url), 'utf8')) as { frames: Record<string, unknown[]> };
    for (const kind of ['dust', 'sand', 'snow', 'water', 'grass', 'leaves']) for (const name of [kind, `${kind}_2`]) expect(sprite.frames[name], name).toHaveLength(FOOT_PUFF_FRAMES);
  });
});
