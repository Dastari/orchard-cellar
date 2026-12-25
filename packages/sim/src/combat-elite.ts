import { statelessRoll } from './checks.js';
import type { CombatAbilityContentDefinition } from './content/combat-ability-definition.js';
import type { ContentRegistry } from './content/registry.js';
import type { EncounterRewardProfile } from './outdoor-encounters.js';

/**
 * Elites (wiki: Systems/Enemy Abilities#Elites): an ordinary enemy with one ability more, more Health, a harder blow and
 * better drops. Abilities with `elite` may be given to one; the drawing of the enemy and its own way to fight stay.
 */
export interface EliteBalance {
  readonly chance: number;
  readonly health: number; readonly damage: number; readonly experience: number;
  readonly draws: number;
}
const USUAL: EliteBalance = { chance: 300, health: 2500, damage: 1300, experience: 3000, draws: 1 };
/** The rows `balance:elite_*`, by the field they fill. */
export const ELITE_BALANCE_ROWS: Readonly<Record<keyof EliteBalance, string>> = {
  chance: 'elite_chance', health: 'elite_health', damage: 'elite_damage', experience: 'elite_experience', draws: 'elite_extra_draws',
};
export function eliteBalance(registry: Pick<ContentRegistry, 'balances'>): EliteBalance {
  const read = (field: keyof EliteBalance): number => {
    const row = registry.balances.get(`balance:${ELITE_BALANCE_ROWS[field]}`), value = row !== undefined && row.retired !== true && 'value' in row ? row.value : undefined;
    return typeof value === 'number' && value >= 0 ? value : USUAL[field];
  };
  return { chance: read('chance'), health: read('health'), damage: read('damage'), experience: read('experience'), draws: read('draws') };
}

/** Where a camp stands, as far as elites ask: no zone, no elites by chance. */
export interface ElitePlace { readonly campId: string; readonly slot: number; readonly generation: bigint; readonly seed: number; readonly biome: string | undefined }
/** Which ability makes this one an elite, if any. Drawn once when a camp appears, so everybody meets the same, and a camp
 * that is put back in the middle of its life is the same again. */
export function eliteAbility(registry: ContentRegistry, place: ElitePlace): CombatAbilityContentDefinition | null {
  if (place.biome === undefined) return null;
  const seed = ['elite', place.seed, place.campId, place.generation, place.slot];
  if (statelessRoll(seed, 10_000) >= eliteBalance(registry).chance) return null;
  const abilities = [...registry.combatAbilities.values()].filter(({ retired, elite }) => retired !== true && elite !== undefined
    && (elite.biomes === undefined || elite.biomes.includes(place.biome!)));
  return abilities[statelessRoll([...seed, 'ability'], Math.max(1, abilities.length))] ?? null;
}
/** What a camp pays with this many elites among its members: each brings its share of the experience anew, and draws again
 * from what the camp has. The drops of a reward are at most sixteen. */
export function eliteReward(balance: EliteBalance, reward: EncounterRewardProfile, elites: number, members: number): EncounterRewardProfile {
  if (elites === 0) return reward;
  const again = Array.from({ length: Math.floor(balance.draws * elites) }, () => reward.drops).flat();
  return {
    revision: `${reward.revision}+elite${elites}`, combatExperience: Math.round(reward.combatExperience * (1 + (balance.experience / 1000 - 1) * elites / members)),
    drops: [...reward.drops, ...again].slice(0, 16),
  };
}
