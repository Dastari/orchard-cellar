import { describe, expect, it } from 'vitest';
import { BOSS_LEAN, BossLean, bossLeanTo } from './boss-camera.js';
import { bossStandsHigh } from './boss-view.js';

const view = { width: 512, height: 288 }, player = { x: 1000, y: 1000 };
describe('the view leans towards a great foe', () => {
  it('not at all without one, and not for one whose head is in the window', () => {
    expect(bossLeanTo(null, player, view)).toEqual({ x: 0, y: 0 });
    expect(bossLeanTo({ x: 1000, y: 1000, high: 60 }, player, view).y).toBe(-0);
  });
  it('up as far as its head is hidden, and never so far that one loses oneself', () => {
    const lean = bossLeanTo({ x: 1000, y: 990, high: 130 }, player, view);
    expect(lean.y).toBe(-(1000 - 144 + BOSS_LEAN.room - 860));
    expect(bossLeanTo({ x: 1900, y: 800, high: 200 }, player, view)).toEqual({ x: BOSS_LEAN.sideShare * 512, y: -BOSS_LEAN.upShare * 288 });
  });
  it('by the height of the picture, so that it leans for every great foe one stands before', () => {
    for (const kind of ['river_giant', 'parasol_queen', 'rime_stag', 'crystal_wyrm', 'storm_bird', 'walking_ruin']) {
      const high = bossStandsHigh(kind); expect(high, kind).toBeGreaterThan(110);
      expect(bossLeanTo({ x: 1000, y: 1000, high }, { x: 1000, y: 1010 }, { width: 512, height: 288 }).y, kind).toBeLessThan(0);
    }
    expect(bossStandsHigh('slime')).toBe(0);
  });
  it('softly there and back to nothing', () => {
    const lean = new BossLean(); let now = 1_000; lean.next({ x: 0, y: 0 }, now);
    const first = lean.next({ x: 0, y: -40 }, now += 16).y; expect(first).toBeLessThan(0); expect(first).toBeGreaterThan(-4);
    for (let i = 0; i < 200; i++) lean.next({ x: 0, y: -40 }, now += 16);
    expect(lean.next({ x: 0, y: -40 }, now += 16).y).toBeCloseTo(-40, 1);
    for (let i = 0; i < 300; i++) lean.next({ x: 0, y: 0 }, now += 16);
    expect(lean.next({ x: 0, y: 0 }, now + 16)).toEqual({ x: 0, y: 0 });
  });
});
