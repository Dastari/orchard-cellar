import type { ContentRegistry } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

type ReadBooksDb = Pick<Context['db'], 'player_known_recipe' | 'player_statistic'>;

/** Counts every book of recipes a character has read, one row for each kind of book. */
export const BOOKS_READ_STATISTIC = 'recipe_books_read';

/**
 * A book of plans can get more recipes after a character read it. They follow for nothing, so nobody has to buy the same
 * book twice. Only books counted as read teach here, and nothing is ever taken away: a recipe that has left its book
 * stays known. Returns how many recipes are new, for the statistic of the caller.
 */
export function learnRecipesAddedToReadBooks(db: ReadBooksDb, identity: Context['sender'], registry: ContentRegistry, tick: bigint): number {
  const player = identity.toHexString();
  let learned = 0;
  for (const { statisticKind, subjectKind: book, value } of [...db.player_statistic.by_identity.filter(identity)]) {
    if (statisticKind !== BOOKS_READ_STATISTIC || value === 0n) continue;
    const effects = registry.items.get(`item:${book}`)?.onUse.flatMap(action => action.effects) ?? [];
    for (const definitionId of effects.flatMap(effect => 'learnRecipes' in effect ? effect.learnRecipes : [])) {
      const definition = registry.definitions.get(definitionId as never), recipeId = definitionId.slice(definitionId.indexOf(':') + 1), id = `${player}:${recipeId}`;
      if (definition === undefined || definition.retired === true || db.player_known_recipe.id.find(id) !== null) continue;
      db.player_known_recipe.insert({ id, identity, recipeId, learnedAtTick: tick, sourceKind: book });
      learned += 1;
    }
  }
  return learned;
}
