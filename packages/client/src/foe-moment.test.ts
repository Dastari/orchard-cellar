import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { foeClip, foeMomentOf } from './foe-moment.js';

type Snapshot = Parameters<typeof foeMomentOf>[0];
const registry = bootstrapContentRegistry();
const snapshot = (enemyKind: string, attack?: object): Snapshot => ({ content: { registry }, clock: { authorityTick: 105n },
  outdoorEnemyProfiles: new Map([[7n, { enemyKind }]]), enemyAttacks: new Map(attack === undefined ? [] : [[7n, attack]]) }) as unknown as Snapshot;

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
});
