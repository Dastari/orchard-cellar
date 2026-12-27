import type { ContentRegistry, TradeId } from '@orchard/sim';
import { recipesShownByTrades, tradesBegun } from '@orchard/sim/recipe-ways';
import { TRADE_NAMES, madeItemKinds } from '@orchard/sim/trades';

export interface KnownRecipesSource {
  readonly registry: ContentRegistry;
  readonly identity: string | null;
  /** Whether the rows of this character have come. Before that nothing is news. */ readonly ready: boolean;
  readonly knownRecipes: Iterable<{ readonly recipeId: string; /** How it was learned. */ readonly sourceKind?: string }> & { readonly revision?: number };
  /** `player_industry.machineKinds`: the same array until the row changes. */ readonly record: readonly string[];
}
export interface KnownRecipesView {
  /** What the recipe book shows: the recipes learned one by one, and those of the trades this character has begun. */
  readonly ids: readonly string[];
  readonly made: ReadonlySet<string>;
}

/** What the recipe book shows. The world works out the same by the same rule, so nothing about it is sent. The answer
 * stays the same object while nothing in it changed. */
export class KnownRecipesMemo {
  private key: readonly unknown[] = [];
  private view: KnownRecipesView = { ids: [], made: new Set() };
  private begun: { readonly identity: string | null; readonly trades: ReadonlySet<TradeId>; readonly learned: ReadonlySet<string> } | null = null;
  /** `tell` hears one sentence when a trade begins and the book shows more, and when something was worked out by hand or
   * read from a drawing. What a quest, a book or a merchant teaches has its own words elsewhere. */
  constructor(private readonly tell: (words: string) => void) {}

  read({ registry, identity, ready, knownRecipes, record }: KnownRecipesSource): KnownRecipesView {
    const key = [registry, identity, ready, knownRecipes.revision ?? knownRecipes, record];
    if (key.length === this.key.length && key.every((part, index) => part === this.key[index])) return this.view;
    this.key = key;
    const learned = new Set([...knownRecipes].map(({ recipeId }) => recipeId)), made = madeItemKinds(record);
    this.view = { ids: [...new Set([...learned, ...recipesShownByTrades(registry, made)])], made };
    if (!ready) { this.begun = null; return this.view; }
    const trades = tradesBegun(registry, made), before = this.begun?.identity === identity ? this.begun : null;
    this.begun = { identity, trades: new Set(trades), learned };
    if (before === null) return this.view;
    for (const { recipeId, sourceKind } of knownRecipes) {
      const words = sourceKind === 'discovery' || sourceKind === 'try' ? 'You worked out how to make' : sourceKind?.startsWith('drawing_') === true ? 'You can now make' : null;
      if (words !== null && !before.learned.has(recipeId)) this.tell(`${words}: ${registry.items.get(registry.recipes.get(`recipe:${recipeId}`)?.output.item ?? 'item:')?.displayName ?? recipeId}`);
    }
    for (const trade of trades.filter((each) => !before.trades.has(each))) {
      const others = new Set(recipesShownByTrades(registry, new Set([...made].filter((kind) => tradesBegun(registry, new Set([kind])).every((each) => each !== trade)))));
      const fresh = this.view.ids.filter((id) => !learned.has(id) && !others.has(id)).length;
      if (fresh > 0) this.tell(`${TRADE_NAMES[trade]}: ${fresh} more ${fresh === 1 ? 'recipe stands' : 'recipes stand'} in your list`);
    }
    return this.view;
  }
}
