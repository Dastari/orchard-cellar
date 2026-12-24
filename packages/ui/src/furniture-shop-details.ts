import { sentenceCase } from './wording.js';
import type { ContentRegistry } from '@orchard/sim';
import { hearthFurnitureDefinition } from '@orchard/sim/hearth-furniture-state';

/** Resolve plans by their authored recipe edge, never by a naming convention. */
export function furnitureShopDetails(registry: ContentRegistry | undefined, offeredKind: string) {
  if (!registry) return null;
  const offered = registry.items.get(`item:${offeredKind}`);
  if (!offered || offered.retired) return null;
  const taught = offered.onUse.flatMap(action => action.effects.flatMap(effect => 'learnRecipes' in effect ? effect.learnRecipes : []));
  const planRecipe = taught.map(id => registry.recipes.get(id)).find(recipe => recipe && !recipe.retired
    && hearthFurnitureDefinition(registry, recipe.output.item.slice(5)) !== null);
  const itemKind = planRecipe?.output.item.slice(5) ?? offeredKind;
  const eligible = hearthFurnitureDefinition(registry, itemKind);
  if (!eligible) return null;
  const recipe = planRecipe ?? [...registry.recipes.values()].find(candidate => !candidate.retired && candidate.output.item === eligible.item.id);
  const materials = new Map<string, number>();
  if (recipe?.recipeKind === 'shapeless') for (const input of recipe.inputs) materials.set(input.item, (materials.get(input.item) ?? 0) + input.count);
  else if (recipe?.recipeKind === 'shaped') for (const row of recipe.pattern) for (const id of row) if (id) materials.set(id, (materials.get(id) ?? 0) + 1);
  const layer = eligible.shape.alsoOnTable ? 'On the floor or a table' : { floor: 'Floor — walkable', standing: 'Floor-standing', tabletop: 'Requires a table', wall: 'Front-facing wall' }[eligible.shape.layer];
  return { itemKind, name: offered.displayName, isPlan: planRecipe !== undefined,
    lines: [planRecipe ? 'Recipe plan' : 'Finished furniture', `${eligible.shape.width} x ${eligible.shape.height} tiles`, layer,
      ...(planRecipe ? ['Teaches a reusable recipe'] : []),
      ...(recipe ? [...(recipe.stationRequirement ? [`${sentenceCase(recipe.stationRequirement.objectTag.replace('station.', ''))} required`] : []),
        'Crafting materials', ...[...materials].map(([id, count]) => `${count} ${registry.items.get(id)?.displayName ?? id.slice(5)}`)] : ['No crafting recipe'])],
  };
}
