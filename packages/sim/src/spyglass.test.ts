import { describe, expect, it } from 'vitest';
import { isSpyglassWay, refuseSpyglass, SPYGLASS, spyglassCentre, spyglassTurn, spyglassWay } from './spyglass.js';

const ways = Array.from({ length: SPYGLASS.ways }, (_, way) => way);
describe('the spyglass', () => {
  it('looks 40 tiles far in sixteen ways, clockwise from north', () => {
    expect([0, 4, 8, 12].map(way => spyglassCentre(100, 200, way))).toEqual([
      { tileX: 100, tileY: 160 }, { tileX: 140, tileY: 200 }, { tileX: 100, tileY: 240 }, { tileX: 60, tileY: 200 }]);
    for (const way of ways) {
      const { tileX, tileY } = spyglassCentre(0, 0, way);
      expect(Math.abs(Math.hypot(tileX, tileY) - SPYGLASS.distance)).toBeLessThan(0.5);
      expect(spyglassWay(tileX, tileY)).toBe(way);
      expect(isSpyglassWay(way)).toBe(true);
    }
    expect([-1, 16, 1.5].some(isSpyglassWay)).toBe(false);
    expect(spyglassWay(0, 0)).toBeNull();
  });
  it('turns one step at a time over the shorter side', () => {
    expect([spyglassTurn(0, 15), spyglassTurn(15, 0), spyglassTurn(2, 9), spyglassTurn(5, 5)]).toEqual([15, 0, 3, 5]);
    for (const from of ways) for (const to of ways) {
      let way = from, steps = 0;
      while (way !== to) { way = spyglassTurn(way, to); steps += 1; }
      expect(steps).toBeLessThanOrEqual(SPYGLASS.ways / 2);
    }
  });
  it('needs a hill or a ship under the open sky', () => {
    const place = { outside: true, aboard: false, height: 0 };
    expect(refuseSpyglass(place)).toContain('Climb a hill');
    expect(refuseSpyglass({ ...place, height: 1 })).toBeNull();
    expect(refuseSpyglass({ ...place, aboard: true })).toBeNull();
    expect(refuseSpyglass({ outside: false, aboard: true, height: 3 })).toContain('nothing far away');
  });
});
