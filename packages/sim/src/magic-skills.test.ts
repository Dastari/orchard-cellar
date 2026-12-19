import { expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { magicSkillEffects } from './magic-skills.js';
import { runtimeSkillPurchaseRejection, skillExperienceForLevel, skillNodesForTrack } from './skill-trees.js';

const registry = bootstrapContentRegistry();
it('uses the existing curve, branch prerequisites, point spending and rank caps', () => {
  const state = { experience: 99n, spentPoints: 0, bonusPoints: 0, ranks: {} };
  const buy = (id: string) => runtimeSkillPurchaseRejection(registry, id, state);
  expect(buy('magic_fire_mastery')).toBe('skill_level_required');
  state.experience++;
  expect(buy('magic_fire_mastery')).toBeNull();
  state.spentPoints++;
  expect(buy('magic_rain_mastery')).toBe('skill_points_required');
  state.experience = skillExperienceForLevel(3);
  state.ranks = { magic_fire_mastery: 1 };
  expect(buy('magic_fire_refund')).toBeNull();
  expect(buy('magic_wisp_refund')).toBe('skill_not_connected');
  state.ranks = { magic_wisp_mastery: 1 };
  expect(buy('magic_wisp_mastery')).toBe('skill_rank_maxed');
});

it('preserves base casts with old, orphaned or retired skill data', () => {
  const untrained = magicSkillEffects(registry, {}, 'fire');
  expect(untrained).toMatchObject({ damageCenti: 0, cooldown: 28, refundCenti: 0, recoveryTicks: 5 });
  expect(magicSkillEffects(registry, { magic_fire_refund: 3, magic_fire_mastery: 4 }, 'fire')).toEqual(untrained);
  const legacy = { ...registry, skillTrees: new Map([...registry.skillTrees].filter(([, tree]) => tree.track !== 'magic')) };
  expect(magicSkillEffects(legacy, { magic_fire_mastery: 1 }, 'fire')).toEqual(untrained);
});

it('applies each branch to its own spell, within the base mana and recovery budgets', () => {
  for (const spell of ['fire', 'rain', 'wisp'] as const) {
    const ranks = Object.fromEntries(skillNodesForTrack('magic')
      .filter(node => node.id.startsWith(`magic_${spell}_`)).map(node => [node.id, node.maxRank]));
    const effects = magicSkillEffects(registry, ranks, spell);
    expect(effects.recoveryTicks).toBe(2);
    if (spell === 'rain') expect(effects).toMatchObject({ speed: 24, wideRain: true, refundCenti: 600, cooldown: 45 });
    if (spell === 'fire') expect(effects).toMatchObject({ damageCenti: 600, refundCenti: 300, cooldown: 22 });
    if (spell === 'wisp') expect(effects).toMatchObject({ lightTicks: 700, refundCenti: 150 });
    const other = spell === 'rain' ? 'wisp' : 'rain';
    expect(magicSkillEffects(registry, ranks, other)).toEqual(magicSkillEffects(registry, {}, other));
  }
});
