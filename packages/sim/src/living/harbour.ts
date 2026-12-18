import type { ContentRegistry } from '../content/registry.js';
import { activeHearthInteriors } from '../hearth-interiors.js';

// Native furniture anchors (bed x/y, personal storage x/y). Duty posts remain NPC homes.
export const harbourHomes = [
  ['cook', 'inn', [21, 6, 24, 5]],
  ['innkeeper', 'inn', [6, 6, 8, 5]],
  ['resident_gardener', 'garden-cottage', [20, 19, 23, 18]],
  ['resident_orchard', 'orchard-cottage', [7, 19, 10, 18]],
  ['furnisher', 'furnisher', [21, 19, 24, 18]],
  ['harbour_guide', 'inn', [4, 14, 6, 13]],
  ['resident_reader', 'inn', [27, 14, 24, 13]],
  ['archivist', 'guild', [4, 14, 6, 13]],
  ['carpenter', 'carpenter', [27, 14, 24, 13]],
  ['smith', 'smith', [4, 14, 6, 13]],
  ['storekeeper', 'general-store', [27, 14, 24, 13]],
  ['resident_farmer', 'barn', [12, 4, 14, 3]],
] as const;

export const kitchenHours = [14, 18] as const;

// Full definition IDs for tenants whose duty posts are outside Willowharbour.
// Each rents a private wing behind an existing two-way business or cottage door.
export const rentedHomes = [
  ['npc:farmer_bob', 'garden-cottage', [4, 14, 6, 13]],
  ['npc:fisherman_fin', 'carpenter', [4, 14, 6, 13]],
  ['npc:marlow', 'guild', [27, 14, 24, 13]],
  ['npc:delve_quartermaster', 'smith', [27, 14, 24, 13]],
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
