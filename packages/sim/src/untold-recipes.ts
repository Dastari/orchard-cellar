import type { RecipeContentDefinition } from './content/definitions.js';
import { legacyRecipe } from './content/compiled-projection.js';
import type { ContentRegistry } from './content/registry.js';
import type { ContainerSnapshot } from './item-containers.js';
import { recipeGridStacks, recipeMatches } from './recipes.js';

/**
 * Recipes told to nobody (wiki: Decisions/Craft-D7). The whole content goes to every client, so such a recipe is not in
 * it: the world alone has it, from the private wiki, and a character's client is sent it once that character has found it.
 * This repository can be read by everybody, so here stands only the rule.
 */
const slug = (id: string): string => id.slice(id.indexOf(':') + 1);

/** The content with some of these recipes in it, for one character. The same object while there are none. */
export function withRecipes(registry: ContentRegistry, recipes: readonly RecipeContentDefinition[]): ContentRegistry {
  const added = recipes.filter(({ id, retired }) => retired !== true && !registry.recipes.has(id));
  if (added.length === 0) return registry;
  return { ...registry, recipes: new Map([...registry.recipes, ...added.map((recipe) => [recipe.id, recipe] as const)]),
    compiled: { ...registry.compiled, recipes: { ...registry.compiled.recipes, ...Object.fromEntries(added.map((recipe) => [slug(recipe.id), legacyRecipe(recipe)])) } } };
}

/** The untold recipe these goods are laid out for, or null. There is no answer in between: nobody learns how near they were. */
export function untoldRecipeAt(recipes: readonly RecipeContentDefinition[], grid: ContainerSnapshot): RecipeContentDefinition | null {
  const slots = grid.slots.slice(0, grid.capacity);
  return recipes.find((recipe) => recipe.retired !== true && recipeMatches(legacyRecipe(recipe), slots)) ?? null;
}

const goodsOf = (recipe: RecipeContentDefinition): readonly string[] => recipe.recipeKind === 'shaped' ? recipe.pattern.flat().filter((id) => id !== null) : recipe.inputs.map(({ item }) => item);
/** Why these cannot be untold recipes. The answer goes to whoever writes them, and names places in the list, never a recipe. */
export function untoldRecipeProblems(registry: ContentRegistry, recipes: readonly RecipeContentDefinition[]): readonly string[] {
  return recipes.flatMap((recipe, at) => {
    const problem = (words: string): string => `${at + 1}: ${words}`;
    const lost = [recipe.output.item, ...goodsOf(recipe)].some((id) => { const item = registry.items.get(id); return item === undefined || item.retired === true; });
    const laid = recipeGridStacks(legacyRecipe(recipe), 9, () => 1), told = laid !== null && Object.values(registry.compiled.recipes).some((other) => registry.recipes.get(`recipe:${other.id}`)?.retired !== true && recipeMatches(other, laid));
    return [
      ...(registry.recipes.has(recipe.id) || recipes.findIndex(({ id }) => id === recipe.id) !== at ? [problem('there is a recipe with this id already')] : []),
      ...(lost ? [problem('names an item that does not exist')] : []),
      ...(laid === null ? [problem('does not fit the nine places')] : []),
      ...(told ? [problem('the same goods make something everybody can see')] : []),
      ...(recipe.unlockHint !== undefined || recipe.discoverable === true || recipe.requiresKnowledge === true || recipe.skillRequirement !== undefined || recipe.tradeRanks !== undefined ? [problem('is found by trying alone: no book, no discovery, no knowledge and no skill needed first')] : []),
      ...(recipe.workSeconds !== undefined || recipe.waitSeconds !== undefined || recipe.blows !== undefined ? [problem('is made at once')] : []),
    ];
  });
}
