import { SenderError, table, t } from 'spacetimedb/server';
import { AUTHORITY_HZ, parseRecipeDefinition, untoldRecipeProblems, withRecipes, type ContentRegistry, type RecipeContentDefinition } from '@orchard/sim';

/**
 * Recipes told to nobody. Design: wiki `Roadmap/Ways to Learn a Recipe`, "Told to nobody".
 *
 * Private: `content_definition` is sent to everybody. These come from the private wiki at a release, and one of them is
 * sent only to a character who has found it (`own_untold_recipes`).
 */
export const untold_recipe = table({ name: 'untold_recipe' }, { id: t.string().primaryKey(), json: t.string() });
/** When a character whose last try came to nothing may try again. */
export const untold_try = table({ name: 'untold_try' }, { identity: t.identity().primaryKey(), nextTick: t.u64() });

export interface UntoldRow { readonly id: string; readonly json: string }
interface Recipes { readonly untold_recipe: { iter(): Iterable<UntoldRow>; readonly id: { find(id: string): UntoldRow | null } } }
interface Known<Who> { readonly player_known_recipe: { readonly by_identity: { filter(identity: Who): Iterable<{ readonly recipeId: string }> } } }

const parsed = new Map<string, RecipeContentDefinition>();
const read = ({ json }: UntoldRow): RecipeContentDefinition => {
  let recipe = parsed.get(json);
  if (recipe === undefined) parsed.set(json, recipe = parseRecipeDefinition(json));
  return recipe;
};
/** Without one that has since become a recipe of the content, which everybody can see. */
export const untoldRecipes = (db: Pick<Recipes, 'untold_recipe'>, registry: Pick<ContentRegistry, 'recipes'>): readonly RecipeContentDefinition[] => [...db.untold_recipe.iter()].map(read).filter(({ id }) => !registry.recipes.has(id));
/** The untold recipes this character has found. */
export function foundRecipeRows<Who>(db: Pick<Recipes['untold_recipe'], 'id'>, known: Known<Who>['player_known_recipe'], who: Who): UntoldRow[] {
  return [...known.by_identity.filter(who)].flatMap(({ recipeId }) => db.id.find(`recipe:${recipeId}`) ?? []);
}
/** The content as this character knows it: with the recipes they have found, and no word of the others. */
export const registryOfMaker = <Who>(db: Pick<Recipes, 'untold_recipe'> & Known<Who>, who: Who, registry: ContentRegistry): ContentRegistry =>
  withRecipes(registry, foundRecipeRows(db.untold_recipe, db.player_known_recipe, who).map(read));

export const tryPauseTicks = (registry: Pick<ContentRegistry, 'balances'>): bigint => {
  const row = registry.balances.get('balance:trade_try_pause_seconds'), seconds = row !== undefined && 'value' in row && typeof row.value === 'number' ? row.value : 0;
  return BigInt(Math.max(1, Math.round(seconds * AUTHORITY_HZ)));
};

/** Takes the list of a release. A recipe that is not in it stays, so nobody loses one they have found; `retired` takes one away on purpose. */
export function keepUntoldRecipes(db: Recipes & { readonly untold_recipe: { insert(row: UntoldRow): unknown; readonly id: { update(row: UntoldRow): unknown } } }, registry: ContentRegistry, json: string): void {
  let recipes: readonly RecipeContentDefinition[];
  try { recipes = (JSON.parse(json) as readonly unknown[]).map((entry) => parseRecipeDefinition(entry)); } catch { throw new SenderError('untold_recipes_unreadable'); }
  const problems = untoldRecipeProblems(registry, recipes);
  if (problems.length > 0) throw new SenderError(`untold_recipes_invalid:${problems.join('; ')}`);
  for (const recipe of recipes) {
    const row = { id: recipe.id, json: JSON.stringify(recipe) }, kept = db.untold_recipe.id.find(row.id);
    if (kept === null) db.untold_recipe.insert(row); else if (kept.json !== row.json) db.untold_recipe.id.update(row);
  }
}
