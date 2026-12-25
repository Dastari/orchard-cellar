import { describe, expect, it } from 'vitest';
import { GALE } from './sailing.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { DRIFT_KINDS, driftInReach, driftKind, driftPlace } from './sea-drift.js';
import { TILE_SIZE_FIXED } from './state.js';

const roll = (swell: number, many = 20_000) => Array.from({ length: many }, (_, at) => driftKind(['test', at], swell)).filter(kind => kind !== null);
describe('what drifts on the sea', () => {
  it('is rare on a calm sea and more, and better, where the waves run high', () => {
    const calm = roll(0), high = roll(GALE), part = (list: readonly string[], kind: string) => list.filter(one => one === kind).length / list.length;
    expect(calm.length / 20_000).toBeGreaterThan(.008); expect(calm.length / 20_000).toBeLessThan(.022); expect(high.length).toBeGreaterThan(calm.length * 2);
    expect(part(high, 'chest')).toBeGreaterThan(part(calm, 'chest')); expect(part(high, 'wreck')).toBeGreaterThan(part(calm, 'wreck')); expect(new Set(high)).toEqual(new Set(DRIFT_KINDS));
  });
  it('lies ahead of the ship, beyond its bow and before the edge of the screen', () => {
    for (const heading of [0, 9_000, 30_000, 60_000]) for (let at = 0; at < 40; at += 1) {
      const ship = { x: 200 * TILE_SIZE_FIXED, y: 200 * TILE_SIZE_FIXED, heading }, { tileX, tileY } = driftPlace(['test', at], ship), turn = heading / 65_536 * Math.PI * 2;
      const ahead = (tileX - 200) * Math.sin(turn) - (tileY - 200) * Math.cos(turn);
      expect(ahead).toBeGreaterThan(15); expect(Math.hypot(tileX - 200, tileY - 200)).toBeLessThan(28);
    }
  });
  it('is hauled aboard from as far as the hull and an arm reach, a wreck from farther', () => {
    const ship = { x: 0, y: 0 }, beside = (tiles: number) => ({ x: tiles * TILE_SIZE_FIXED, y: 0 });
    expect([driftInReach('crate', ship, 24, beside(1.8)), driftInReach('crate', ship, 24, beside(2.2)), driftInReach('wreck', ship, 24, beside(3.8)), driftInReach('wreck', ship, 24, beside(4.2))]).toEqual([true, false, true, false]);
  });
  it('has goods for every kind, all of them items of the game', () => {
    const { loots, items } = bootstrapContentRegistry();
    for (const kind of DRIFT_KINDS) { const loot = loots.get(`loot:sea_${kind}`); expect(loot, kind).toBeDefined(); for (const { entries } of loot!.groups) for (const { target } of entries) expect(items.has((target as { item: `item:${string}` }).item), kind).toBe(true); }
  });
});
