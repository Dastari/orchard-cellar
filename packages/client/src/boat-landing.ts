import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, isMountWithinReach, launchesFrom, runtimeNpcMount, walksToLanding, wayOff, type Boat, type ContentRegistry, type Direction, type NoLanding, type Shore, type Vec2Fixed, type WayOff } from '@orchard/sim';
import { sailingShip, type NoAnchor, type Sailing, type Ship } from '@orchard/sim/sailing';
import type { WorldNpc } from '@orchard/world-bindings/types';
import type { FailureWording } from './failure-wording.js';

/** Why nobody gets off here, in the words of the prompt. The world refuses with the code of the same name. */
export const NO_WAY_OFF: Readonly<Record<NoLanding | 'anchor', string>> = {
  far: 'Too far from land to step off here',
  rock: 'Only rock here. Look for a beach or a dock',
  high: 'The shore is too high here. Look for a beach or a dock',
  full: 'No room to step off here. Try a little further along',
  shallow: 'This ship needs a dock, or a place to drop anchor',
  anchor: 'Drop anchor, then you can row ashore',
};
export const SHALLOW_NO_BOAT = 'This ship needs a dock or a beach';
export const BOAT_FAILURES: FailureWording = [
  ['no_safe_dismount_position', NO_WAY_OFF.far], ['landing_rock', NO_WAY_OFF.rock], ['landing_high', NO_WAY_OFF.high], ['landing_full', NO_WAY_OFF.full],
  ['landing_shallow_no_boat', SHALLOW_NO_BOAT], ['landing_shallow', NO_WAY_OFF.shallow], ['landing_anchor', NO_WAY_OFF.anchor],
  ['ship_boat_out', 'Somebody is out in the boat of this ship'], ['crew_is_ashore', 'Its people are ashore and will come back'],
  ['boat_needs_landing', 'Not from here. Launch it at a beach, a flat bank or a dock'],
];
export const PART_FAILURES: FailureWording = [
  ['ship_part_fitted', 'This ship has one already'], ['ship_of_somebody_else', 'This ship belongs to somebody else'], ['ship_part_no_ship', 'Board your ship first, then fit it from the helm'],
];
export const LAUNCH_NEEDS_LANDING = 'Boats go into the water at a beach, a flat bank or a dock', LAUNCH_NEEDS_DOCK = 'A ship goes into the water at a dock', LAUNCH_NEEDS_DOCK_OR_BEACH = 'A ship goes into the water at a dock or a beach';
export const launchRefusal = (kind: string, ship: Ship | null = sailingShip(kind)): string =>
  ship === null ? LAUNCH_NEEDS_LANDING : ship.landsAt.includes('beach') ? LAUNCH_NEEDS_DOCK_OR_BEACH : LAUNCH_NEEDS_DOCK;

/** One answer until something it depends on changes. */
function remembered<Answer>(): (key: string, maps: readonly unknown[], ask: () => Answer) => Answer {
  let last: { readonly key: string; readonly maps: readonly unknown[]; readonly answer: Answer } | null = null;
  return (key, maps, ask) => {
    if (last === null || last.key !== key || last.maps.length !== maps.length || last.maps.some((map, at) => map !== maps[at])) last = { key, maps, answer: ask() };
    return last.answer;
  };
}
const mapsOf = ({ ground, water, docks }: Shore): readonly unknown[] => [ground, water, docks];
/** The prompt asks on every frame; a boat that lies still gets the same answer again. */
export class BoatLandings {
  private readonly ways = remembered<WayOff>(); private readonly launches = remembered<boolean>();
  way(boat: Boat, facing: Direction, helm: Sailing | null, shore: Shore, keepOpen: readonly NoAnchor[]): WayOff {
    const step = 4 * FIXED_UNITS_PER_PIXEL;
    return this.ways([Math.floor(boat.x / step), Math.floor(boat.y / step), boat.kind, facing, helm?.anchor, Math.sign(helm?.speed ?? 0)].join(), mapsOf(shore), () => wayOff(boat, facing, helm, shore, keepOpen));
  }
  /** Whether a boat may go into the water here. Where no landing is known nearby the world has the last word, for it knows the whole land. */
  mayLaunch(person: Vec2Fixed, boat: Boat, shore: Shore): boolean {
    const tile = (at: Vec2Fixed): string => `${Math.floor(at.x / TILE_SIZE_FIXED)},${Math.floor(at.y / TILE_SIZE_FIXED)}`;
    return this.launches([tile(person), tile(boat), boat.kind].join(), mapsOf(shore), () => launchesFrom(person, boat, shore) || !walksToLanding(person, boat, shore));
  }
}

/** The empty ship beside a rowing boat, for whoever sits in the boat. */
export function shipToClimb(registry: ContentRegistry, npcs: Iterable<WorldNpc>, boat: { readonly kind: string }, position: Vec2Fixed): WorldNpc | null {
  if (sailingShip(boat.kind) !== null) return null;
  let nearest: WorldNpc | null = null, least = Infinity;
  for (const npc of npcs) {
    if (sailingShip(npc.kind) === null || npc.rider !== undefined || npc.health === 0) continue;
    const mount = runtimeNpcMount(registry, npc), distance = Math.hypot(npc.x - position.x, npc.y - position.y);
    if (mount?.adapter === 'boat' && distance < least && isMountWithinReach(position, npc, mount)) { nearest = npc; least = distance; }
  }
  return nearest;
}

export type BoatStep = { readonly kind: 'ashore' | 'lower' | 'climb'; readonly prompt: string; readonly done: string } | { readonly kind: 'none'; readonly prompt: string | null; readonly why: string };
/** What E does for somebody in a boat, and what the prompt says before they press it. A landing comes first: from there one can board a ship beside it too. */
export function boatStep(way: WayOff, ship: WorldNpc | null, vessel: Ship | null = null): BoatStep {
  if (way.by === 'foot') return { kind: 'ashore', prompt: '[E] Leave boat', done: 'Left boat' };
  if (way.by === 'boat') return { kind: 'lower', prompt: '[E] Row ashore', done: 'You lower the boat. The ship waits here' };
  if (ship !== null) return { kind: 'climb', prompt: '[E] Climb aboard', done: 'Back aboard' };
  const why = way.why === 'shallow' && vessel !== null && vessel.boat === null ? SHALLOW_NO_BOAT : NO_WAY_OFF[way.why];
  // Out at sea there is nothing to say.
  return { kind: 'none', prompt: way.why === 'far' ? null : why, why };
}
