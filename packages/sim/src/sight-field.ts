import type { ContentRegistry } from './content/registry.js';
import { placedObjectObstacles, type PlacedObjectRow } from './object-bounds.js';
import { roomPlanCollision, type RoomPlan } from './room-plan.js';
import { roomThingBoxes } from './room-plan-space.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap } from './state.js';

/**
 * What the eye reaches from where somebody stands (wiki: Decisions/World-D6). A place chooses one of three settings by `sight`:
 * `full`, dark until seen and then a faint memory; `soft`, always there but dimmer out of sight; and `off`, everything at once.
 * In the first two, people and animals show only while they are in sight.
 *
 * Only walls and shut doors stop the eye. Whoever watches is asked by `sight-lines.ts`, where barrels and shelves count too. So
 * whoever sees you is always somebody you can see.
 */

/** Edge of a square of the map of walls, in pixels. */
export const SIGHT_CELL = 2;
/** How far one sees, and over how many pixels before that it grows dark. */
export const SIGHT_REACH = 25 * 16, SIGHT_FADE = 6 * 16;
/** A thing of a place that nobody can look past while it bars the way: a door. */
export const BLOCKS_SIGHT = 'blocks_sight';
/** Left, top, right and bottom in pixels. */
export type SightBox = readonly [left: number, top: number, right: number, bottom: number];

/** The walls of a place, as the number of squares to the nearest one, 0 in a wall. */
export interface SightGround { readonly size: number; readonly near: Uint8Array }

/** Works out the walls once for a place. Things that are `low`, as water and fences are, do not stop the eye. */
export function sightGround(map: CollisionMap, more: readonly SightBox[] = []): SightGround {
  const per = TILE_SIZE_FIXED / FIXED_UNITS_PER_PIXEL / SIGHT_CELL, size = Math.max(map.width, map.height) * per, near = new Uint8Array(size * size).fill(255);
  const wall = (left: number, top: number, right: number, bottom: number) => {
    for (let y = Math.max(0, top); y < Math.min(size, bottom); y++) near.fill(0, y * size + Math.max(0, left), y * size + Math.max(0, Math.min(size, right)));
  };
  for (let y = 0; y < size / per; y++) for (let x = 0; x < size / per; x++)
    if (x >= map.width || y >= map.height || map.blocked[y * map.width + x] !== 0) wall(x * per, y * per, (x + 1) * per, (y + 1) * per);
  const cell = (pixels: number) => Math.round(pixels / SIGHT_CELL), pixels = (fixed: number) => fixed / FIXED_UNITS_PER_PIXEL;
  for (const box of map.obstacles ?? []) if (box.low !== true) wall(cell(pixels(box.left)), cell(pixels(box.top)), cell(pixels(box.right + 1)), cell(pixels(box.bottom + 1)));
  for (const [left, top, right, bottom] of more) wall(cell(left), cell(top), cell(right), cell(bottom));
  // Two sweeps: from above and the left, then from below and the right.
  for (const [start, step] of [[0, 1], [size * size - 1, -1]] as const) for (let at = start, count = size * size; count > 0; count--, at += step) {
    if (near[at] === 0) continue;
    const x = at % size, first = step === 1 ? x === 0 : x === size - 1, last = step === 1 ? x === size - 1 : x === 0, row = at - step * size, inside = row >= 0 && row < near.length;
    let least = near[at]!;
    if (first || last || !inside) least = Math.min(least, 1);
    if (!first) least = Math.min(least, near[at - step]! + 1);
    if (inside) least = Math.min(least, near[row]! + 1, first ? 255 : near[row - step]! + 1, last ? 255 : near[row + step]! + 1);
    near[at] = least;
  }
  return { size, near };
}
/** Whether a point is wall. Outside the place all is wall. */
export const sightWall = ({ size, near }: SightGround, x: number, y: number): boolean => {
  const cx = Math.floor(x / SIGHT_CELL), cy = Math.floor(y / SIGHT_CELL);
  return cx < 0 || cy < 0 || cx >= size || cy >= size || near[cy * size + cx] === 0;
};

const grounds = new WeakMap<RoomPlan, { readonly registry: ContentRegistry; readonly ground: SightGround }>();
/** The walls of a planned place, with those of its things that bar the eye. */
export function roomPlanSightGround(registry: ContentRegistry, plan: RoomPlan, sizeTiles: number): SightGround {
  const known = grounds.get(plan);
  if (known?.registry === registry) return known.ground;
  const things = (plan.things ?? []).filter(({ object }) => registry.objects.get(object)?.components.identity?.tags.includes(BLOCKS_SIGHT) === true);
  const ground = sightGround(roomPlanCollision(plan, sizeTiles), roomThingBoxes(registry, { ...plan, things }));
  grounds.set(plan, { registry, ground });
  return ground;
}
/** The doors that are shut now, among everything somebody has placed. */
export function sightShutters(registry: ContentRegistry, rows: Iterable<PlacedObjectRow>): readonly SightBox[] {
  const doors = [...rows].filter(({ kind }) => registry.objects.get(`object:${kind}`)?.components.identity?.tags.includes(BLOCKS_SIGHT) === true);
  return doors.length === 0 ? [] : placedObjectObstacles(registry, doors).flat().map(({ left, top, right, bottom }) =>
    [left / FIXED_UNITS_PER_PIXEL, top / FIXED_UNITS_PER_PIXEL, (right + 1) / FIXED_UNITS_PER_PIXEL, (bottom + 1) / FIXED_UNITS_PER_PIXEL]);
}

/** Looks in every direction, sorted by angle from 0 to a whole turn. `far` is where each one ends; `ends` says whether a wall ended it. */
export interface SightFan {
  readonly x: number; readonly y: number; readonly reach: number;
  readonly count: number; readonly angle: Float32Array; readonly far: Float32Array; readonly ends: Uint8Array;
  /** Where each even step of the turn begins. */
  readonly first: Uint16Array;
}
const LOOKS = 720, TURN = Math.PI * 2, STEP = TURN / LOOKS, JUMP = 8, HALVINGS = 6;

export function lookAround(ground: SightGround, doors: readonly SightBox[], x: number, y: number, reach = SIGHT_REACH): SightFan {
  const near = doors.filter(([left, top, right, bottom]) => left < x + reach && right > x - reach && top < y + reach && bottom > y - reach);
  const { size, near: walls } = ground;
  const look = (angle: number): number => {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    let end = reach;
    for (const [left, top, right, bottom] of near) {
      const a = (left - x) / dx, b = (right - x) / dx, c = (top - y) / dy, d = (bottom - y) / dy;
      const enter = Math.max(Math.min(a, b), Math.min(c, d)), leave = Math.min(Math.max(a, b), Math.max(c, d));
      if (enter <= leave && leave > 0) end = Math.min(end, Math.max(0, enter));
    }
    for (let far = 0; far < end;) {
      const cx = Math.floor((x + dx * far) / SIGHT_CELL), cy = Math.floor((y + dy * far) / SIGHT_CELL);
      const free = cx < 0 || cy < 0 || cx >= size || cy >= size ? 0 : walls[cy * size + cx]!;
      if (free === 0) {
        // The very edge of the square, so that a straight wall gives a straight line.
        const across = dx === 0 ? -Infinity : ((cx + (dx < 0 ? 1 : 0)) * SIGHT_CELL - x) / dx, down = dy === 0 ? -Infinity : ((cy + (dy < 0 ? 1 : 0)) * SIGHT_CELL - y) / dy;
        return Math.min(far, Math.max(0, across, down));
      }
      far += free === 1 ? 1 : (free - 1) * SIGHT_CELL;
    }
    return end;
  };
  const angle = new Float32Array(LOOKS * 3 + 1), far = new Float32Array(LOOKS * 3 + 1), ends = new Uint8Array(LOOKS * 3 + 1), first = new Uint16Array(LOOKS + 1);
  let count = 0;
  const put = (at: number, distance: number) => { angle[count] = at; far[count] = distance; ends[count++] = distance < reach ? 1 : 0; };
  const start = look(0);
  let before = start;
  for (let index = 0; index < LOOKS; index++) {
    first[index] = count; put(index * STEP, before);
    const after = index === LOOKS - 1 ? start : look((index + 1) * STEP);
    if (Math.abs(after - before) > JUMP) {
      // A corner lies between the two: found by halving, or its shadow would jump as one walks.
      let low = index * STEP, high = low + STEP, lowFar = before, highFar = after;
      for (let halving = 0; halving < HALVINGS; halving++) {
        const middle = (low + high) / 2, distance = look(middle);
        if (Math.abs(distance - lowFar) < Math.abs(distance - highFar)) { low = middle; lowFar = distance; } else { high = middle; highFar = distance; }
      }
      put(low, lowFar); put(high, highFar);
    }
    before = after;
  }
  first[LOOKS] = count; put(TURN, start);
  return { x, y, reach, count, angle, far, ends, first };
}
/** How far the eye reaches in one direction. */
export function sightAlong({ angle, far, first }: SightFan, direction: number): number {
  const turned = ((direction % TURN) + TURN) % TURN, step = Math.min(LOOKS - 1, Math.floor(turned / STEP));
  let at = first[step]!;
  while (at + 1 < first[step + 1]! && angle[at + 1]! <= turned) at++;
  const wide = angle[at + 1]! - angle[at]!;
  return wide <= 0 ? far[at]! : far[at]! + (far[at + 1]! - far[at]!) * Math.min(1, (turned - angle[at]!) / wide);
}
/** Whoever stands against a wall is not behind it. */
const LEAN = 6, SAMPLES = 9;
/** How much of somebody can be seen who stands at a point, 0 to 1. `half` is half their width. Two fifths of a body are as good as all of it. */
export function sightOf(fan: SightFan, x: number, y: number, half = 5): number {
  const dx = x - fan.x, dy = y - fan.y, far = Math.hypot(dx, dy);
  if (far <= half * 2) return 1;
  if (far >= fan.reach) return 0;
  const towards = Math.atan2(dy, dx), wide = Math.atan2(half, far);
  let seen = 0;
  for (let sample = 0; sample < SAMPLES; sample++)
    seen += Math.min(1, Math.max(0, (sightAlong(fan, towards + wide * (sample / (SAMPLES - 1) * 2 - 1)) + LEAN - far) / 2));
  return Math.min(1, seen / SAMPLES * 2.5, (fan.reach - far) / SIGHT_FADE);
}
