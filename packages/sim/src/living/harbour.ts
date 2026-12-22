import type { ContentRegistry } from '../content/registry.js';
import { activeHearthInteriors } from '../hearth-interiors.js';

// Native furniture anchors (bed x/y, personal storage x/y). Duty posts remain NPC homes.
export const harbourHomes = [
  ['cook', 'inn', [30, 13, 27, 12]],
  ['innkeeper', 'inn', [2, 13, 4, 12]],
  ['resident_gardener', 'garden-cottage', [11, 5, 13, 4]],
  ['resident_orchard', 'orchard-cottage', [12, 5, 14, 4]],
  ['furnisher', 'furnisher', [17, 5, 15, 4]],
  ['harbour_guide', 'inn', [2, 21, 4, 20]],
  ['resident_reader', 'inn', [30, 21, 27, 20]],
  ['archivist', 'guild', [11, 5, 13, 4]],
  ['carpenter', 'carpenter', [11, 5, 13, 4]],
  ['smith', 'smith', [8, 5, 10, 4]],
  ['storekeeper', 'general-store', [9, 5, 11, 4]],
  ['resident_farmer', 'barn', [12, 4, 14, 3]],
] as const;

export const kitchenHours = [14, 18] as const;

// Full definition IDs for tenants whose duty posts are outside Willowharbour.
// Each rents a private wing behind an existing two-way business or cottage door.
export const rentedHomes = [
  ['npc:farmer_bob', 'garden-cottage', [24, 14, 21, 13]],
  ['npc:fisherman_fin', 'carpenter', [24, 5, 21, 4]],
  ['npc:marlow', 'guild', [23, 5, 21, 4]],
  ['npc:delve_quartermaster', 'smith', [22, 5, 19, 4]],
] as const;

export const villageHomes = [
  ...harbourHomes.map(([role, site, anchors]) => [`npc:willow_${role}`, site, anchors] as const),
  ...rentedHomes,
];

// Resolve once per content revision. Older registries can lack an entire wing.
// Never grant its tenant access to another cupboard in the same building.
export function villageHousing(registry: ContentRegistry) {
  const interiors = activeHearthInteriors(registry);
  const owners = new Map<string, string>();
  const beds = new Set<string>();
  const assignments = villageHomes.flatMap(([id, site, [bx, by, sx, sy]]) => {
    const actor = registry.npcs.get(id);
    const interior = interiors.find((i) => i.kind === site);
    if (!actor || actor.retired || actor.mount || !interior) return [];
    const { spaceId, furniture } = interior;
    const bed = furniture.find((f) => f.tileX === bx && f.tileY === by && f.kind.endsWith('_bed'));
    const storage = furniture.find((f) => f.tileX === sx && f.tileY === sy && /_(cupboard|wardrobe)$/.test(f.kind));
    if (!bed || !storage) return [];
    const bedKey = spaceId + '/' + bed.id;
    const storageKey = spaceId + '/' + storage.id;
    if (beds.has(bedKey) || owners.has(storageKey)) throw Error('Shared private furniture at ' + site);
    beds.add(bedKey);
    owners.set(storageKey, actor.runtimeId);
    const household = id === 'npc:willow_cook' ? 'nell' : id === 'npc:willow_innkeeper' ? 'mara' : id;
    return [{ actor, runtimeId: actor.runtimeId, site, household, interior, bed, storage }];
  });
  const ownsStorage = (runtimeId: string, spaceId: number, fixtureId: string) =>
    owners.get(spaceId + '/' + fixtureId) === runtimeId;
  return { assignments, interiors, ownsStorage };
}
