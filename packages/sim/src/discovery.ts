import { statelessRoll, type SkillCheckSeedPart } from './checks.js';
import type { RecipeContentDefinition, TradeId } from './content/definitions.js';
import type { ContentRegistry } from './content/registry.js';

/** Whoever makes something by hand may see how a similar thing is made (wiki: Decisions/Craft-D7). What a bench does by
 * itself and every machine never discovers anything, so only the presses of a hand ask here. */
export interface DiscoveryChance {
  /** In a thousand, for the first piece of a kind. */ readonly first: number;
  /** In a thousand, for every later one. */ readonly later: number;
}
/** The numbers of `balance.json`. Without them, or with a row that is retired, nothing is discovered. */
export function discoveryChance(registry: Pick<ContentRegistry, 'balances'>): DiscoveryChance {
  const read = (id: string): number => {
    const row = registry.balances.get(`balance:${id}`), value = row !== undefined && row.retired !== true && 'value' in row ? row.value : 0;
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(1000, Math.max(0, Math.floor(value))) : 0;
  };
  return { first: read('trade_discovery_first_per_mille'), later: read('trade_discovery_later_per_mille') };
}

const STEPS = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
const stepOf = (registry: ContentRegistry, recipe: RecipeContentDefinition): number => STEPS.indexOf((registry.items.get(recipe.output.item)?.quality ?? 'common') as (typeof STEPS)[number]);
const slug = (id: string): string => id.slice('recipe:'.length);

/** What making a recipe may lead to: others of its family, as good as it or one step better. Goods of a trade that teach
 * nothing, such as nails, lead nowhere. */
export function leadsTo(registry: ContentRegistry, recipeId: string): readonly string[] {
  const made = registry.recipes.get(`recipe:${recipeId}`);
  if (made === undefined || made.retired === true || made.family === undefined || (made.trade !== undefined && made.experience === undefined)) return [];
  const step = stepOf(registry, made);
  return [...registry.recipes.values()].flatMap((other) => other.discoverable === true && other.retired !== true && other.id !== made.id && other.family === made.family
    && [0, 1].includes(stepOf(registry, other) - step) ? [slug(other.id)] : []).sort();
}

// The first rank doubles both chances. More ranks do not multiply the bonus again.
export const DISCOVERY_SKILLS: Readonly<Record<TradeId, string>> = {
  leather: 'leather_patterns', tailoring: 'tailor_silkcraft', woodwork: 'wood_joinery',
  jewels: 'jewel_goldsmith', smithing: 'smith_tempering',
};

export interface DiscoveryTry {
  readonly ranks?: Readonly<Record<string, number>>;
  readonly recipeId: string;
  /** Whether it was the first piece of its kind this character made. */ readonly first: boolean;
  readonly known: (recipeId: string) => boolean;
  readonly seedParts: readonly SkillCheckSeedPart[];
}
/** One press of a hand is one try, however many pieces it made. */
export function discover(registry: ContentRegistry, { recipeId, first, known, seedParts, ranks }: DiscoveryTry): string | null {
  const trade = registry.recipes.get('recipe:' + recipeId)?.trade;
  const trained = trade !== undefined && (ranks?.[DISCOVERY_SKILLS[trade]] ?? 0) > 0;
  const chance = discoveryChance(registry)[first ? 'first' : 'later'] * (trained ? 2 : 1);
  if (chance === 0 || statelessRoll([...seedParts, 'discovery.chance'], 1000) >= chance) return null;
  const open = leadsTo(registry, recipeId).filter((id) => !known(id));
  return open.length === 0 ? null : open[statelessRoll([...seedParts, 'discovery.which'], open.length)]!;
}
