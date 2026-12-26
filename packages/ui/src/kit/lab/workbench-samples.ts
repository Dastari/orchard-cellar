import { BASE_BACKPACK_CAPACITY, bootstrapContentRegistry, recipesShownByTrades } from '@orchard/sim';
import { workbenchView } from '../../game-host/workbench.js';
import type { OverworldUiInventorySlot } from '../../overworld-ui.js';
import { craftingRecipeBookEntries } from '../../recipe-book.js';
import type { UiCraftingRecipe, UiCraftingSnapshot } from '../components/crafting-frame.js';

const registry = bootstrapContentRegistry(), made: ReadonlySet<string> = new Set(['leather_cap', 'plank']);
const known = [...new Set(['planks', 'sticks', 'torch', 'workbench', 'fruit_press', 'leather_cap', ...recipesShownByTrades(registry, made)])];
const inventory: readonly OverworldUiInventorySlot[] = [['wood', 9], ['wood', 4], ['leather', 7], ['string', 5], ['plank', 12], ['stick', 6]].map(([itemKind, quantity], index) => ({ container: 'backpack', index, itemKind: itemKind as string, quantity: quantity as number }));
/** The workbench of somebody who has begun to work leather and wood, through the same code as in the game. */
export function uiLabWorkbench(empty = false): UiCraftingSnapshot {
  if (empty) return { recipes: [], selected: null, pattern: [], output: null };
  const entries = craftingRecipeBookEntries(['workbench'], inventory, BASE_BACKPACK_CAPACITY, known, registry);
  const view = workbenchView({ registry, entries, known, inventory, backpackCapacity: BASE_BACKPACK_CAPACITY, made, ranks: {}, stationNeeded: station => `Requires ${station.replaceAll('_', ' ')}`, skillNeeded: () => null });
  // What one could still find shows its shape and where to look.
  const toFind: UiCraftingRecipe = { id: 'raven_hood', label: 'Unknown hat', output: { itemKind: 'raven_hood', quantity: 1 }, group: 'leather', status: 'locked', unknown: ['Somebody teaches it for a job done.'] };
  return { ...view, recipes: [...view.recipes, toFind], selected: null, pattern: [], output: null };
}
/** Every item these lines show, so a renderer can load their pictures. */
export const uiLabWorkbenchItems = (): readonly string[] => { const { recipes, groups } = uiLabWorkbench(); return [...new Set([...groups!.map(({ itemKind }) => itemKind), ...recipes.flatMap(({ output, ingredients = [] }) => [output!.itemKind, ...ingredients.map(({ itemKind }) => itemKind)])])]; };
