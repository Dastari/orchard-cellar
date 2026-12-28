import { moonIsUpAt } from './crops.js';
import type { ResourceContentDefinition } from './content/resource-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { runtimeResourceDefinition } from './content/runtime.js';

/** One written place of a plant that grows wild. */
export interface WildPlantSite {
  readonly id: bigint;
  readonly tileX: number;
  readonly tileY: number;
  readonly definition: ResourceContentDefinition;
}

const SITES = new WeakMap<ContentRegistry, readonly WildPlantSite[]>();
export function wildPlantSites(registry: ContentRegistry): readonly WildPlantSite[] {
  const known = SITES.get(registry);
  if (known !== undefined) return known;
  const sites = [...registry.resources.values()].flatMap((definition) => (definition.retired === true ? []
    : (definition.wild?.sites ?? []).map(([id, tileX, tileY]) => ({ id: BigInt(id), tileX, tileY, definition }))));
  SITES.set(registry, sites);
  return sites;
}

/** Small plants scattered over the whole island. They give way: a camp or a farm may lie on them, and they come back when it is gone. */
export const isScattered = (definition: Pick<ResourceContentDefinition, 'tags'> | null | undefined): boolean => definition?.tags.includes('resource.scattered') === true;

/** A plant of the night is closed by day. Everything else is always open. */
export function resourceIsOpen(
  registry: ContentRegistry, resource: { readonly kind: string; readonly definitionId?: string }, calendarTick: bigint,
): boolean {
  return runtimeResourceDefinition(registry, resource)?.wild?.opens !== 'night' || moonIsUpAt(calendarTick);
}
