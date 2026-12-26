/** Who rests, eats or reads in a planned house takes the chair they stand beside. Only a look: where they are is decided by the world, on tiles. */
import { FIXED_UNITS_PER_PIXEL, type ContentRegistry } from '@orchard/sim';
import { PLAYER_HITBOX_FOOT_OFFSET } from '@orchard/sim/movement';
import { seatSide } from '@orchard/sim/living/room-homes';
import { residentActivity, type ResidentLook, type SeatFacing } from './gameplay-residents.js';
import { roomPlanForSpace } from '@orchard/sim/room-plan-space';

export interface ResidentSeat {
  /** Where the feet of somebody on it seem to be, in pixels of the space. */
  readonly x: number;
  readonly foot: number;
  /** The foot of the piece: who sits on it is drawn just after it, or just before it when it shows its back. */
  readonly depth: number;
  /** Where they look. A seat with `_up` or `_back` in its name shows its back, and they sit before it. */
  readonly facing: SeatFacing;
}
/** How far from a seat somebody may stand to have it, in pixels: beside it, or at the other side of its table. */
const REACH = 36;
/** Where residents stand on a tile, and about where the foot of a chair is on its own, both from the middle of the tile. */
const STAND = PLAYER_HITBOX_FOOT_OFFSET / FIXED_UNITS_PER_PIXEL, CHAIR = 4;
/** From the foot of a settle that stands sideways to its cushion. */
const SETTLE_ARM = 12;
const SITS = new Set(['sit', 'eat', 'drink', 'read']);
const known = new WeakMap<ContentRegistry, Map<number, readonly ResidentSeat[]>>();

export function residentSeats(registry: ContentRegistry, spaceId: number): readonly ResidentSeat[] {
  let spaces = known.get(registry);
  if (spaces === undefined) known.set(registry, (spaces = new Map()));
  let seats = spaces.get(spaceId);
  if (seats === undefined) {
    seats = (roomPlanForSpace(registry, spaceId)?.plan.things ?? []).flatMap(({ object, at: [x, foot] }): ResidentSeat[] => {
      const facing = seatSide(object.slice('object:'.length));
      if (facing === null) return [];
      const depth = facing === 'up' ? foot - 0.5 : foot + 0.5;
      if (/_side_bench_/.test(object)) return [{ x, foot: foot - SETTLE_ARM, depth, facing }];
      // A settle has two places beside each other. From the side it has one, behind its arm.
      if (!/_(settle|loveseat)(_|$)/.test(object)) return [{ x, foot, depth, facing }];
      return facing === 'left' || facing === 'right' ? [{ x, foot: foot - SETTLE_ARM, depth, facing }] : [{ x: x - 9, foot, depth, facing }, { x: x + 9, foot, depth, facing }];
    });
    spaces.set(spaceId, seats);
  }
  return seats;
}

/** Gives everybody in the room a seat of their own. The same people in the same places always get the same seats. */
export function seatResidents<Id>(seats: readonly ResidentSeat[], residents: Iterable<{ readonly id: Id; readonly x: number; readonly y: number; readonly moving: boolean; readonly activity: string }>): ReadonlyMap<Id, ResidentSeat> {
  const wishes: { id: Id; seat: ResidentSeat; far: number }[] = [];
  if (seats.length > 0) for (const { id, x, y, moving, activity } of residents) {
    if (moving || !SITS.has(activity)) continue;
    for (const seat of seats) { const far = Math.hypot(seat.x - x / FIXED_UNITS_PER_PIXEL, seat.foot - CHAIR - (y / FIXED_UNITS_PER_PIXEL - STAND)); if (far <= REACH) wishes.push({ id, seat, far }); }
  }
  const given = new Map<Id, ResidentSeat>(), taken = new Set<ResidentSeat>();
  for (const { id, seat } of wishes.sort((a, b) => a.far - b.far)) if (!given.has(id) && !taken.has(seat)) { given.set(id, seat); taken.add(seat); }
  return given;
}

/** Where there are chairs nobody sits on the floor: who finds none free stands. */
export function onTheirFeet(registry: ContentRegistry, spaceId: number, look: ResidentLook): ResidentLook {
  return look.task === 'sit' && residentSeats(registry, spaceId).length > 0 ? { figure: look.figure } : look;
}

interface Resident { readonly id: bigint; readonly spaceId: number; readonly x: number; readonly y: number; readonly moving: boolean; readonly wanderDirection: string; readonly residentAction?: string }
/** Everybody around the player who sits on something, and where. */
export function residentSeating(registry: ContentRegistry, npcs: Iterable<Resident>): ReadonlyMap<bigint, ResidentSeat> {
  let here: number | undefined;
  for (const { spaceId } of npcs) { here = spaceId; break; }
  const seats = here === undefined ? [] : residentSeats(registry, here);
  if (seats.length === 0) return NOBODY;
  return seatResidents(seats, [...npcs].filter(({ spaceId }) => spaceId === here).map((npc) => ({ id: npc.id, x: npc.x, y: npc.y, moving: npc.moving, activity: residentActivity(npc) })));
}
/** Where somebody is seen, in fixed units: on their chair, or where they are. For what hangs over their head. */
export function seenAt(registry: ContentRegistry, npcs: Iterable<Resident>, npc: Resident): { readonly x: number; readonly y: number } {
  const seat = residentSeating(registry, npcs).get(npc.id);
  return seat === undefined ? npc : { x: seat.x * FIXED_UNITS_PER_PIXEL, y: seat.foot * FIXED_UNITS_PER_PIXEL };
}
const NOBODY: ReadonlyMap<bigint, ResidentSeat> = new Map();
