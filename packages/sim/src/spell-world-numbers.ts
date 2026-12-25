import type { ContentRegistry } from './content/registry.js';
import { FAIR_WIND_EFFECT } from './sailing-skills.js';

/** The numbers of magic that belong to no single spell: what happens when elements meet, and what helps against eyes. */
export interface SpellWorldNumbers {
  /** A wet enemy that cold strikes stands still for this long. */ readonly freezeTicks: number;
  /** A wet enemy that lightning strikes falls for this long. */ readonly joltTicks: number;
  /** One enemy is frozen or felled like this once in this time, so nobody is held for ever. */ readonly restTicks: number;
  /** Fire in tall grass: how long, how often it bites, how much, and how many tiles round the one that caught. */
  readonly burnTicks: number; readonly burnEvery: number; readonly burnCenti: number; readonly spread: number;
  /** For this long everybody sees whoever strikes out of the mist. */ readonly revealTicks: number;
  /** How much faster a boat goes with Fair Wind; a sail by twice that. */ readonly fairWindPercent: number;
}
type Balances = Pick<ContentRegistry, 'balances'>;
const known = new WeakMap<Balances, SpellWorldNumbers>();
export function spellWorldNumbers(registry: Balances): SpellWorldNumbers {
  let numbers = known.get(registry);
  if (numbers === undefined) {
    const read = (id: string, usual: number, least = 1): number => {
      const row = registry.balances.get(`balance:${id}`), value = row !== undefined && row.retired !== true && 'value' in row ? row.value : undefined;
      return typeof value === 'number' && value >= least ? value : usual;
    };
    known.set(registry, numbers = {
      freezeTicks: read('element_freeze_ticks', 30, 0), joltTicks: read('element_jolt_ticks', 14, 0), restTicks: read('element_rest_ticks', 200),
      burnTicks: read('grass_fire_ticks', 80), burnEvery: read('grass_fire_every_ticks', 10), burnCenti: read('grass_fire_damage_centi', 100), spread: read('grass_fire_spread_tiles', 1, 0),
      revealTicks: read('mist_reveal_ticks', 60, 0), fairWindPercent: read('fair_wind_boat_percent', 8, 0),
    });
  }
  return numbers;
}

/** What Fair Wind, a spell that was called on the quay, gives a boat now: 0 without it. */
export function fairWindPercent(registry: Balances, effects: Iterable<{ readonly effectKind: string; readonly expiresTick: bigint }>, tick: bigint): number {
  for (const { effectKind, expiresTick } of effects) if (effectKind === FAIR_WIND_EFFECT && expiresTick > tick) return spellWorldNumbers(registry).fairWindPercent;
  return 0;
}
