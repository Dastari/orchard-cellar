import { madeItemKinds, recipeShownByTrade, type ContentRegistry } from '@orchard/sim';
import type { WorldReducerContext as Context } from './index.js';

/** Check the permanent record at the write, independently of what the book currently displays. */
export function learnRecipeOnce(ctx: Context, recipeId: string, learnedAtTick: bigint, sourceKind: string): boolean {
  const identity = ctx.sender, id = `${identity.toHexString()}:${recipeId}`;
  if (ctx.db.player_known_recipe.id.find(id) !== null) return false;
  ctx.db.player_known_recipe.insert({ id, identity, recipeId, learnedAtTick, sourceKind });
  return true;
}

/** Whether a character's recipe book shows a recipe: it was learned, or the trade it belongs to has been begun. The
 * client works out the same for the picture, but only this answer lays goods on the grid. */
export function recipeBookShows(db: Pick<Context['db'], 'player_known_recipe' | 'player_industry'>, identity: Context['sender'], registry: ContentRegistry, recipeId: string): boolean {
  return db.player_known_recipe.id.find(`${identity.toHexString()}:${recipeId}`) !== null
    || recipeShownByTrade(registry, recipeId, madeItemKinds(db.player_industry.identity.find(identity)?.machineKinds ?? []));
}
