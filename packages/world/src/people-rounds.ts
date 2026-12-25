import {
  roundAt, TILE_SIZE_FIXED as tile, type CollisionMap, type NpcContentDefinition, type PersonAct, type PersonStop,
} from '@orchard/sim';
import { advance, route, same, site, type Point } from './resident-route.js';

/**
 * People who live outdoors walk their rounds (`rounds` of `npc:`). Which stop is theirs follows from the clock alone, so
 * nothing is saved for it: whoever nobody watches is simply there when somebody comes.
 */
export interface WalkingPerson extends Point { readonly id: bigint; readonly facing: string; readonly moving: boolean; readonly wanderDirection: string }
export interface RoundsMoment {
  readonly tick: bigint;
  /** Full hour of the day in the world. */
  readonly hour: number;
  readonly map: CollisionMap;
  /** Whether a player could see them, or the place they are put at. */
  readonly watched: (at: Point) => boolean;
}
type Move = Point & { readonly facing: string; readonly moving: boolean; readonly wanderDirection: string };
/** A stroll: two pixels a tick, where a player walks three. */
const STROLL_STEPS = 2;
const RETRY_TICKS = 100n;
/** Ways already found; they are found again when they are lost or when something was built across them. */
const ways = new Map<bigint, { readonly goal: Point; readonly path: Point[]; readonly retry: bigint }>();

export function stopAt(definition: NpcContentDefinition, id: bigint, tick: bigint, hour: number): { readonly stop: PersonStop; readonly act: PersonAct } | null {
  if (definition.rounds === undefined || definition.retired === true) return null;
  const round = roundAt(definition.rounds, definition.home, hour), turn = (tick + id * 137n) / BigInt(round.stayTicks);
  const stop = round.stops[Number(turn % BigInt(round.stops.length))]!;
  return { stop, act: stop.act ?? round.act };
}
// Whoever is put at a stop is put on the ground there: a deck is reached on foot.
const arrived = (person: WalkingPerson, stop: PersonStop, act: PersonAct, goal: Point): Move | null => {
  const facing = stop.facing ?? person.facing;
  return same(person, goal) && !person.moving && person.facing === facing && person.wanderDirection === act ? null : { ...goal, ...(person.deck === true && !same(person, goal) ? { deck: false } : {}), facing, moving: false, wanderDirection: act };
};
const towards = (from: Point, to: Point, facing: string) => to.x !== from.x ? to.x > from.x ? 'right' : 'left' : to.y !== from.y ? to.y > from.y ? 'down' : 'up' : facing;

/** One tick of somebody whom players are near to. Null: nothing changes. */
export function stepRounds(definition: NpcContentDefinition, person: WalkingPerson, { tick, hour, map, watched }: RoundsMoment): Move | null {
  const now = stopAt(definition, person.id, tick, hour); if (now === null) return null;
  const { x, y } = site(0, now.stop.tileX, now.stop.tileY), goal = { x, y };
  if (same(person, goal)) { ways.delete(person.id); return arrived(person, now.stop, now.act, goal); }
  const waits = (): Move | null => person.moving || person.wanderDirection !== 'stand' ? { x: person.x, y: person.y, facing: person.facing, moving: false, wanderDirection: 'stand' } : null;
  let way = ways.get(person.id);
  if (way === undefined || !same(way.goal, goal) || way.path.length === 0 && tick >= way.retry) ways.set(person.id, way = { goal, path: route(map, person, goal), retry: tick + RETRY_TICKS });
  const next = way.path[0];
  // No way there: they wait, and go when nobody looks.
  if (next === undefined) return watched(person) || watched(goal) ? waits() : arrived(person, now.stop, now.act, goal);
  const step = advance(map, person, next, STROLL_STEPS);
  if (step === null || same(step, person)) { ways.set(person.id, { goal, path: [], retry: tick + RETRY_TICKS }); return waits(); }
  if (same(step, next)) way.path.shift();
  return { ...step, facing: towards(person, step, person.facing), moving: true, wanderDirection: 'walking' };
}
/** Where somebody is whom nobody has watched for a while. */
export function unwatchedPlace(definition: NpcContentDefinition, person: WalkingPerson, tick: bigint, hour: number): Move | null {
  const now = stopAt(definition, person.id, tick, hour); if (now === null) return null;
  const { x, y } = site(0, now.stop.tileX, now.stop.tileY); ways.delete(person.id);
  return arrived(person, now.stop, now.act, { x, y });
}
/** How far a player sees, with a little over. */
export const SIGHT = 16 * tile;
export const seenBy = (players: Iterable<Point & { readonly spaceId: number }>, spaceId: number) => {
  const here = [...players].filter(player => player.spaceId === spaceId);
  return (at: Point) => here.some(player => Math.abs(player.x - at.x) <= SIGHT && Math.abs(player.y - at.y) <= SIGHT);
};
export const SWEEP_TICKS = 200n;
