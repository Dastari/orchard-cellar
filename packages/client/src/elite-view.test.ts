import { bootstrapContentRegistry } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { eliteMarkOf } from '@orchard/engine/elite-mark';
import { eliteLookOf } from './elite-view.js';

const registry = bootstrapContentRegistry();
const seen = (elite: string, fight?: object) => ({ outdoorEnemyProfiles: new Map([[5n, { npcId: 5n, elite, maximumHealth: 100 }]]), enemyFights: new Map(fight === undefined ? [] : [[5n, fight]]),
  clock: { authorityTick: 100n }, content: { registry } }) as unknown as Parameters<typeof eliteLookOf>[0];

describe('the mark of an elite', () => {
  it('belongs to every ability that makes one', () => {
    const slugs = [...registry.combatAbilities.values()].filter(({ elite }) => elite !== undefined).map(({ id }) => id.slice('combat_ability:'.length));
    expect(slugs.length).toBeGreaterThan(4);
    for (const slug of slugs) expect(eliteMarkOf(slug), slug).toBeDefined();
  });
  it('is not worn by ordinary enemies', () => { expect(eliteLookOf(seen(''), 5n)).toBeNull(); expect(eliteLookOf(seen('elite_enrage'), 6n)).toBeNull(); });
  it('shows a stone for each third of the shield that is left, and none once its time is over', () => {
    // 24 % of 100 Health, in hundredths.
    expect(eliteLookOf(seen('elite_stone_shield'), 5n)).toEqual({ mark: 'stone', shieldStones: 0 });
    for (const [shieldCenti, stones] of [[2_400, 3], [1_601, 3], [1_600, 2], [1, 1], [0, 0]]) expect(eliteLookOf(seen('elite_stone_shield', { shieldCenti, shieldUntil: 200n }), 5n)?.shieldStones, String(shieldCenti)).toBe(stones);
    expect(eliteLookOf(seen('elite_stone_shield', { shieldCenti: 2_400, shieldUntil: 100n }), 5n)?.shieldStones).toBe(0);
  });
});
