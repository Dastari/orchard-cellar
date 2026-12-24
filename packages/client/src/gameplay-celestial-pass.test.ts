import { describe, expect, it, vi } from 'vitest';
import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim';
import type { TerrainArray } from '@orchard/engine/terrain';
import type { LightOcclusionMap } from '@orchard/engine/light-occlusion';
import type { DirectionalCaster } from '@orchard/engine/directional-shadows';
import { celestialLightingAtCalendar } from '@orchard/engine/celestial-lighting';
import { TileLightmap } from '@orchard/engine/lighting';
import { lightingOwner } from '@orchard/engine/world-lighting-renderer';
import { GameplayCelestialPass } from './gameplay-celestial-pass.js';

describe('gameplay static and moving celestial orchestration', () => {
  it('retains numeric static identity and owner membership through 600 actor updates', () => {
    const terrain = { width: 20, height: 20, baseDatum: 0 } as TerrainArray;
    const occlusion = { trunkOccluders: [{ footX: 64, footY: 96, elevationLayer: 0,
      obstacle: { left: 60 * FIXED_UNITS_PER_PIXEL, right: 68 * FIXED_UNITS_PER_PIXEL, top: 0, bottom: 0 },
      receiver: { left: 63, top: 93, width: 2, height: 4, opaque: new Uint8Array([1, 1, 1, 1, 1, 1, 0, 0]) },
    }] } as unknown as LightOcclusionMap;
    const sky = celestialLightingAtCalendar({ clockHours: 12, continuousDay: 3.5, lunarProgress: 0, lunarIllumination: 1 });
    const local = new TileLightmap(), pass = new GameplayCelestialPass();
    pass.prepare(terrain, occlusion, [], sky, local, 0, 0, 100, 100, 0, 'legacy', false);
    const begin = vi.spyOn(pass.renderer!, 'begin');
    const moving = { owner: lightingOwner(90, 90), worldX: 90, worldY: 90, baseHeightSubunits: 0,
      heightSubunits: 4, footprint: { left: -3, right: 3, top: -2, bottom: 1 }, contact: true };
    for (let frame = 0; frame < 600; frame++) pass.prepare(terrain, occlusion,
      [{ ...moving, worldX: 90 + frame / 1000 }, { ...moving, owner: lightingOwner(64, 96) }],
      sky, local, frame / 10, 0, 100, 100, 0, 'legacy', false);
    const first = begin.mock.calls[0]!;
    for (const call of begin.mock.calls) {
      expect(call[1]).toBe(first[1]); expect(call[2]).toBe(first[2]); expect(call[8]).toBe(first[8]);
      expect(typeof call[8]).toBe('number');
    }
    expect(first[1]).toHaveLength(1); expect(first[2]).toHaveLength(1);
    expect(first[2][0]!.worldX).toBe(90.599);
    pass.prepare(terrain, occlusion, [moving], sky, local, 128, 0, 100, 100, 0, 'legacy', false);
    // The next window shows the same tree: its shadow is not worked out again.
    expect(begin.mock.calls.at(-1)![1]).toBe(first[1]); expect(begin.mock.calls.at(-1)![8]).toBe(first[8]);
    pass.prepare(terrain, occlusion, [moving], sky, local, 128, 0, 100, 100, 0, 'legacy', true);
    expect(begin.mock.calls.at(-1)![1]).toHaveLength(0); expect(begin.mock.calls.at(-1)![2]).toHaveLength(0);
    pass.resetRenderer(); pass.clearStatic(); expect(pass.renderer).toBeNull();
  });

  it('changes at once what the view may see, and lets the far edge of a new window in over some frames', () => {
    const terrain = { width: 200, height: 40, baseDatum: 0 } as TerrainArray, opaque = new Uint8Array(8).fill(1);
    const tree = (footX: number, footY: number, body = opaque) => ({ footX, footY, elevationLayer: 0, obstacle: { left: (footX - 2) * FIXED_UNITS_PER_PIXEL, right: (footX + 2) * FIXED_UNITS_PER_PIXEL, top: 0, bottom: 0 },
      receiver: { left: footX - 1, top: footY - 3, width: 2, height: 4, opaque: body } });
    const wood = (body?: Uint8Array<ArrayBuffer>) => ({ trunkOccluders: Array.from({ length: 300 }, (_, i) => tree(i % 100 * 16 + 8, 32 + Math.floor(i / 100) * 32, i === 5 ? body : undefined)) }) as unknown as LightOcclusionMap;
    const sky = celestialLightingAtCalendar({ clockHours: 12, continuousDay: 3.5, lunarProgress: 0, lunarIllumination: 1 }), local = new TileLightmap(), pass = new GameplayCelestialPass();
    const first = wood(), show = (map: LightOcclusionMap, x: number) => { pass.prepare(terrain, map, [], sky, local, x, 0, 100, 100, 0, 'legacy', false); return (begin?.mock.calls.at(-1)![1] ?? []) as readonly DirectionalCaster[]; };
    let begin: { readonly mock: { readonly calls: readonly (readonly unknown[])[] } } | null = null;
    show(first, 0); begin = vi.spyOn(pass.renderer!, 'begin');
    const before = show(first, 0);
    // One tree in view has another picture: a new list, with that tree alone changed.
    const swayed = wood(new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1])), after = show(swayed, 0);
    expect(after).toHaveLength(before.length); expect(after.filter((caster) => !before.includes(caster))).toHaveLength(1);
    // The map is made anew without any change.
    expect(show({ ...swayed }, 0)).toBe(after);
    // The next window: a few far casters a frame, until all are there.
    let shown = after, frames = 0;
    for (let next = show(swayed, 128); next !== shown; next = show(swayed, 128)) {
      expect(next.filter((caster) => !shown.includes(caster)).length + shown.filter((caster) => !next.includes(caster)).length).toBeLessThanOrEqual(12);
      shown = next; frames += 1;
    }
    expect(frames).toBeGreaterThan(1);
    const fresh = new GameplayCelestialPass(); fresh.prepare(terrain, swayed, [], sky, local, 128, 0, 100, 100, 0, 'legacy', false);
    const all = vi.spyOn(fresh.renderer!, 'begin'); fresh.prepare(terrain, swayed, [], sky, local, 128, 0, 100, 100, 0, 'legacy', false);
    const order = (list: readonly { readonly worldX: number; readonly worldY: number }[]) => list.map(({ worldX, worldY }) => worldY * 1e6 + worldX).sort((a, b) => a - b);
    expect(order(shown)).toEqual(order(all.mock.calls[0]![1]));
    // Somewhere else everything is there in the first frame.
    expect(show(swayed, 900).length).toBeGreaterThan(20);
  });
});
