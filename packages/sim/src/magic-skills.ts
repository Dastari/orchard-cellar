import type { ContentRegistry } from './content/registry.js';
import { spells, type Spell } from './pixel-magic.js';
import { trainedSkillCapabilities } from './skill-effects.js';

/** Snapshot training at release. Scrolls always use the untrained rules. */
export function magicSkillEffects(
  registry: ContentRegistry, ranks: Readonly<Record<string, number>>, spell: Spell,
) {
  const trained = trainedSkillCapabilities(registry, ranks);
  const mastery = Math.min(spell === 'wisp' ? 1 : 3, trained.get(`magic_${spell}_mastery`) ?? 0);
  const tempo = Math.min(3, trained.get(`magic_${spell}_tempo`) ?? 0);
  const refund = Math.min(3, trained.get(`magic_${spell}_refund`) ?? 0);
  const recovery = Math.min(3, trained.get(`magic_${spell}_recovery`) ?? 0);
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
