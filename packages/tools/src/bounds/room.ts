/** Where somebody can stand in a room of a plan, where a piece hides them, and where they would be shut in. */
import { positionCollides, townLawOf, FIXED_UNITS_PER_PIXEL as U, PLAYER_HITBOX_FOOT_OFFSET, type ContentRegistry } from '@orchard/sim';
import { ROOM_FITTING_HEIGHT, roomCircle } from '@orchard/sim/room-plan';
import { roomPlanCollisionForSpace, roomPlanForSpace, roomThingBoxes } from '@orchard/sim/room-plan-space';
import { FITTING_SHADOW, fittingPaint } from '@orchard/engine/room-fitting-paint';
import { coveredShare, coverOpacity, PERSON, type Silhouette } from '@orchard/engine/person-cover';
import type { SpritePixels } from './pixels.js';

const HALF = PERSON.width / 2, TALL = PERSON.height, SOLE = PERSON.sole;
/** Stretches of floor this narrow, or narrower, look open but lead nowhere. */
const SLIT = 3;
export const PLACE = { blocked: 1, reached: 2, shut: 3 } as const;
export interface RoomPiece {
  readonly object: string; readonly x: number; readonly foot: number; readonly up: number;
  readonly outline: Silhouette;
  /** Without feet it floats: it is above everybody, and nothing on the floor stops them. */
  readonly feet: ReturnType<typeof roomThingBoxes>;
}
export interface RoomCheck {
  /** Pixels from the corner of the space; both grids are this wide. */
  readonly size: number;
  /** For each foot point: see PLACE. */
  readonly place: Uint8Array;
  /** For each foot point somebody can reach: how much of them a piece hides, 0 to 100. */
  readonly hidden: Uint8Array;
  /** Reached places from which every way but back is narrower than somebody can see: the end of a slit. */
  /** For each foot point somebody can reach: how much of them still shows, 0 to 100, when the pieces before them have turned see-through. */
  readonly shown: Uint8Array;
  readonly pieces: readonly RoomPiece[];
  /** For each pixel of the picture: the foot line of the nearest piece or fitting drawn there, 0 where none is. Somebody whose foot is above that line is behind it. */
  readonly front: Int16Array;
  readonly slits: readonly (readonly [x: number, y: number])[];
}
export function roomCheck(registry: ContentRegistry, spaceId: number, pictures: SpritePixels): RoomCheck {
  const { plan } = roomPlanForSpace(registry, spaceId)!, map = roomPlanCollisionForSpace(registry, spaceId)!, size = map.width * 16;
  const free = new Uint8Array(size * size), place = new Uint8Array(size * size), queue: number[] = [];
  for (let y = 8; y < size - 8; y++) for (let x = 8; x < size - 8; x++) if (!positionCollides({ x: x * U, y: y * U }, map)) free[y * size + x] = 1;
  const start = (plan.arrival[1] * 16 + 12) * size + plan.arrival[0] * 16 + 8, seen = new Uint8Array(size * size);
  if (free[start] !== 1) throw new Error(`the door mat of space ${spaceId} is blocked`);
  seen[start] = 1; queue.push(start);
  // The watch brings a prisoner directly into the cell. Check the floor reached from that arrival as well as the door mat.
  const settle = townLawOf(registry)?.settle, cell = settle?.cell;
  if (settle?.room.space !== undefined && cell && registry.spaces.get(settle.room.space)?.spaceId === spaceId) {
    const feet = (cell.tileY * 16 + 8 + PLAYER_HITBOX_FOOT_OFFSET / U) * size + cell.tileX * 16 + 8;
    if (free[feet] !== 1) throw new Error(`the cell arrival of space ${spaceId} is blocked`);
    seen[feet] = 1; queue.push(feet);
  }
  while (queue.length > 0) { const at = queue.pop()!; for (const next of [at + 1, at - 1, at + size, at - size]) if (free[next] === 1 && seen[next] === 0) { seen[next] = 1; queue.push(next); } }
  for (let at = 0; at < place.length; at++) place[at] = free[at] === 1 ? seen[at] === 1 ? PLACE.reached : PLACE.shut : PLACE.blocked;

  const front = new Int16Array(size * size);
  const cover = (x: number, y: number, foot: number) => { if (x >= 0 && y >= 0 && x < size && y < size) front[y * size + x] = Math.max(front[y * size + x]!, foot); };
  const pieces: RoomPiece[] = [], bench = new Int16Array(size * size);
  for (const thing of plan.things ?? []) {
    const { object, at: [x, foot], up = 0 } = thing, components = registry.objects.get(object)?.components;
    // What hangs on a wall is behind everybody.
    if (components?.sprite === undefined || components.identity?.tags.includes('wall_mounted') === true) continue;
    const frame = pictures.frame({ asset: components.sprite.asset, animation: 'base', frame: 0 }, false);
    if (frame === null) throw new Error(`${object}: there is no drawing ${components.sprite.asset}`);
    const { width, height, anchor, rgba } = frame, outline = { width, height, anchor, solid: Uint8Array.from({ length: width * height }, (_, at) => rgba[at * 4 + 3] === 255 ? 1 : 0) };
    pieces.push({ object, x, foot, up, outline, feet: roomThingBoxes(registry, { ...plan, things: [thing] }) });
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) if (outline.solid[j * width + i] === 1) cover(x + i - anchor[0], foot - up + j - anchor[1], foot);
  }
  for (const room of plan.rooms) {
    const circle = roomCircle(room);
    if (circle !== undefined) for (const fitting of room.fittings ?? []) {
      const [cx, cy, radius] = circle, paint = fittingPaint(radius, fitting, false), height = fitting.height ?? ROOM_FITTING_HEIGHT[fitting.look];
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) { const colour = paint(dx + .5, dy + .5); if (colour === null || colour === FITTING_SHADOW) continue; cover(cx + dx, cy + dy, cy + dy + height); bench[(cy + dy) * size + cx + dx] = cy + dy + height; }
    }
  }
  const hidden = new Uint8Array(size * size), shown = new Uint8Array(size * size).fill(100), slits: [number, number][] = [];
  const open = (x: number, y: number) => place[y * size + x] === PLACE.reached;
  for (let y = TALL + SOLE; y < size; y++) for (let x = HALF; x < size - HALF; x++) if (open(x, y)) {
    let behind = 0, benches = 0, share = 0;
    for (let j = y - SOLE - TALL; j < y - SOLE; j++) for (let i = x - HALF; i < x + HALF; i++) { if (front[j * size + i]! > y) behind++; if (bench[j * size + i]! > y) benches++; }
    if (behind === 0) continue;
    const all = HALF * 2 * TALL;
    hidden[y * size + x] = Math.round(behind / all * 100);
    for (const { x: middle, foot, up, outline } of pieces) if (foot > y) share += coveredShare(outline, x - middle, y - foot + up, y - foot);
    shown[y * size + x] = Math.round((1 - behind / all + Math.min(share, behind / all) * (1 - coverOpacity(share + benches / all))) * 100);
  }
  // Wide floor is a square of SLIT + 1 free pixels, and all that touches one. What is left over is a slit.
  const wide = new Uint8Array(size * size);
  for (let y = 0; y < size - SLIT; y++) for (let x = 0; x < size - SLIT; x++) {
    let all = true;
    for (let j = 0; j <= SLIT && all; j++) for (let i = 0; i <= SLIT && all; i++) all = open(x + i, y + j);
    if (all) for (let j = 0; j <= SLIT; j++) for (let i = 0; i <= SLIT; i++) wide[(y + j) * size + x + i] = 1;
  }
  const near = (x: number, y: number) => { for (let j = -SLIT; j <= SLIT; j++) for (let i = -SLIT; i <= SLIT; i++) if (wide[(y + j) * size + x + i] === 1) return true; return false; };
  for (let y = SLIT; y < size - SLIT; y++) for (let x = SLIT; x < size - SLIT; x++) if (open(x, y) && !near(x, y)) slits.push([x, y]);
  return { size, place, hidden, shown, pieces, front, slits };
}

/** A place on each side of every piece where somebody can stand: as far as they can walk to its foot from behind, from both sides and from before it. */
export function standingPlaces({ size, place, pieces }: RoomCheck): readonly { readonly object: string; readonly side: 'north' | 'east' | 'south' | 'west'; readonly x: number; readonly y: number }[] {
  const places: { object: string; side: 'north' | 'east' | 'south' | 'west'; x: number; y: number }[] = [];
  for (const { object, foot, feet: [box] } of pieces) if (box !== undefined) {
    const [left, top, right] = box, middle = Math.round((left + right) / 2), across = Array.from({ length: right - left }, (_, at) => left + at).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    const free = (px: number, py: number) => place[py * size + px] === PLACE.reached;
        const near = (points: readonly (readonly [number, number])[]) => points.find(([px, py]) => free(px, py));
    const down = Array.from({ length: 12 }, (_, at) => foot + 9 - at), out = Array.from({ length: 6 }, (_, at) => at);
    const sides = { north: near(out.flatMap(far => across.map(px => [px, top + 6 - far] as const))), west: near(out.flatMap(far => down.map(py => [left - 4 - far, py] as const))), east: near(out.flatMap(far => down.map(py => [right + 4 + far, py] as const))), south: near(out.flatMap(far => across.map(px => [px, foot + 12 + far] as const))) };
    for (const [side, point] of Object.entries(sides) as [keyof typeof sides, readonly [number, number] | undefined][]) if (point !== undefined) places.push({ object, side, x: point[0], y: point[1] });
  }
  return places;
}
