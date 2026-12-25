import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { AUTHORITY_TICK_MS } from '@orchard/sim/net-timing';
import { blowSounds, blowView, drawReadyGlint, GLINT_MS, HitStop } from './blow-trails.js';

const registry = bootstrapContentRegistry(), heavy = registry.weaponKinds.get('weapon_kind:great_axe')!.blows!.heavy, full = heavy.windup * AUTHORITY_TICK_MS;
const glints = (ageMs: number): number => { const fillRect = vi.fn(), view = blowView(registry, 'blow_heavy_wind', 'ember_great_axe', ageMs)!; drawReadyGlint({ fillRect, fillStyle: '' } as unknown as CanvasRenderingContext2D, view, 'right', 0, 0, 0, 0, 2); return fillRect.mock.calls.length; };

describe('what one sees of a blow', () => {
  it('glints once when a held heavy blow can fall, not before and not for a light one', () => {
    expect(glints(full - 60)).toBe(0); expect(glints(full + GLINT_MS / 2)).toBeGreaterThan(2); expect(glints(full + GLINT_MS + 1)).toBe(0);
    expect(blowView(registry, 'blow_light_wind', 'ember_great_axe', 400)!.readyMs).toBeNull();
  });
  it('gives the air the colour of the weapon, but not for a push with the shield', () => {
    expect(blowView(registry, 'blow_light', 'ember_great_axe', 10)!.tint).toBe('ember'); expect(blowView(registry, 'blow_light', 'bronze_great_axe', 10)!.tint).toBeNull();
    expect(blowView(registry, 'blow_push', 'dawn_sword', 10)!.tint).toBeNull();
  });
  it('sounds after its weight: a dagger high, a great hammer deep with a thud, a whip with a snap', () => {
    const of = (kind: string) => blowSounds(registry.weaponKinds.get(`weapon_kind:${kind}`)!.blows!.light, `weapon_kind:${kind}`), [dagger] = of('dagger'), hammer = of('great_hammer'), whip = of('whip');
    expect(dagger!.recording).toBe('blade'); expect(dagger!.pitch!).toBeGreaterThan(hammer[0]!.pitch! + .15); expect(hammer.at(-1)!.recording).toBe('stone'); expect(whip.at(-1)!.recording).toBe('sailcloth'); expect(of('staff')[0]!.recording).toBe('sweep');
  });
  it('stands still for a blink when a blow meets something, once for each blow', () => {
    const stop = new HitStop(); stop.strike('light', 1000); expect(stop.held(1050)).toBe(0); stop.hit(1060); expect(stop.held(1200)).toBe(70); stop.hit(1300); expect(stop.held(1500)).toBe(70);
    stop.strike('heavy', 2000); expect(stop.held(2010)).toBe(0); stop.hit(2020); expect(stop.held(2400)).toBe(120); stop.strike('light', 3000); stop.hit(3600); expect(stop.held(3700)).toBe(0);
  });
});
