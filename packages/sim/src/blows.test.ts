import { describe, expect, it } from 'vitest';
import { blowContains, blowFrame, blowMeasure, blowPhase, blowTicks, nextLightMove, type WeaponBlow } from './blows.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseBlowAction, blowAction, SEEN_MOVES, weaponBlows, weaponKindOf } from './weapon-kinds.js';
import { parseBlow, weaponKindIssues } from './content/weapon-kind-definition.js';

const registry = bootstrapContentRegistry(), tile = 256, here = { x: 0, y: 0 }, right = { x: 1, y: 0 };
const blow: WeaponBlow = { pose: 'slash', shape: { form: 'arc', reach: 384, degrees: 100 }, windup: 4, strike: 2, recovery: 4, damage: 100, cost: 100 };

describe('blows', () => {
  it('hits what lies in the slice, the lane or the circle and nothing else', () => {
    expect(blowContains(here, right, { x: tile, y: 0 }, blow.shape)).toBe(true);
    expect(blowContains(here, right, { x: -tile, y: 0 }, blow.shape)).toBe(false);
    expect(blowContains(here, right, { x: 2 * tile, y: 0 }, blow.shape)).toBe(false);
    const lane = { form: 'line', reach: 3 * tile, width: 128 } as const;
    expect(blowContains(here, right, { x: 2.5 * tile, y: 60 }, lane)).toBe(true);
    expect(blowContains(here, right, { x: 2.5 * tile, y: 70 }, lane)).toBe(false);
    expect(blowContains(here, right, { x: -10, y: 0 }, lane)).toBe(false);
    expect(blowContains(here, right, { x: -tile, y: 0 }, { form: 'circle', reach: tile })).toBe(true);
  });
  it('goes from the wind-up over the strike to rest, and shows a frame for each', () => {
    expect([0, 3, 4, 5, 6, 9, 10].map(tick => blowPhase(blow, tick))).toEqual(['windup', 'windup', 'strike', 'strike', 'recovery', 'recovery', 'over']);
    expect(blowTicks({ ...blow, strikes: 3 })).toBe(14);
    expect([0, 2, 40].map(held => blowFrame(blow, held))).toEqual([0, 1, 1]);
    expect([0, 1, 2, 5].map(struck => blowFrame(blow, 9, struck))).toEqual([2, 3, 4, 5]);
  });
  it('turns the next light press into the second blow, once, and only soon', () => {
    expect(nextLightMove(null, 5n, 10)).toBe('light');
    expect(nextLightMove({ move: 'light', readyTick: 100n }, 104n, 10)).toBe('second');
    expect(nextLightMove({ move: 'light', readyTick: 100n }, 111n, 10)).toBe('light');
    expect(nextLightMove({ move: 'second', readyTick: 100n }, 101n, 10)).toBe('light');
  });
  it('names every move in the action of a player and reads it back', () => {
    for (const move of SEEN_MOVES) for (const struck of [true, false]) expect(parseBlowAction(blowAction(move, struck))).toEqual({ move, struck });
    expect(parseBlowAction('swing_sword')).toBeNull();
  });
});

describe('weapon kinds of the game', () => {
  const kinds = [...registry.weaponKinds.values()], struck = kinds.flatMap(kind => kind.blows ? [[kind, kind.blows] as const] : []);
  it('gives every weapon that is swung or shot a kind that fits', () => {
    const bare = [...registry.items.values()].filter(item => item.combat !== undefined && item.combat.kind === undefined && !item.retired).map(item => item.id);
    expect(bare).toEqual(['item:sickle']);
    expect(weaponKindIssues(kinds, [...registry.items.values()])).toEqual([]);
    expect(weaponKindOf(registry, 'halberd')?.hands).toBe(2);
    expect(weaponKindIssues(kinds, [{ id: 'item:x', tags: [], combat: { attackKind: 'melee', kind: 'weapon_kind:long_bow' } }])).toHaveLength(1);
    expect(weaponKindIssues(kinds, [{ id: 'item:x', tags: [], combat: { attackKind: 'melee', kind: 'weapon_kind:sword' }, vigour: { minimumSwingTicks: 30 } }])).toHaveLength(1);
  });
  it('shows a heavy blow at least twice as long as a light one, and pays for the wait', () => {
    for (const [kind, { light, heavy }] of struck) {
      expect(heavy.windup, kind.id).toBeGreaterThanOrEqual(2 * light.windup); expect(heavy.damage, kind.id).toBeGreaterThanOrEqual(150);
      // The wait costs time: no heavy blow hurts more each second than quick ones.
      expect(heavy.damage / blowTicks(heavy), kind.id).toBeLessThan(light.damage / blowTicks(light));
    }
  });
  it('makes no kind simply the best: who strikes harder is slower or stands closer', () => {
    /** One weapon of about the same level for each kind. */
    const peers: Record<string, [number, number]> = { sword: [1600, 3600], thin_sword: [1600, 3600], great_sword: [2400, 5400], axe: [1780, 4100], great_axe: [2440, 5400], mace: [1790, 4200], great_hammer: [2480, 5600], spear: [1510, 3600], halberd: [2300, 5400], dagger: [1050, 2600], dagger_pair: [1180, 2900], staff: [1180, 3000], whip: [1150, 3000] };
    const table = struck.map(([kind, { light }]) => { const [damage, cost] = peers[kind.id.slice('weapon_kind:'.length)]!; return { id: kind.id, ...blowMeasure(light, damage, cost), hold: (light.stagger ?? 0) + (light.push ?? 0), wide: light.targets === 1 ? 1 : light.shape.form === 'arc' ? light.shape.degrees : 2 }; });
    for (const a of table) for (const b of table) if (a !== b) {
      const better = a.perSecond >= b.perSecond && a.reachTiles >= b.reachTiles && a.openSeconds <= b.openSeconds && a.wide >= b.wide && a.perVigour >= b.perVigour && a.hold >= b.hold;
      expect(better, `${a.id} beats ${b.id} in everything`).toBe(false);
    }
  });
  it('refuses a blow without a shape or with an unknown pose', () => {
    expect(() => parseBlow({ ...blow, pose: 'wave' }, '$')).toThrow(/pose/); expect(() => parseBlow({ ...blow, shape: { form: 'cone', reach: 300 } }, '$')).toThrow(/form/);
    expect(weaponBlows(registry, 'apple')).toBeNull();
  });
});
