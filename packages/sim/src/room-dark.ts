import { roomAt, roomHolds, roomShapeDistance, type RoomPlan, type RoomPlanDoor, type RoomPlanRoom } from './room-plan.js';

/**
 * Rooms that stay dark until somebody has been in them (wiki: Roadmap/Dark Rooms). A plan says so by `dark`; plans without
 * it show everything at once. The world remembers for each character which rooms they have entered, by the id of the room.
 */
const isDoor = (part: RoomPlanRoom | RoomPlanDoor): part is RoomPlanDoor => 'bounds' in part;

/** The room somebody has just set foot in for the first time, or null. A doorway is no room: one sees the next room from inside it. */
export function newRoomAt(plan: RoomPlan, seen: { has(id: string): boolean }, x: number, y: number): string | null {
  return plan.dark === true ? unknownRoomAt(plan, seen, x, y) : null;
}
/** The same in a place that remembers its rooms for another reason, as one where somebody sees only what the eye reaches. */
export function unknownRoomAt(plan: RoomPlan, seen: { has(id: string): boolean }, x: number, y: number): string | null {
  const part = roomAt(plan, x, y);
  return part === undefined || isDoor(part) || seen.has(part.id) ? null : part.id;
}

const ways = new WeakMap<RoomPlan, ReadonlyMap<RoomPlanDoor, readonly RoomPlanRoom[]>>();
/** The rooms each doorway leads to: those whose floor begins right behind it. */
export function roomsBehindDoors(plan: RoomPlan): ReadonlyMap<RoomPlanDoor, readonly RoomPlanRoom[]> {
  let known = ways.get(plan);
  if (known === undefined) ways.set(plan, known = new Map(plan.doors.map(door => {
    const [left, top, right, bottom] = door.bounds, edge: (readonly [number, number])[] = [];
    for (let x = left + .5; x < right; x += 2) edge.push([x, top - 1], [x, bottom + 1]);
    for (let y = top + .5; y < bottom; y += 2) edge.push([left - 1, y], [right + 1, y]);
    // The way itself may reach into a room.
    const inside = (room: RoomPlanRoom) => room.shapes.some(shape => roomShapeDistance(shape, (left + right) / 2, (top + bottom) / 2) < 0);
    return [door, plan.rooms.filter(room => inside(room) || edge.some(([x, y]) => roomHolds(room, x, y)))] as const;
  })));
  return known;
}

/** What somebody who has been in the rooms `seen` can see of a plan. A doorway shows as soon as one of its rooms is known, and so does the way out. */
export function seenPlan(plan: RoomPlan, seen: { has(id: string): boolean }): RoomPlan {
  if (plan.dark !== true) return plan;
  const behind = roomsBehindDoors(plan), known = new Set<RoomPlanRoom | RoomPlanDoor>(plan.rooms.filter(room => seen.has(room.id)));
  for (const door of plan.doors) if (behind.get(door)!.some(room => known.has(room))) known.add(door);
  const shown = ([x, y]: readonly [number, number]) => { const part = roomAt(plan, x, y); return part !== undefined && known.has(part); };
  /** A lamp may hang on the wall above its room. */
  const lit = ([x, y]: readonly [number, number]) => {
    for (let down = 0; down <= 96; down += 4) { const part = roomAt(plan, x, y + down); if (part !== undefined) return known.has(part); }
    return false;
  };
  return { ...plan, rooms: plan.rooms.filter(room => known.has(room)), doors: plan.doors.filter(door => known.has(door)),
    ...(plan.things === undefined ? {} : { things: plan.things.filter(({ at }) => shown(at)) }), ...(plan.lamps === undefined ? {} : { lamps: plan.lamps.filter(({ at }) => lit(at)) }) };
}
