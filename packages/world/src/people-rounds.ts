import {
  childHome, childRound, roundAt, TILE_SIZE_FIXED as tile, type CollisionMap, type ContentRegistry, type NpcContentDefinition, type PersonAct, type PersonStop,
} from '@orchard/sim';
import { islandDoors } from './resident-housing.js';
import { advance, route, same, site, type Point, type Site } from './resident-route.js';

/**
 * People who live outdoors walk their rounds (`rounds` of `npc:`). Which stop is theirs follows from the clock alone, so
 * nothing is saved for it: whoever nobody watches is simply there when somebody comes. Children walk rounds too, and go home into a house;
 * so does everybody whose round names one (`spaceId`).
 */
export interface WalkingPerson extends Site { readonly id: bigint; readonly facing: string; readonly moving: boolean; readonly wanderDirection: string }
export interface RoundsMoment {
  readonly tick: bigint;
  /** Full hour of the day in the world. */
  readonly hour: number;
  readonly map: CollisionMap;
  /** How far a player walks in a tick, in fixed units (`residentStride`). */
  readonly stride: number;
  /** Whether a player could see them, or the place they are put at. */
  readonly watched: (at: Site) => boolean;
  /** Bread day: the children are out from the morning on. */
  readonly breadDay?: boolean;
  /** The way into a house from the island and out again. Without it nobody goes through a door. */
  readonly doors?: Doors;
}
type Door = { readonly from: Site; readonly to: Site };
type Doors = (spaceId: number) => { readonly enter: Door; readonly exit: Door } | null;
type Move = Site & { readonly facing: string; readonly moving: boolean; readonly wanderDirection: string };
/** Who strolls makes two thirds of the way of a player who walks. Children have no time for that when it is far: they run, as fast as a player walks. */
const strolling = (stride: number): number => Math.max(1, Math.round(stride * 2 / 3)), FAR = 5 * tile;
const RETRY_TICKS = 100n;
/** Ways already found; they are found again when they are lost or when something was built across them. */
const ways = new Map<bigint, { readonly goal: Site; readonly path: Point[]; readonly retry: bigint }>();

const doorsKnown = new WeakMap<ContentRegistry, Map<number, ReturnType<Doors>>>();
export function houseDoors(registry: ContentRegistry): Doors {
  let known = doorsKnown.get(registry); if (known === undefined) doorsKnown.set(registry, known = new Map());
  return spaceId => {
    let pair = known.get(spaceId);
    if (pair === undefined) {
      const doors = islandDoors(registry, spaceId);
      known.set(spaceId, pair = doors === null ? null : {
        enter: { from: site(0, doors.enter.fromTileX, doors.enter.fromTileY), to: site(spaceId, doors.enter.toTileX, doors.enter.toTileY) },
        exit: { from: site(spaceId, doors.exit.fromTileX, doors.exit.fromTileY), to: site(0, doors.exit.toTileX, doors.exit.toTileY) } });
    }
    return pair;
  };
}

interface Now { readonly stop: PersonStop; readonly act: PersonAct; readonly spaceId: number }
export function stopAt(definition: NpcContentDefinition, id: bigint, tick: bigint, hour: number, breadDay = false): Now | null {
  if (definition.rounds === undefined || definition.retired === true) return null;
  const child = definition.child === true ? childRound(definition, hour, breadDay) : undefined, round = child ?? roundAt(definition.rounds, definition.home, hour), turn = (tick + id * 137n) / BigInt(round.stayTicks);
  const stop = round.stops[Number(turn % BigInt(round.stops.length))]!;
  return { stop, act: stop.act ?? round.act, spaceId: child?.home === true ? childHome(definition, round.act === 'sleep') : child === undefined ? round.spaceId ?? definition.home.spaceId : 0 };
}
const present = (person: Site, goal: Site) => person.spaceId === goal.spaceId && same(person, goal);
/** Whoever is put somewhere, at a stop or through a door, is put on the ground there: a deck is reached on foot. */
const putDown = (person: WalkingPerson, to: Site): Site => person.deck === true && !present(person, to) ? { ...to, deck: false } : to;
const arrived = (person: WalkingPerson, stop: PersonStop, act: PersonAct, goal: Site): Move | null => {
  const facing = stop.facing ?? person.facing;
  return present(person, goal) && !person.moving && person.facing === facing && person.wanderDirection === act ? null : { ...putDown(person, goal), facing, moving: false, wanderDirection: act };
};
const towards = (from: Point, to: Point, facing: string) => to.x !== from.x ? to.x > from.x ? 'right' : 'left' : to.y !== from.y ? to.y > from.y ? 'down' : 'up' : facing;

/** One tick of somebody whom players are near to. Null: nothing changes. */
export function stepRounds(definition: NpcContentDefinition, person: WalkingPerson, { tick, hour, map, stride, watched, breadDay, doors }: RoundsMoment): Move | null {
  const now = stopAt(definition, person.id, tick, hour, breadDay); if (now === null) return null;
  const goal = site(now.spaceId, now.stop.tileX, now.stop.tileY);
  if (present(person, goal)) { ways.delete(person.id); return arrived(person, now.stop, now.act, goal); }
  const waits = (): Move | null => person.moving || person.wanderDirection !== 'stand' ? { ...at(person), facing: person.facing, moving: false, wanderDirection: 'stand' } : null;
  // Whoever is under another roof first goes to the door: out of the one house, and then into the other.
  const door = person.spaceId === goal.spaceId ? null : person.spaceId === 0 ? doors?.(goal.spaceId)?.enter : doors?.(person.spaceId)?.exit;
  if (door === undefined) return watched(person) || watched(goal) ? waits() : arrived(person, now.stop, now.act, goal);
  if (door !== null && same(person, door.from)) { ways.delete(person.id); return { ...putDown(person, door.to), facing: person.spaceId === 0 ? 'up' : 'down', moving: true, wanderDirection: 'walking' }; }
  const next = door?.from ?? goal, child = definition.child === true;
  let way = ways.get(person.id);
  if (way === undefined || !present(way.goal, next) || way.path.length === 0 && tick >= way.retry) ways.set(person.id, way = { goal: next, path: route(map, person, next), retry: tick + RETRY_TICKS });
  const turn = way.path[0];
  // No way there: they wait, and go when nobody looks.
  if (turn === undefined) return watched(person) || watched(goal) ? waits() : arrived(person, now.stop, now.act, goal);
  const runs = child && Math.abs(next.x - person.x) + Math.abs(next.y - person.y) > FAR;
  const step = advance(map, person, turn, undefined, runs ? stride : strolling(stride));
  if (step === null || same(step, person)) { ways.set(person.id, { goal: next, path: [], retry: tick + RETRY_TICKS }); return waits(); }
  if (same(step, turn)) way.path.shift();
  return { ...step, spaceId: person.spaceId, facing: towards(person, step, person.facing), moving: true, wanderDirection: runs ? 'running' : 'walking' };
}
const at = ({ spaceId, x, y }: Site): Site => ({ spaceId, x, y });
/** Where somebody is whom nobody has watched for a while. Where somebody looks, they come out of the door and do not stand there from nothing. */
export function unwatchedPlace(definition: NpcContentDefinition, person: WalkingPerson, { tick, hour, breadDay, watched, doors }: Omit<RoundsMoment, 'map' | 'stride'>): Move | null {
  const now = stopAt(definition, person.id, tick, hour, breadDay); if (now === null) return null;
  const goal = site(now.spaceId, now.stop.tileX, now.stop.tileY), out = person.spaceId === 0 || person.spaceId === goal.spaceId ? undefined : doors?.(person.spaceId)?.exit.to;
  ways.delete(person.id);
  return out !== undefined && watched(goal) ? { ...putDown(person, out), facing: 'down', moving: false, wanderDirection: 'stand' } : arrived(person, now.stop, now.act, goal);
}
/** How far a player sees, with a little over. */
export const SIGHT = 16 * tile;
export const seenBy = (players: Iterable<Site>) => {
  const all = [...players];
  return (at: Site) => all.some(player => player.spaceId === at.spaceId && Math.abs(player.x - at.x) <= SIGHT && Math.abs(player.y - at.y) <= SIGHT);
};
export const SWEEP_TICKS = 200n;
