import type { ContentRegistry } from '@orchard/sim';
import { runtimeItemHasTag, runtimeResourceDefinition } from '@orchard/sim/content/runtime';
import { fruitTreeForSeed } from '@orchard/sim/fruit-seeds';
import { yearAtCalendarTick } from '@orchard/sim/season-ticks';
import { farmStars } from '@orchard/sim/stars';
import { mayPrune, missingPosts } from '@orchard/sim/vines';

export interface TendedPlant { readonly kind: string; readonly definitionId?: string; readonly growthStage: number; readonly depleted: boolean }
export type PlantCare = 'feed' | 'prune';
/** What the thing in the hand does for a fruit tree or a vine; null for anything else. */
export function plantCareInHand(registry: ContentRegistry, itemKind: string): PlantCare | null {
  return runtimeItemHasTag(registry, itemKind, 'item.farming.compost') ? 'feed' : runtimeItemHasTag(registry, itemKind, 'tool.farming.prune') ? 'prune' : null;
}
export const PLANT_CARE_DONE: Readonly<Record<PlantCare, string>> = { feed: 'Compost dug in', prune: 'Pruned' };

/** The line for F beside a plant with compost or shears in the hand. The world decides it again. */
export function plantCarePrompt(
  registry: ContentRegistry, care: PlantCare, plant: TendedPlant, done: { readonly fedAtTick: bigint; readonly prunedYear: number } | null, authorityTick: bigint, calendarTick: bigint,
): string {
  const definition = runtimeResourceDefinition(registry, plant), name = (definition?.displayName ?? 'plant').toLowerCase(), rules = farmStars(registry);
  if (care === 'feed') {
    return rules !== null && done !== null && done.fedAtTick > 0n && authorityTick < done.fedAtTick + BigInt(rules.treeFoodTicks)
      ? `Compost still feeds the ${name}` : `[F] Feed the ${name} with compost`;
  }
  if (plant.depleted || plant.growthStage < 3) return `The ${name} is too young to prune`;
  if (definition?.fruitHarvest === undefined) return 'Nothing to prune here';
  if (!mayPrune(definition.fruitHarvest, calendarTick)) return definition.vine === undefined ? `Prune the ${name} in winter` : `Prune the ${name} when it bears no grapes`;
  return done !== null && done.prunedYear === yearAtCalendarTick(calendarTick) ? `The ${name} is pruned for this year` : `[F] Prune the ${name}`;
}

/** What planting this seed or cutting is called, and what it still lacks; null when it is no fruit tree. */
export function treePlantingPrompt(registry: ContentRegistry, seedKind: string, carried: (itemKind: string) => number): string | null {
  const tree = fruitTreeForSeed(registry, seedKind);
  if (tree === null) return null;
  if (tree.vine === undefined) return '[F] Plant tree seed';
  const missing = missingPosts(tree, carried);
  return missing.length === 0 ? '[F] Plant the vine and its posts'
    : `Posts and wire still need ${missing.map(({ itemKind, count }) => `${count} ${(registry.items.get(`item:${itemKind}`)?.displayName ?? itemKind).toLowerCase()}`).join(' and ')}`;
}
