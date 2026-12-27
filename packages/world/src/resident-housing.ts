import {
  runtimeHearthFerryNetwork,
  TILE_SIZE_FIXED as tile,
  type ContentRegistry,
} from '@orchard/sim';
import type { HearthInterior } from '@orchard/sim/hearth-interiors';
import { harbourSide, type villageHousing } from '../../sim/src/living/harbour.js';
export { islandDoors, roomDoors } from '../../sim/src/living/harbour.js';
import { present, site, type Site } from './resident-route.js';

function inHarbour(point: Site) {
  return harbourSide(Math.floor(point.x / tile), Math.floor(point.y / tile));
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

// The hills and the lake between the dock and the Delve exceed the bounded
// local search. These are walking targets, never transition points. Replan one
// ordinary, collision-checked segment at a time. `scripts/resident-ways.ts`
// walks every segment both ways over a map.
export const delveTrail = [
  site(0, 456, 310),
  site(0, 484, 352),
  site(0, 510, 368),
  // Before the foot of the hill of the mage tower, on open ground with and without the hill.
  site(0, 483, 418),
];
export function delveWaypoint(state: { trail?: number }, here: Site, target: Site, returning: boolean, trail: readonly Site[] = delveTrail) {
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
