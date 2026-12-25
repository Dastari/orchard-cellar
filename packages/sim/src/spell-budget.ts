import type { SpellContentDefinition } from './content/spell-definition.js';
import { spellNumbers } from './spell-book.js';

/** What a point of Mana may buy (wiki: Roadmap/Spellbook, "The budget"). The numbers are those of
 * `tools/data/spellbook.json` in the wiki; a mage has 10 Intelligence and no skill. */
export const SPELL_BUDGET = {
  /** Damage on one enemy, with burn, jump and hold. */ single: 1.55,
  /** Damage on each enemy of an area, and on all of them. */ areaEach: .7, areaAll: 3,
  /** Health given back or kept. */ heal: 1.05,
  /** Seconds an enemy is held, and the part of the time one enemy may be held. */ holdPerMana: .28, holdShare: .35,
  /** Seconds in which no blow at all comes through, and the part of the time a guard may stand. */ guardPerMana: .16, guardShare: .5,
  /** Damage of a servant while it stays. */ servant: 1.5,
  /** Tiles a spell may move a person without a stone. */ moveTiles: 5,
  /** What a new mage has. */ mana: 100,
  /** What a second of holding is worth in damage. */ holdDamage: 5,
} as const;
const INTELLIGENCE = 10, TICKS = 20, WORDS = {
  single: 'damage per Mana', areaEach: 'damage per enemy and Mana', areaAll: 'damage per Mana on all', heal: 'Health per Mana',
  holdPerMana: 'seconds held per Mana', holdShare: 'of the time held', guardPerMana: 'seconds without a blow per Mana', guardShare: 'of the time guarded', servant: 'damage per Mana', moveTiles: 'tiles moved', mana: 'Mana',
} as const;

/** Where a row asks for more than the budget allows. */
export function spellBudgetIssues(row: SpellContentDefinition): readonly string[] {
  const n = spellNumbers(row), issues: string[] = [], mana = n.manaCenti / 100, per = (value: number) => value / Math.max(1, mana);
  const check = (rule: keyof typeof WORDS, value: number) => {
    if (value > SPELL_BUDGET[rule] + 1e-9) issues.push(`${value.toFixed(2)} ${WORDS[rule]}, at most ${SPELL_BUDGET[rule]}`);
  };
  const hit = (n.damageCenti + n.damagePerIntCenti * INTELLIGENCE) / 100, held = (n.holdTicks + n.slowTicks * n.slowPercent / 100) / TICKS, targets = Math.max(1, n.targets);
  check('mana', mana);
  if (hit > 0 && row.harms !== true) issues.push('does damage but is not marked as harmful');
  switch (row.budget) {
    case 'single': check('single', per(hit + (n.burnCenti * n.burns + n.jumpCenti * Math.max(0, targets - 1)) / 100 + held * SPELL_BUDGET.holdDamage)); break;
    case 'area': check('areaEach', per(hit)); check('areaAll', per(hit * targets)); check('single', per(hit * Math.max(1, n.strikesPerTarget)));
      if (n.fells) check('holdPerMana', per(n.fallTicks / TICKS * targets));
      break;
    case 'heal': check('heal', per((n.healCenti + n.jumpCenti * Math.max(0, targets - 1)) / 100)); break;
    case 'hold': check('holdPerMana', per(held * targets)); check('holdShare', n.holdTicks / Math.max(1, n.cooldownTicks)); break;
    case 'guard': {
      // Without a percentage it stops everything it is meant for: every shot.
      const seconds = n.durationTicks / TICKS;
      if (n.guardPercent > 0) check('guardPerMana', per(seconds * n.guardPercent / 100));
      else check('guardPerMana', per(seconds) / 3);
      check('guardShare', n.durationTicks / Math.max(1, n.cooldownTicks));
      break;
    }
    case 'servant':
      check('servant', per(n.durationTicks / Math.max(1, n.strikeEveryTicks) * hit));
      if (n.durationTicks > n.cooldownTicks) issues.push('servants would pile up');
      break;
    case 'move': check('moveTiles', n.range / 16); break;
    case 'help': if (hit > 0 || n.healCenti > 0 || held > 0) issues.push('hits, heals or holds, so it needs the budget for that'); break;
  }
  return issues;
}
