import type { ContentRegistry, OrchardHarvestResource } from '@orchard/sim';
import type { CalendarLead } from '@orchard/sim/calendar-pace';
import { runtimeResourceDefinition } from '@orchard/sim/content/runtime';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { hangingFruit, nextFruitTick, orchardFruitStatus } from '@orchard/sim/orchard-harvest';

/** Shared keyboard/touch prompt: pick one of the fruit that hang there, or count down to the next one.
 * Without a watch or a `clock` it says no more than that they ripen. */
export function orchardHarvestPrompt(
  registry: ContentRegistry, resource: OrchardHarvestResource, authorityTick: bigint, clock = true, calendarOffset: CalendarLead = 0n,
): string | null {
  const harvest = runtimeResourceDefinition(registry, resource)?.fruitHarvest;
  if (harvest === undefined) return null;
  const status = orchardFruitStatus(resource, harvest, authorityTick, calendarOffset);
  // A picked or young tree has nothing to offer yet; say nothing rather than a standing negative prompt.
  if (status === 'depleted' || status === 'tree_immature') return null;
  if (status === 'fruit_out_of_season') return `${runtimeResourceDefinition(registry, resource)!.displayName} bears in ${harvest.seasons!.join(' and ')}`;
  if (status === 'fruit_ripening') {
    if (!clock) return 'Fruit ripening';
    const seconds = Math.ceil(Number((nextFruitTick(resource, harvest, authorityTick, calendarOffset) ?? authorityTick) - authorityTick) / AUTHORITY_HZ);
    return `Fruit ripening - ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
  const fruit = registry.items.get(harvest.item)?.displayName ?? 'Fruit';
  return `[E] Pick ${fruit} (${hangingFruit(resource, harvest, authorityTick, calendarOffset)} on the ${runtimeResourceDefinition(registry, resource)!.vine === undefined ? 'tree' : 'vine'})`;
}

export function orchardHasFruit(registry: ContentRegistry, resource: OrchardHarvestResource, authorityTick: bigint, calendarOffset: CalendarLead = 0n): boolean {
  const harvest = runtimeResourceDefinition(registry, resource)?.fruitHarvest;
  return harvest !== undefined && hangingFruit(resource, harvest, authorityTick, calendarOffset) > 0;
}
