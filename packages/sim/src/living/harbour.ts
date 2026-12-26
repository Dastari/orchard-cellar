import type { NpcContentDefinition, NpcDefinitionId } from '../content/npc-definition.js';
import type { ContentRegistry } from '../content/registry.js';
import { runtimeLandmarkCampfirePlans } from '../campfire.js';
import { HEARTH_ISLANDS } from '../hearth-archipelago.js';
import { activeHearthInteriors } from '../hearth-interiors.js';
import { roomPlanHomes } from './room-homes.js';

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

export const kitchenHours = [7, 21] as const;

export interface WorkHours {
  readonly from: number;
  readonly to: number;
  /** The hour in which the break begins. */
  readonly rest: number;
  /** The fire this person looks after decides, whatever their own data says. */
  readonly fire: boolean;
}
/** When somebody is at their place: as their own data says, or as the village keeps it.
 * Shops and the inn kitchen run 7 to 21 across the longer day (World-D4). */
export function workHours(registry: ContentRegistry, actor: NpcContentDefinition): WorkHours {
  if (runtimeLandmarkCampfirePlans(registry).some((fire) => fire.automation?.actor === actor.id)) return { from: 6, to: 19, rest: 9, fire: true };
  const own = actor.day?.hours;
  const [from, to]: readonly [number, number] = own ? [own.from, own.to]
    : actor.id === 'npc:willow_cook' ? kitchenHours
      : actor.id === 'npc:willow_innkeeper' || actor.shop !== undefined ? [7, 21]
        : [8, 18];
  return { from, to, rest: own?.rest ?? Math.floor((from + to) / 2), fire: false };
}

// Full definition IDs for tenants whose duty posts are outside Willowharbour.
// Each can rent a private wing behind a two-way business door. Whoever has a bed by their own data sleeps there and not over
// the water. The two cottages belong to families now: older content still has the beds that are named here for them.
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

/** The one door from the island into a room and the one back out. Null: there is none, or more than one. */
export function islandDoors(registry: ContentRegistry, spaceId: number) {
  const space = [...registry.spaces.values()].find((s) => s.spaceId === spaceId && !s.retired);
  const island = [...registry.spaces.values()].find((s) => s.spaceId === 0 && !s.retired);
  return space && island ? outsideDoors(registry, space.id, island.id) : null;
}

/** One pair of portals joining the room to a particular outdoor space. */
export function outsideDoors(registry: ContentRegistry, room: string, land: string) {
  const portals = [...registry.spaces.values()].flatMap((s) => (s.retired ? [] : (s.portals ?? [])));
  const inbound = portals.filter((p) => p.toSpace === room && p.fromSpace === land);
  const outbound = portals.filter((p) => p.fromSpace === room && p.toSpace === land);
  if (inbound.length !== 1 || outbound.length !== 1) return null;
  return { enter: inbound[0]!, exit: outbound[0]! };
}

/** The first way in and out of a room, for people who sleep where they work and never go out. */
export function roomDoors(registry: ContentRegistry, spaceId: number) {
  const space = [...registry.spaces.values()].find((s) => s.spaceId === spaceId && !s.retired);
  if (!space) return null;
  const portals = [...registry.spaces.values()].flatMap((s) => (s.retired ? [] : (s.portals ?? [])));
  const enter = portals.find((p) => p.toSpace === space.id);
  const exit = portals.find((p) => p.fromSpace === space.id);
  return enter && exit ? { enter, exit } : null;
}

/** Whether a tile of the main map lies on this side of the ferry. */
export function harbourSide(tileX: number, tileY: number) {
  const { minX, maxX, minY, maxY } = HEARTH_ISLANDS.willowharbour;
  return tileX >= minX && tileX <= maxX && tileY >= minY && tileY <= maxY;
}

type Interior = ReturnType<typeof activeHearthInteriors>[number];
const isBed = (kind: string) => kind.endsWith('_bed');
const isStorage = (kind: string) => /_(cupboard|wardrobe)$/.test(kind);
const at = (interior: Interior | undefined, x: number, y: number, fits: (kind: string) => boolean) =>
  interior?.furniture.find((f) => f.tileX === x && f.tileY === y && fits(f.kind));

/** Whether somebody can have a home at all: a boat, a horse or a visitor cannot. */
export const livesHere = (actor: NpcContentDefinition) =>
  !actor.retired && !actor.mount && actor.spawnPolicy !== 'dynamic';

// Resolve once per content revision. Older registries can lack an entire wing.
// Never grant its tenant access to another cupboard in the same building.
//
// `assignments` are the sixteen households of Willowharbour, with their purses, wages and meals.
// `others` have a bed by their own data and no part in that economy. A bed of someone's own data
// goes before the bed the village keeps for them; if it is gone, the village's bed counts again.
export function villageHousing(registry: ContentRegistry) {
  const interiors = [...activeHearthInteriors(registry), ...roomPlanHomes(registry)];
  const owners = new Map<string, string>();
  const beds = new Map<string, string>();
  const own = (actor: NpcContentDefinition) => {
    const wanted = actor.day?.bed;
    const interior = wanted && interiors.find((i) => i.spaceId === wanted.spaceId);
    const bed = wanted && at(interior, wanted.tileX, wanted.tileY, isBed);
    if (!interior || !bed) return null;
    const { cupboard } = wanted;
    return { interior, bed, storage: cupboard && at(interior, cupboard.tileX, cupboard.tileY, isStorage) };
  };
  // Two people can be given one bed by a slip in the data. The first one keeps it; nobody's day may stop the world.
  const claim = <Storage extends { id: string } | undefined>(actor: NpcContentDefinition, interior: Interior, bed: { id: string }, storage: Storage) => {
    const bedKey = interior.spaceId + '/' + bed.id;
    const storageKey = storage && interior.spaceId + '/' + storage.id;
    if (beds.has(bedKey)) return false;
    beds.set(bedKey, actor.runtimeId);
    if (storageKey && !owners.has(storageKey)) owners.set(storageKey, actor.runtimeId);
    return true;
  };
  const village = new Set<string>(villageHomes.map(([id]) => id));
  const chosen = new Map([...registry.npcs.values()].filter((actor) => actor.day?.bed && livesHere(actor))
    .sort((a, b) => a.id.localeCompare(b.id)).flatMap((actor) => {
      const home = own(actor);
      // The village's purses and meals need a cupboard too.
      if (!home || (village.has(actor.id) && !home.storage) || !claim(actor, home.interior, home.bed, home.storage)) return [];
      return [[actor.id, home] as const];
    }));
  const assignments = villageHomes.flatMap(([id, site, [bx, by, sx, sy]]) => {
    const actor = registry.npcs.get(id);
    if (!actor || actor.retired || actor.mount) return [];
    const household = id === 'npc:willow_cook' ? 'nell' : id === 'npc:willow_innkeeper' ? 'mara' : id;
    const home = chosen.get(id);
    if (home) return [{ actor, runtimeId: actor.runtimeId, site: home.interior.kind, household, interior: home.interior, bed: home.bed, storage: home.storage! }];
    // Another town can have a barn or a store too: theirs is the one with this bed and this cupboard in it.
    const interior = interiors.find((i) => i.kind === site && at(i, bx, by, isBed) && at(i, sx, sy, isStorage));
    const bed = at(interior, bx, by, isBed);
    const storage = at(interior, sx, sy, isStorage);
    if (!interior || !bed || !storage || !claim(actor, interior, bed, storage)) return [];
    return [{ actor, runtimeId: actor.runtimeId, site, household, interior, bed, storage }];
  });
  const others = [...chosen].filter(([id]) => !village.has(id)).map(([id, { interior, bed, storage }]) => {
    const actor = registry.npcs.get(id)!;
    return { actor, runtimeId: actor.runtimeId, interior, bed, storage };
  });
  const ownsStorage = (runtimeId: string, spaceId: number, fixtureId: string) =>
    owners.get(spaceId + '/' + fixtureId) === runtimeId;
  /** Who sleeps in a bed, by runtime id. */
  const sleeper = (spaceId: number, bedId: string) => beds.get(spaceId + '/' + bedId);
  return { assignments, others, interiors, ownsStorage, sleeper };
}

export interface HomeFault { readonly person: NpcDefinitionId; readonly fault: 'no_bed' | 'no_cupboard' | 'bed_taken' | 'cupboard_taken' }
/**
 * Homes that cannot be: a bed that is not there, or one bed for two. The world refuses content that adds one,
 * and Studio shows it before.
 */
export function homeFaults(registry: ContentRegistry): readonly HomeFault[] {
  const housing = villageHousing(registry);
  const housed = new Map([...housing.assignments, ...housing.others].map((home) => [home.actor.id, home]));
  return [...registry.npcs.values()].filter(livesHere).flatMap((actor): HomeFault[] => {
    const wanted = actor.day?.bed, home = housed.get(actor.id);
    if (!wanted) {
      if (!home) return villageHomes.some(([id]) => id === actor.id) ? [{ person: actor.id, fault: 'bed_taken' }] : [];
      return !home.storage || housing.ownsStorage(actor.runtimeId, home.interior.spaceId, home.storage.id)
        ? [] : [{ person: actor.id, fault: 'cupboard_taken' }];
    }
    const interior = housing.interiors.find((i) => i.spaceId === wanted.spaceId);
    const bed = at(interior, wanted.tileX, wanted.tileY, isBed);
    if (!interior || !bed) return [{ person: actor.id, fault: 'no_bed' }];
    if (housing.sleeper(interior.spaceId, bed.id) !== actor.runtimeId && villageCupboardOk(actor, interior)) return [{ person: actor.id, fault: 'bed_taken' }];
    const storage = wanted.cupboard && at(interior, wanted.cupboard.tileX, wanted.cupboard.tileY, isStorage);
    if (!storage) return wanted.cupboard || villageHomes.some(([id]) => id === actor.id) ? [{ person: actor.id, fault: 'no_cupboard' }] : [];
    return housing.ownsStorage(actor.runtimeId, interior.spaceId, storage.id) ? [] : [{ person: actor.id, fault: 'cupboard_taken' }];
  });
}
/** A villager without a cupboard was never given the bed, so the bed is not taken: the cupboard is missing. */
function villageCupboardOk(actor: NpcContentDefinition, interior: Interior): boolean {
  if (!villageHomes.some(([id]) => id === actor.id)) return true;
  const cupboard = actor.day?.bed?.cupboard;
  return !!cupboard && !!at(interior, cupboard.tileX, cupboard.tileY, isStorage);
}
