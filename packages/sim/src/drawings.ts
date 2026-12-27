/** A drawing: one sheet that teaches one recipe (wiki: Decisions/Craft-D7). There is one item for each quality, and the
 * recipe is written on the label of the stack, so a drawing can lie anywhere, be given away and be sold. */
import type { ContentRegistry } from './content/registry.js';
import { DRAWING_TAG, drawingItemId } from './content/loot-definition.js';
import { runtimeRecipeDefinition } from './content/runtime.js';
import type { RecipeDefinition } from './recipes.js';

export { DRAWING_TAG, drawingItemId };
/** What stands on the label of a drawing. Stars and makers of farm goods never look like this. */
export type DrawingLabel = `recipe:${string}`;
export const drawingLabel = (recipeId: string): DrawingLabel => `recipe:${recipeId.replace(/^recipe:/u, '')}`;

/** The recipe a stack teaches, or null when it is no drawing or nothing that still exists stands on it. */
export function drawnRecipe(registry: ContentRegistry, itemKind: string, label: string | undefined): RecipeDefinition | null {
  if (label === undefined || registry.items.get(`item:${itemKind}`)?.tags.includes(DRAWING_TAG) !== true) return null;
  const id = /^recipe:([a-z0-9]+(?:_[a-z0-9]+)*)$/u.exec(label)?.[1];
  return id === undefined ? null : runtimeRecipeDefinition(registry, id);
}
