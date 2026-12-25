import type { ContentRegistry } from '@orchard/sim/content/registry';
import { farmStars, prunedNow } from '@orchard/sim/stars';
import { runtimeItemHasTag } from '@orchard/sim/content/runtime';
import type { ResourceContentDefinition } from '@orchard/sim/content/resource-definition';
import { yearAtCalendarTick } from '@orchard/sim/season-ticks';
import { mayPrune } from '@orchard/sim/vines';

/** Care for trees and vines that bear fruit for years. The stars of their fruit follow from it (`stars.ts` in the rules). */
export interface PlantCareRow {
  readonly resourceId: bigint; readonly spaceId: number; readonly chunkX: number; readonly chunkY: number;
  readonly fedAtTick: bigint; readonly prunedYear: number;
}
export interface CaredPlant { readonly id: bigint; readonly spaceId: number; readonly chunkX: number; readonly chunkY: number }

/** Compost is dug in round the foot. Null when the one before still feeds it. */
export function plantFed(registry: ContentRegistry, plant: CaredPlant, before: PlantCareRow | null, tick: bigint): PlantCareRow | null {
  const rules = farmStars(registry);
  if (rules === null || (before !== null && before.fedAtTick > 0n && tick < before.fedAtTick + BigInt(rules.treeFoodTicks))) return null;
  return { resourceId: plant.id, spaceId: plant.spaceId, chunkX: plant.chunkX, chunkY: plant.chunkY, prunedYear: before?.prunedYear ?? 0, fedAtTick: tick };
}

export const feedsPlants = (registry: ContentRegistry, itemKind: string): boolean => runtimeItemHasTag(registry, itemKind, 'item.farming.compost');
export const cutsPlants = (registry: ContentRegistry, itemKind: string): boolean => runtimeItemHasTag(registry, itemKind, 'tool.farming.prune');

/** Cut back in its rest. What is cut off a vine grows again elsewhere; that of a tree is a stick. */
export function plantPruned(
  registry: ContentRegistry, plant: CaredPlant & { readonly growthStage: number; readonly depleted: boolean; readonly definition: ResourceContentDefinition },
  before: PlantCareRow | null, calendarTick: bigint,
): { readonly care: PlantCareRow; readonly gives: string } | { readonly refusal: 'plant_not_grown' | 'plant_not_resting' | 'plant_already_pruned' } {
  const { definition } = plant, year = yearAtCalendarTick(calendarTick);
  if (plant.depleted || plant.growthStage < 3) return { refusal: 'plant_not_grown' };
  if (definition.fruitHarvest === undefined || !mayPrune(definition.fruitHarvest, calendarTick)) return { refusal: 'plant_not_resting' };
  if (before !== null && before.prunedYear === year && prunedNow(registry, before.prunedYear, calendarTick)) return { refusal: 'plant_already_pruned' };
  return { gives: definition.vine === undefined || definition.seedItem === undefined ? 'stick' : definition.seedItem.slice('item:'.length),
    care: { resourceId: plant.id, spaceId: plant.spaceId, chunkX: plant.chunkX, chunkY: plant.chunkY, fedAtTick: before?.fedAtTick ?? 0n, prunedYear: year } };
}
