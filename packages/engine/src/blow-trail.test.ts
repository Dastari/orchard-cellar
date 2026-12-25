import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import type { WeaponBlow } from '@orchard/sim/blows';
import { blowTrail, hitSparks, SPARK_MS, TRAIL_DETAIL, TRAIL_FRAMES, trailForm } from './blow-trail.js';

const registry = bootstrapContentRegistry(), blows = [...registry.weaponKinds.values()].flatMap(kind => kind.blows === undefined ? [] : [kind.blows.light, kind.blows.second, kind.blows.heavy, kind.blows.special].map(blow => [kind.id, blow as WeaponBlow] as const));
/** The painted places of all pictures of a trail, from the feet, in pixels of the world. */
function painted(blow: WeaponBlow, angle = 0): (readonly [number, number])[] {
  return Array.from({ length: TRAIL_FRAMES }, (_, frame) => blowTrail(blow, angle, frame)).flatMap(trail => { const places: [number, number][] = []; if (trail === null) return places;
    for (let y = 0; y < trail.height; y += 1) for (let x = 0; x < trail.width; x += 1) if (trail.rgba[(y * trail.width + x) * 4 + 3]! > 0) places.push([x / TRAIL_DETAIL - trail.originX, y / TRAIL_DETAIL - trail.originY]); return places; });
}
describe('the trail of a blow', () => {
  it('is as long as the blow reaches, for every blow of every kind', () => {
    for (const [kind, blow] of blows) {
      const places = painted(blow); if (trailForm(blow) === null) { expect(places).toEqual([]); continue; }
      const far = Math.max(...places.map(([x]) => x)), reach = blow.shape.reach / 16; expect(far, `${kind} ${blow.pose}`).toBeGreaterThan(reach * .7); expect(far, `${kind} ${blow.pose}`).toBeLessThan(reach + 7);
    }
  });
  it('goes on where the lash of a whip ends, at the height of the hand', () => {
    const whip = registry.weaponKinds.get('weapon_kind:whip')!.blows!.light as WeaponBlow, places = painted(whip), start = Math.min(...places.map(([x]) => x));
    expect(trailForm(whip)).toBe('lash'); expect(start).toBeGreaterThan(18); expect(start).toBeLessThan(24);
    for (const [x, y] of places) if (x < 24) expect(Math.abs(y + 12)).toBeLessThan(3);
  });
  it('takes the colour of a weapon that is more than steel, in the same shape', () => {
    const sword = registry.weaponKinds.get('weapon_kind:sword')!.blows!.light as WeaponBlow, plain = blowTrail(sword, 0, 2)!, ember = blowTrail(sword, 0, 2, false, 'ember')!; let red = 0, steel = 0;
    for (let at = 0; at < plain.rgba.length; at += 4) { expect(ember.rgba[at + 3]! > 0).toBe(plain.rgba[at + 3]! > 0); if (ember.rgba[at + 3]! > 0) { red += ember.rgba[at]! - ember.rgba[at + 2]!; steel += plain.rgba[at]! - plain.rgba[at + 2]!; } }
    expect(red).toBeGreaterThan(Math.abs(steel) * 4);
  });
  it('comes from the other side for the second blow', () => {
    const sword = registry.weaponKinds.get('weapon_kind:sword')!.blows!, side = (blow: WeaponBlow): number => { const trail = blowTrail(blow, 0, 0)!; let sum = 0; for (let y = 0; y < trail.height; y += 1) for (let x = 0; x < trail.width; x += 1) if (trail.rgba[(y * trail.width + x) * 4 + 3]! > 0) sum += y / TRAIL_DETAIL - trail.originY + 8; return Math.sign(sum); };
    expect(side(sword.light)).toBe(-side(sword.second));
  });
});
it('throws more sparks for a strong hit, and none afterwards', () => {
  expect(hitSparks(3, 40, true).length).toBeGreaterThan(hitSparks(3, 40, false).length); expect(hitSparks(3, SPARK_MS, true)).toEqual([]);
});
