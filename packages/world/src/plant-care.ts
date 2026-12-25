import type { ContentRegistry } from '@orchard/sim/content/registry';
import { farmStars } from '@orchard/sim/stars';
import { runtimeItemHasTag } from '@orchard/sim/content/runtime';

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
