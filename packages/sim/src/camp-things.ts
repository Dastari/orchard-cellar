import type { CampThing } from './content/camp-things-definition.js';
import type { ObjectContentDefinition } from './content/object-definition.js';
import type { ContentRegistry } from './content/registry.js';

/** Rows of `world_placeable` that belong to the camps and not to a player: their tile is their number. */
export const CAMP_THING_ID_BASE = 3_500_000_000n;
const GRID = 8_192;
export const isCampThingId = (id: bigint): boolean => id >= CAMP_THING_ID_BASE && id < CAMP_THING_ID_BASE + BigInt(GRID * GRID);
export interface CampThingPlan extends CampThing { readonly id: bigint; readonly definition: ObjectContentDefinition; readonly lit: boolean }

const plans = new WeakMap<ContentRegistry, readonly CampThingPlan[]>();
/** Everything that stands with the people and camps of the content, the first claim to a tile first. */
export function campThingPlans(registry: ContentRegistry): readonly CampThingPlan[] {
  const known = plans.get(registry); if (known !== undefined) return known;
  const found = new Map<bigint, CampThingPlan>();
  for (const owner of [...registry.npcs.values(), ...registry.encounters.values()]) {
    if (owner.retired === true) continue;
    for (const thing of owner.things ?? []) {
      const definition = registry.objects.get(thing.object), id = CAMP_THING_ID_BASE + BigInt(thing.tileY * GRID + thing.tileX);
      if (definition === undefined || definition.retired === true || found.has(id)) continue;
      const lit = definition.components.states?.lit;
      found.set(id, { ...thing, id, definition, lit: lit?.type === 'bool' && lit.default });
    }
  }
  const all = Object.freeze([...found.values()]); plans.set(registry, all); return all;
}
