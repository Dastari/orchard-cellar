import type { ContentRegistry } from './content/registry.js';
import { spells, type Spell } from './pixel-magic.js';
import { trainedSkillCapabilities } from './skill-effects.js';

export interface MagicSpellTraining { readonly mastery: number; readonly tempo: number; readonly refund: number; readonly recovery: number }

/** Snapshot training at release. Scrolls always use the untrained rules. */
export function magicSkillEffects(
  registry: ContentRegistry, ranks: Readonly<Record<string, number>>, spell: Spell,
) {
  const trained = trainedSkillCapabilities(registry, ranks);
  return magicSpellEffects(spell, {
    mastery: trained.get(`magic_${spell}_mastery`) ?? 0, tempo: trained.get(`magic_${spell}_tempo`) ?? 0,
    refund: trained.get(`magic_${spell}_refund`) ?? 0, recovery: trained.get(`magic_${spell}_recovery`) ?? 0,
  });
}

/** What a spell does at the given ranks. The skill window shows the same numbers. */
export function magicSpellEffects(spell: Spell, ranks: MagicSpellTraining) {
  const mastery = Math.min(spell === 'wisp' ? 1 : 3, ranks.mastery), tempo = Math.min(3, ranks.tempo);
  const refund = Math.min(3, ranks.refund), recovery = Math.min(3, ranks.recovery);
  return {
    refundCenti: refund * { fire: 100, rain: 200, wisp: 50 }[spell],
    cooldown: spells[spell].cooldown - (spell === 'fire' ? tempo * 2 : spell === 'rain' ? mastery * 5 : 0),
    recoveryTicks: 5 - recovery,
    speed: 12 + (spell === 'rain' ? tempo * 4 : 0),
    damageCenti: spell === 'fire' ? mastery * 200 : 0,
    wideRain: spell === 'rain' && mastery === 3,
    lightTicks: 200 + (spell === 'wisp' ? mastery * 200 + tempo * 100 : 0),
  };
}
