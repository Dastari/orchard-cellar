import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { foeClip, foeMissilesOf, foeMomentOf } from './foe-moment.js';

type Snapshot = Parameters<typeof foeMomentOf>[0];
const registry = bootstrapContentRegistry();
/** As the client keeps it: found by the creature, gone through as a list. */
const store = (attack?: object) => ({ get: () => attack, *[Symbol.iterator]() { if (attack !== undefined) yield attack; } });
const snapshot = (enemyKind: string, attack?: object): Snapshot => ({ content: { registry }, clock: { authorityTick: 105n },
  outdoorEnemyProfiles: new Map([[7n, { enemyKind }]]), enemyAttacks: store(attack) }) as unknown as Snapshot;

describe('what a drawn monster does now', () => {
  it('plays the pictures the ability of the content names, given the short name the server writes', () => {
    const view = snapshot('moor_wolf');
    expect(foeClip(view, 7n, { pattern: 'dive', ability: 'moor_wolf_bite' })).toBe('attack');
    expect(foeClip(view, 7n, { pattern: 'dive', ability: 'moor_wolf_howl' })).toBe('special');
    // Every ability of every drawn monster is found by its short name.
    for (const enemy of registry.enemies.values()) for (const id of enemy.abilities ?? []) {
      expect(foeClip(view, 7n, { pattern: 'dive', ability: id.slice('combat_ability:'.length) }), id).toBe(registry.combatAbilities.get(id)!.clip ?? 'attack');
    }
  });
  it('plays `special` for the second attack of an enemy that fights by its patterns', () => {
    const view = snapshot('moor_tusker');
    expect(foeClip(view, 7n, { pattern: 'charge' })).toBe('attack');
    expect(foeClip(view, 7n, { pattern: 'burst', ability: '' })).toBe('special');
    expect(foeClip(snapshot('gone'), 7n, { pattern: 'burst' })).toBe('attack');
  });
  it('hands on the ticks of the attack, the clock and the last blow', () => {
    expect(foeMomentOf(snapshot('moor_wolf', { pattern: 'dive', startedTick: 100n, tellTicks: 12, activeTicks: 6, recoveryTicks: 12 }), 7n, 40))
      .toEqual({ blow: { startedTick: 100n, tellTicks: 12, activeTicks: 6, recoveryTicks: 12, clip: 'attack' }, tick: 105n, hurtMs: 40 });
    expect(foeMomentOf(snapshot('moor_wolf'), 7n, Infinity).blow).toBeUndefined();
  });
  it('lets go of a stone at the tick it begins to fly', () => {
    const attack = { npcId: 7n, spaceId: 0, elevation: 0, pattern: 'bolt', ability: 'crag_hurler_throw', startedTick: 105n, tellTicks: 22, activeTicks: 2, recoveryTicks: 16, sequence: 1n, originX: 0, originY: 0, targetX: 9000, targetY: 0 };
    const tell = foeMomentOf(snapshot('crag_hurler', attack), 7n, Infinity).blow!.tellTicks;
    const flying = (tick: number) => foeMissilesOf({ ...snapshot('crag_hurler', attack), clock: { authorityTick: BigInt(tick) } } as unknown as Snapshot, 0).length;
    expect(tell).toBeGreaterThanOrEqual(8);
    expect([flying(105 + tell - 1), flying(105 + tell)]).toEqual([0, 1]);
    expect(foeMissilesOf(snapshot('crag_hurler', { ...attack, spaceId: 4 }), 0)).toEqual([]);
  });
});
