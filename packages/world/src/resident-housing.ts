import {
  HEARTH_ISLANDS,
  runtimeHearthFerryNetwork,
  TILE_SIZE_FIXED as tile,
  type ContentRegistry,
} from '@orchard/sim';
import type { HearthInterior } from '@orchard/sim/hearth-interiors';
import { villageHousing } from '../../sim/src/living/harbour.js';
import { present, site, type Site } from './resident-route.js';

export function islandDoors(registry: ContentRegistry, spaceId: number) {
  const space = [...registry.spaces.values()].find((s) => s.spaceId === spaceId && !s.retired);
  const island = [...registry.spaces.values()].find((s) => s.spaceId === 0 && !s.retired);
  if (!space || !island) return null;
  const portals = [...registry.spaces.values()].flatMap((s) => (s.retired ? [] : (s.portals ?? [])));
  const inbound = portals.filter((p) => p.toSpace === space.id && p.fromSpace === island.id);
  const outbound = portals.filter((p) => p.fromSpace === space.id && p.toSpace === island.id);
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

function inHarbour(point: Site) {
  const { minX, maxX, minY, maxY } = HEARTH_ISLANDS.willowharbour;
  const x = Math.floor(point.x / tile),
    y = Math.floor(point.y / tile);
  return x >= minX && x <= maxX && y >= minY && y <= maxY;
}

export function rentalFerry(registry: ContentRegistry) {
  const network = runtimeHearthFerryNetwork(registry);
  const town = network?.byId.get('willowharbour');
  const orchard = network?.byId.get('orchard');
  if (network?.spaceId !== 0 || !town || !orchard || town.dangerous || orchard.dangerous) return null;
  const point = (t: { tileX: number; tileY: number }) => site(0, t.tileX, t.tileY);
  const outbound = { from: point(town.threshold), to: point(orchard.arrival) };
  const inbound = { from: point(orchard.threshold), to: point(town.arrival) };
  if (
    !inHarbour(outbound.from) ||
    !inHarbour(inbound.to) ||
    inHarbour(inbound.from) ||
    inHarbour(outbound.to)
  )
    return null;
  return { outbound, inbound };
}

// Derive the leg from physical position, including after a save or a change of intent.
export function crossing(ferry: NonNullable<ReturnType<typeof rentalFerry>>, here: Site, target: Site) {
  if (here.spaceId || target.spaceId || inHarbour(here) === inHarbour(target)) return null;
  return inHarbour(here) ? ferry.outbound : ferry.inbound;
}

// The lake north of the dock and the cliffs around the Delve exceed the
// bounded local search. These are walking targets, never transition points.
// Replan one ordinary, collision-checked segment at a time.
const trail = [
  site(0, 406, 305),
  site(0, 429, 305),
  site(0, 429, 351),
  site(0, 464, 365),
  site(0, 485, 365),
  site(0, 511, 375),
  site(0, 511, 418),
];
export function delveWaypoint(state: { trail?: number }, here: Site, target: Site, returning: boolean) {
  const step = returning ? -1 : 1;
  if (state.trail === undefined) {
    const distance = (p: Site) => Math.abs(here.x - p.x) + Math.abs(here.y - p.y);
    const closest = trail.reduce((best, p, i) => (distance(p) < distance(trail[best]!) ? i : best), 0);
    state.trail = distance(target) < distance(trail[closest]!) ? -1 : closest;
  }
  const current = trail[state.trail];
  if (current && current.x === here.x && current.y === here.y) state.trail += step;
  return trail[state.trail] ?? target;
}

// Only authored furniture can be used for personal storage. Player placeable
// IDs and shared stash endpoints never resolve through this catalogue.
type Housing = ReturnType<typeof villageHousing>;
export function residentFurniture(housing: Housing, runtimeId: string, interior: HearthInterior) {
  return interior.furniture.filter(
    (f) => !/_(cupboard|wardrobe)$/.test(f.kind) || housing.ownsStorage(runtimeId, interior.spaceId, f.id),
  );
}

export function atResidentStorage(
  housing: Housing,
  actor: Site & { id: bigint; moving: boolean; health: number },
  fixtureId: string,
) {
  const runtimeId = String(actor.id);
  if (actor.moving || actor.health <= 0 || !housing.ownsStorage(runtimeId, actor.spaceId, fixtureId))
    return false;
  const fixture = [...housing.assignments, ...housing.others].find((a) => a.runtimeId === runtimeId)?.storage;
  if (!fixture || fixture.id !== fixtureId) return false;
  return [
    [0, 1],
    [1, 0],
    [-1, 0],
    [0, -1],
  ].some(([dx, dy]) => present(actor, site(actor.spaceId, fixture.tileX + dx!, fixture.tileY + dy!)));
}
