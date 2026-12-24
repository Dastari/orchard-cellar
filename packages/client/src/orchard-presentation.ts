import type { ContentRegistry, OrchardHarvestResource } from '@orchard/sim';
import { runtimeResourceDefinition } from '@orchard/sim/content/runtime';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { hangingFruit, nextFruitTick, orchardFruitStatus } from '@orchard/sim/orchard-harvest';

/** Shared keyboard/touch prompt: pick one of the fruit that hang there, or count down to the next one.
 * Without a watch or a `clock` it says no more than that they ripen. */
export function orchardHarvestPrompt(
  registry: ContentRegistry, resource: OrchardHarvestResource, authorityTick: bigint, clock = true,
): string | null {
  const harvest = runtimeResourceDefinition(registry, resource)?.fruitHarvest;
  if (harvest === undefined) return null;
  const status = orchardFruitStatus(resource, harvest, authorityTick);
  // A picked or young tree has nothing to offer yet; say nothing rather than a standing negative prompt.
  if (status === 'depleted' || status === 'tree_immature') return null;
  if (status === 'fruit_ripening') {
    if (!clock) return 'Fruit ripening';
    const seconds = Math.ceil(Number((nextFruitTick(resource, harvest, authorityTick) ?? authorityTick) - authorityTick) / AUTHORITY_HZ);
    return `Fruit ripening - ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
  const fruit = registry.items.get(harvest.item)?.displayName ?? 'Fruit';
  return `[E] Pick ${fruit} (${hangingFruit(resource, harvest, authorityTick)} on the tree)`;
}

export function orchardHasFruit(registry: ContentRegistry, resource: OrchardHarvestResource, authorityTick: bigint): boolean {
  const harvest = runtimeResourceDefinition(registry, resource)?.fruitHarvest;
  return harvest !== undefined && hangingFruit(resource, harvest, authorityTick) > 0;
}
