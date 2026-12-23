import type { ContentRegistry } from '../content/registry.js';
import { activeHearthInteriors } from '../hearth-interiors.js';

// Native furniture anchors (bed x/y, personal storage x/y). Duty posts remain NPC homes.
export const harbourHomes = [
  ['cook', 'inn', [28, 12, 25, 11]],
  ['innkeeper', 'inn', [5, 12, 7, 11]],
  ['resident_gardener', 'garden-cottage', [9, 13, 11, 12]],
  ['resident_orchard', 'orchard-cottage', [9, 13, 11, 12]],
  ['furnisher', 'furnisher', [11, 13, 14, 12]],
  ['harbour_guide', 'inn', [2, 21, 4, 20]],
  ['resident_reader', 'inn', [30, 21, 27, 20]],
  ['archivist', 'guild', [10, 13, 12, 12]],
  ['carpenter', 'carpenter', [9, 13, 11, 12]],
  ['smith', 'smith', [9, 13, 11, 12]],
  ['storekeeper', 'general-store', [8, 13, 10, 12]],
  ['resident_farmer', 'farmhouse', [9, 13, 11, 12]],
] as const;

export const kitchenHours = [14, 18] as const;

// Full definition IDs for tenants whose duty posts are outside Willowharbour.
// Each rents a cottage of their own, or a private wing behind a two-way business door.
export const rentedHomes = [
  ['npc:farmer_bob', 'river-cottage', [22, 13, 19, 12]],
  ['npc:fisherman_fin', 'river-hut', [9, 13, 11, 12]],
  ['npc:marlow', 'guild', [23, 13, 20, 12]],
  ['npc:delve_quartermaster', 'smith', [22, 13, 19, 12]],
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
