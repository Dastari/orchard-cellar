import type { ContentRegistry } from './content/registry.js';
import type { RecipeDefinition } from './recipes.js';
import { runtimeSpecializationRankTotal } from './skill-trees.js';
import { labelStars, mixedLabel, STARS_MAXIMUM, takesStars, writeLabel } from './stars.js';

/** Stars for what the trades make (wiki: Systems/Trades). They come from skill and material, never from luck, so the
 * bench can say before the work what will come out. Shops pay the same for every star; people who order may ask for
 * some. The numbers are balance rows of the group `trades`. */

/** Goods with this tag carry the stars of the hand that made them. */
export const TRADE_STARS_TAG = 'stars.trade';

export interface TradeStarRules {
  /** The ranks in a trade that give its work the first, the second and the third star. */
  readonly ranks: readonly number[];
  /** How much of the average stars of the goods goes into the piece, in percent. */
  readonly materialPercent: number;
}

export function tradeStarRules(registry: Pick<ContentRegistry, 'balances'>): TradeStarRules {
  const read = (id: string, usual: number): number => {
    const row = registry.balances.get(`balance:${id}`);
    const value = row !== undefined && row.retired !== true && 'value' in row ? row.value : undefined;
    return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? value : usual;
  };
  return {
    ranks: [read('trade_star_ranks_one', 3), read('trade_star_ranks_two', 6), read('trade_star_ranks_three', 10)],
    materialPercent: read('trade_star_material_percent', 67),
  };
}

type StarRegistry = Pick<ContentRegistry, 'balances' | 'items' | 'skillTrees'>;
type UsedGoods = readonly { readonly itemKind: string; readonly quantity: number; readonly label?: string }[];

/** The label of a finished piece. Goods of a trade: the stars of the skilled hand and of the goods. All else: as mixed. */
export function madeLabel(
  registry: StarRegistry, recipe: Pick<RecipeDefinition, 'output' | 'trade'>, used: UsedGoods, ranks: Readonly<Record<string, number>> = {},
): string | undefined {
  const { itemKind } = recipe.output;
  if (registry.items.get(`item:${itemKind}`)?.tags.includes(TRADE_STARS_TAG) !== true) return mixedLabel(registry, itemKind, used);
  if (!takesStars(registry, itemKind)) return undefined;
  const rules = tradeStarRules(registry), learned = recipe.trade === undefined ? 0 : runtimeSpecializationRankTotal(registry, ranks, recipe.trade);
  const hand = rules.ranks.filter((step) => learned >= step).length;
  const goods = used.filter((stack) => stack.quantity > 0 && takesStars(registry, stack.itemKind)), count = goods.reduce((sum, { quantity }) => sum + quantity, 0);
  const stars = goods.reduce((sum, { quantity, label }) => sum + quantity * labelStars(label), 0);
  return writeLabel({ stars: Math.min(STARS_MAXIMUM, hand + (count === 0 ? 0 : Math.floor(stars / count * rules.materialPercent / 100))) });
}
