import type { ArtStyle } from './art-styles.js';
import type { ContentRegistry } from './content/registry.js';
import { positionCollides } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, type CollisionMap, type CollisionObstacle } from './state.js';

/**
 * Floor plans of rooms that need not be rectangles (wiki: Roadmap/Mage Tower). All measures are native pixels.
 * A shape is a circle `[middle x, middle y, radius]` or a rectangle `[left, top, right, bottom]`. Shapes of one room share
 * its walls; rooms that touch are open to each other. The server and the client get their walls from `roomPlanCollision`.
 */
export type RoomShape = readonly [x: number, y: number, radius: number] | readonly [left: number, top: number, right: number, bottom: number];
/** Looks of walls and floors. The client paints them along any shape, so each fits every room. */
export const ROOM_WALLS = ['panelled', 'hall', 'study', 'passage', 'stone', 'crimson_cloth', 'violet_cloth', 'teal_cloth', 'glass', 'dome', 'vault'] as const;
export const ROOM_FLOORS = ['boards', 'flagstones', 'slate', 'wide_slate', 'teal_stone', 'cellar_stone'] as const;
/** Rugs and pictures laid into a floor: round ones, and long ones that run along their longer side. */
export const ROOM_ROUND_INLAYS = ['moon_circle', 'rune_ward', 'hex_ward', 'brass_ring', 'hearth', 'teal_rug', 'crimson_rug', 'violet_rug'] as const;
export const ROOM_LONG_INLAYS = ['teal_runner', 'crimson_runner', 'violet_runner'] as const;
export type RoomWall = typeof ROOM_WALLS[number];
export type RoomFloor = typeof ROOM_FLOORS[number];
export type RoomRoundInlay = typeof ROOM_ROUND_INLAYS[number];
export type RoomLongInlay = typeof ROOM_LONG_INLAYS[number];
export interface RoomInlay { readonly look: RoomRoundInlay | RoomLongInlay; readonly shape: RoomShape }
type Rectangle = readonly [left: number, top: number, right: number, bottom: number];
/** Another floor laid into a part of a room. A brass strip marks the join, so any two floors meet cleanly. */
export interface RoomPatch { readonly floor: RoomFloor; readonly shapes: readonly RoomShape[] }
/** Furniture that follows the wall of a round room, `from` one angle `to` another in degrees: 0 is straight back, 90 to the right. */
export const ROOM_FITTINGS = ['bookcase', 'bottle_case', 'low_case', 'window_seat', 'violet_seat'] as const;
export interface RoomFitting {
  readonly look: typeof ROOM_FITTINGS[number];
  readonly from: number;
  readonly to: number;
  /** Books and bottles are thrown by this number. */
  readonly seed: number;
  /** Height in pixels, when it is not the usual one. */
  readonly height?: number;
}
export const ROOM_FITTING_HEIGHT: Readonly<Record<RoomFitting['look'], number>> = { bookcase: 38, bottle_case: 38, low_case: 13, window_seat: 7, violet_seat: 7 };
/** How far a fitting reaches into the room. */
export const ROOM_FITTING_DEPTH: Readonly<Record<RoomFitting['look'], number>> = { bookcase: 9, bottle_case: 9, low_case: 9, window_seat: 10, violet_seat: 10 };
/** Something that stands in a room, by the middle of its foot. One that hangs on a wall hangs above `at`, `up` pixels over the floor. */
export interface RoomThing {
  readonly object: `object:${string}`;
  readonly at: readonly [x: number, y: number];
  readonly up?: number;
  readonly style?: ArtStyle;
}
/** The light of a room. The colour follows the style; `radius` is in pixels, `strength` in thousandths. */
export const ROOM_LIGHTS = ['warm', 'fire', 'rune', 'hex', 'toxin', 'day'] as const;
export interface RoomLamp {
  readonly at: readonly [x: number, y: number];
  readonly radius: number;
  readonly light: typeof ROOM_LIGHTS[number];
  readonly strength?: number;
  readonly style?: ArtStyle;
}
export interface RoomPlanRoom {
  readonly id: string;
  readonly shapes: readonly RoomShape[];
  /** Solid parts inside the shapes: pillars, corners cut off, walls between. */
  readonly solid?: readonly Rectangle[];
  /** Height of the far wall. */
  readonly height: number;
  readonly wall: RoomWall;
  readonly floor: RoomFloor;
  readonly style?: ArtStyle;
  /** The first one lies on top, here and in `inlays`; inlays lie on patches. */
  readonly patches?: readonly RoomPatch[];
  readonly inlays?: readonly RoomInlay[];
  /** They stand along the wall of the room's first circle. */
  readonly fittings?: readonly RoomFitting[];
}
/** An opening through a wall and the floor that runs through it. Stone posts and brass sills are for a way that leads `side`ways, or to the `front`. */
export const ROOM_POSTS = ['side', 'front'] as const;
export interface RoomPlanDoor {
  readonly bounds: Rectangle;
  readonly floor: RoomFloor;
  readonly posts?: typeof ROOM_POSTS[number];
  readonly style?: ArtStyle;
  readonly inlays?: readonly RoomInlay[];
}
export interface RoomPlan {
  readonly arrival: readonly [tileX: number, tileY: number];
  readonly exit: readonly [tileX: number, tileY: number];
  /** Painted in this order, so a passage comes before the rooms it joins. */
  readonly rooms: readonly RoomPlanRoom[];
  readonly doors: readonly RoomPlanDoor[];
  readonly things?: readonly RoomThing[];
  readonly lamps?: readonly RoomLamp[];
}

type Box = Rectangle;
const TILE = 16;
const isRound = (shape: RoomShape): shape is readonly [number, number, number] => shape.length === 3;
/** Width of the posts of a way to the front; they stand in the way itself. */
export const ROOM_POST_WIDTH = 4;
const opening = ({ bounds: [left, top, right, bottom], posts }: RoomPlanDoor): Box => posts === 'front' ? [left + ROOM_POST_WIDTH, top, right - ROOM_POST_WIDTH, bottom] : [left, top, right, bottom];
export const roomPlanShapes = (plan: RoomPlan): readonly RoomShape[] => [...plan.rooms.flatMap(room => room.shapes), ...plan.doors.map(opening)];

/** Distance from a point to the edge of a shape, negative inside. */
export function roomShapeDistance(shape: RoomShape, x: number, y: number): number {
  if (isRound(shape)) return Math.hypot(x - shape[0], y - shape[1]) - shape[2];
  const dx = Math.max(shape[0] - x, x - shape[2]), dy = Math.max(shape[1] - y, y - shape[3]);
  return Math.hypot(Math.max(0, dx), Math.max(0, dy)) + Math.min(0, Math.max(dx, dy));
}

/** Whether a point is floor of this room. */
export const roomHolds = (room: Pick<RoomPlanRoom, 'shapes' | 'solid'>, x: number, y: number): boolean =>
  room.shapes.some(shape => roomShapeDistance(shape, x, y) < 0) && room.solid?.some(box => roomShapeDistance(box, x, y) < 0) !== true;

/** The room or doorway whose floor holds a point. The later one lies on top. */
export const roomAt = (plan: RoomPlan, x: number, y: number): RoomPlanRoom | RoomPlanDoor | undefined =>
  plan.doors.filter(door => roomShapeDistance(door.bounds, x, y) < 0).at(-1) ?? plan.rooms.filter(room => roomHolds(room, x, y)).at(-1);
/** The stretch of far wall straight above a point of the floor: where it meets the floor, and the shape it follows. */
export function roomWallAbove(plan: RoomPlan, x: number, y: number): { readonly foot: number; readonly shape: RoomShape; readonly room: RoomPlanRoom } | null {
  const room = plan.rooms.filter(candidate => roomHolds(candidate, x, y)).at(-1);
  if (room === undefined) return null;
  let foot = y;
  while (roomHolds(room, x, foot - .5)) foot -= .5;
  const shape = [...room.shapes, ...room.solid ?? []].reduce((best, other) => Math.abs(roomShapeDistance(other, x, foot)) < Math.abs(roomShapeDistance(best, x, foot)) ? other : best);
  return { foot, shape, room };
}

/** How far a box may leave the drawn curve, to either side. */
const TOLERANCE = 1.5;
/** Boxes round a circle at (0, 0), out to `deep` pixels behind it. Each covers a stretch of wall whose depth changes by no more than two tolerances. */
export function curveBoxes(radius: number, deep = TILE): readonly Box[] {
  const boxes: Box[] = [], limit = radius * Math.SQRT1_2, far = Math.ceil(radius) + deep;
  const edge = (v: number) => Math.sqrt(Math.max(0, radius * radius - v * v));
  const span = (start: number, stop: number): readonly [number, number] => {
    let low = Infinity, high = -Infinity;
    for (let v = start; v <= stop; v += .5) { const e = edge(v); low = Math.min(low, e); high = Math.max(high, e); }
    return [low, high];
  };
  let from = -Math.ceil(limit);
  while (from < limit) {
    let end = from + 1;
    while (end < limit) { const [low, high] = span(from, end + 1); if (high - low > TOLERANCE * 2) break; end += 1; }
    const [low, high] = span(from, end), at = Math.round((low + high) / 2);
    boxes.push([at, from, far, end], [-far, from, -at, end], [from, at, end, far], [from, -far, end, -at]);
    from = end;
  }
  // The four corners the stretches above leave open. Nobody can walk there, but nobody may be put there either.
  const corner = Math.ceil(limit);
  boxes.push([corner, corner, far, far], [-far, corner, -corner, far], [corner, -far, far, -corner], [-far, -far, -corner, -corner]);
  return boxes;
}

const overlap = (a: Box, b: Box): Box | null => {
  const box: Box = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return box[0] < box[2] && box[1] < box[3] ? box : null;
};
/** What is left of `box` without `hole`: at most four boxes. */
function without(box: Box, hole: Box): readonly Box[] {
  const cut = overlap(box, hole);
  if (cut === null) return [box];
  const [left, top, right, bottom] = box, parts: Box[] = [];
  if (cut[1] > top) parts.push([left, top, right, cut[1]]);
  if (cut[3] < bottom) parts.push([left, cut[3], right, bottom]);
  if (cut[0] > left) parts.push([left, cut[1], cut[0], cut[3]]);
  if (cut[2] < right) parts.push([cut[2], cut[1], right, cut[3]]);
  return parts;
}
/** The whole tiles a shape touches. */
const tilesOf = (shape: RoomShape): Box => {
  const [left, top, right, bottom] = isRound(shape)
    ? [shape[0] - shape[2], shape[1] - shape[2], shape[0] + shape[2], shape[1] + shape[2]] : shape;
  return [Math.floor(left / TILE) * TILE, Math.floor(top / TILE) * TILE, Math.ceil(right / TILE) * TILE, Math.ceil(bottom / TILE) * TILE];
};
/** The solid part of those tiles. */
function wallsOf(shape: RoomShape): readonly Box[] {
  const tiles = tilesOf(shape);
  if (!isRound(shape)) return without(tiles, shape);
  return curveBoxes(shape[2]).flatMap(([left, top, right, bottom]) => {
    const box = overlap([left + shape[0], top + shape[1], right + shape[0], bottom + shape[1]], tiles);
    return box === null ? [] : [box];
  });
}
function openInto(boxes: readonly Box[], shape: RoomShape): readonly Box[] {
  if (!isRound(shape)) return boxes.flatMap(box => without(box, shape));
  const tiles = tilesOf(shape), walls = wallsOf(shape);
  return boxes.flatMap(box => [...without(box, tiles), ...walls.flatMap(wall => { const part = overlap(box, wall); return part === null ? [] : [part]; })]);
}
/** Joins boxes that share a whole side, and drops those that lie inside another. */
function joined(boxes: readonly Box[]): readonly Box[] {
  let list = [...boxes];
  for (const [side, from, to] of [[0, 1, 3], [1, 0, 2]] as const) {
    list.sort((a, b) => a[side] - b[side] || a[side + 2]! - b[side + 2]! || a[from] - b[from]);
    const next: Box[] = [];
    for (const box of list) {
      const last = next.at(-1);
      if (last !== undefined && last[side] === box[side] && last[side + 2] === box[side + 2] && box[from] <= last[to]) {
        const grown = [...last] as [number, number, number, number]; grown[to] = Math.max(last[to], box[to]); next[next.length - 1] = grown;
      } else next.push(box);
    }
    list = next;
  }
  return list.filter((box, index) => !list.some((other, at) => at !== index && other[0] <= box[0] && other[1] <= box[1]
    && other[2] >= box[2] && other[3] >= box[3] && (at < index || other.some((side, i) => side !== box[i]))));
}

const RADIANS = Math.PI / 180;
export const roomCircle = (room: Pick<RoomPlanRoom, 'shapes'>): readonly [number, number, number] | undefined => room.shapes.find(isRound);
/** Boxes under a fitting. They follow its front within the tolerance, and reach out to the wall behind it. */
export function roomFittingBoxes(room: Pick<RoomPlanRoom, 'shapes'>, { look, from, to }: RoomFitting): readonly Box[] {
  const circle = roomCircle(room);
  if (circle === undefined) return [];
  const [x, y, outer] = circle, inner = outer - ROOM_FITTING_DEPTH[look], boxes: Box[] = [];
  const front = (angle: number): readonly [number, number] => [Math.sin(angle * RADIANS) * inner, -Math.cos(angle * RADIANS) * inner];
  const upright = (angle: number) => Math.abs(Math.sin(angle * RADIANS)) > Math.SQRT1_2;
  for (let start = from; start < to;) {
    const side = upright(start + .5), depth = side ? 0 : 1;
    let end = start + 1;
    while (end < to && upright(end + .5) === side && Math.abs(front(end + 1)[depth]! - front(start)[depth]!) <= TOLERANCE * 2) end += 1;
    end = Math.min(end, to);
    const a = front(start), b = front(end), at = Math.round((a[depth]! + b[depth]!) / 2), spread = [a, b].flatMap(point => [point[1 - depth]!, point[1 - depth]! / inner * outer]), low = Math.floor(Math.min(...spread)), high = Math.ceil(Math.max(...spread));
    const [near, far] = at > 0 ? [at, outer] : [-outer, at];
    boxes.push(side ? [x + near, y + low, x + far, y + high] : [x + low, y + near, x + high, y + far]);
    start = end;
  }
  return boxes;
}

/** Boxes of the walls, and of what follows them, inside tiles that also hold floor. */
export function roomPlanWallBoxes(plan: RoomPlan): readonly Box[] {
  const shapes = roomPlanShapes(plan), walls = shapes.flatMap((shape, index) => shapes.reduce<readonly Box[]>((boxes, other, at) =>
    at === index ? boxes : openInto(boxes, other), wallsOf(shape)));
  // Another room or a doorway may lead through a solid part.
  const solid = plan.rooms.flatMap(room => {
    const others: readonly RoomShape[] = [...plan.rooms.filter(other => other !== room).flatMap(other => other.shapes), ...plan.doors.map(opening)];
    return others.reduce<readonly Box[]>(openInto, room.solid ?? []);
  });
  return joined([...walls, ...solid, ...plan.rooms.flatMap(room => (room.fittings ?? []).flatMap(fitting => roomFittingBoxes(room, fitting)))]);
}
export function roomPlanCollision(plan: RoomPlan, sizeTiles: number): CollisionMap {
  const blocked = new Uint8Array(sizeTiles * sizeTiles).fill(1);
  for (const shape of roomPlanShapes(plan)) {
    const [left, top, right, bottom] = tilesOf(shape);
    for (let y = top; y < bottom; y += TILE) for (let x = left; x < right; x += TILE) {
      // The point of the tile nearest to the middle of a circle decides whether the circle reaches into it.
      if (isRound(shape) && Math.hypot(Math.max(x, Math.min(shape[0], x + TILE)) - shape[0], Math.max(y, Math.min(shape[1], y + TILE)) - shape[1]) >= shape[2]) continue;
      const tileX = x / TILE, tileY = y / TILE;
      if (tileX >= 0 && tileY >= 0 && tileX < sizeTiles && tileY < sizeTiles) blocked[tileY * sizeTiles + tileX] = 0;
    }
  }
  const obstacles: CollisionObstacle[] = roomPlanWallBoxes(plan).map(([left, top, right, bottom]) => ({
    left: left * FIXED_UNITS_PER_PIXEL, top: top * FIXED_UNITS_PER_PIXEL,
    right: right * FIXED_UNITS_PER_PIXEL - 1, bottom: bottom * FIXED_UNITS_PER_PIXEL - 1,
  }));
  return { width: sizeTiles, height: sizeTiles, blocked, elevations: new Int16Array(sizeTiles * sizeTiles), obstacles };
}

/** Why a plan cannot be used; empty when it can. */
export function roomPlanProblems(plan: RoomPlan, sizeTiles: number): readonly string[] {
  const problems: string[] = [], edge = sizeTiles * TILE, ids = new Set<string>();
  const shape = (value: RoomShape, name: string) => {
    const [left, top, right, bottom] = isRound(value)
      ? [value[0] - value[2], value[1] - value[2], value[0] + value[2], value[1] + value[2]] : value;
    if (isRound(value) && value[2] < TILE * 2) problems.push(`${name}: a round room needs a radius of 32 pixels or more`);
    if (left >= right || top >= bottom) problems.push(`${name}: the sides are the wrong way round`);
    if (left < TILE || top < TILE || right > edge - TILE || bottom > edge - TILE) problems.push(`${name}: too close to the edge of the space`);
  };
  if (plan.rooms.length === 0) problems.push('a plan needs a room');
  for (const room of plan.rooms) {
    if (ids.has(room.id)) problems.push(`${room.id}: two rooms have this name`);
    ids.add(room.id);
    if (room.shapes.length === 0) problems.push(`${room.id}: a room needs a shape`);
    if (room.height < TILE || room.height > TILE * 6) problems.push(`${room.id}: walls are 16 to 96 pixels high`);
    [...room.shapes, ...room.solid ?? [], ...(room.patches ?? []).flatMap(patch => patch.shapes)].forEach(value => shape(value, room.id));
  }
  plan.doors.forEach((door, index) => shape(door.bounds, `door ${index}`));
  for (const room of plan.rooms) for (const fitting of room.fittings ?? []) {
    if (roomCircle(room) === undefined) problems.push(`${room.id}: a ${fitting.look} needs a round room`);
    if (fitting.from < -180 || fitting.to > 360 || fitting.from >= fitting.to || fitting.to - fitting.from > 360) problems.push(`${room.id}: a ${fitting.look} has its ends the wrong way round`);
  }
  for (const thing of plan.things ?? []) if (roomAt(plan, ...thing.at) === undefined) problems.push(`${thing.object}: stands outside the rooms`);
  for (const inlay of [...plan.rooms, ...plan.doors].flatMap(part => part.inlays ?? []))
    if (isRound(inlay.shape) !== (ROOM_ROUND_INLAYS as readonly string[]).includes(inlay.look)) problems.push(`${inlay.look}: this one has another shape`);
  if (problems.length > 0) return problems;
  const collision = roomPlanCollision(plan, sizeTiles);
  const middle = ([x, y]: readonly [number, number]) => ({ x: (x * TILE + 8) * FIXED_UNITS_PER_PIXEL, y: (y * TILE + 8) * FIXED_UNITS_PER_PIXEL });
  for (const [name, tile] of [['arrival', plan.arrival], ['exit', plan.exit]] as const)
    if (positionCollides(middle(tile), collision)) problems.push(`${name}: stands in a wall`);
  return problems;
}

/** What the things of a plan keep out of the way. */
export function roomThingObstacles(registry: ContentRegistry, plan: RoomPlan): readonly CollisionObstacle[] {
  return (plan.things ?? []).flatMap(({ object, at: [x, y] }) => {
    const components = registry.objects.get(object)?.components, [halfWidth, depth] = components?.furniture ?? [];
    if (components?.collision?.blocksMovement !== true || typeof halfWidth !== 'number' || typeof depth !== 'number') return [];
    return [{ left: Math.round((x - halfWidth) * FIXED_UNITS_PER_PIXEL), top: Math.round((y - depth) * FIXED_UNITS_PER_PIXEL),
      right: Math.round((x + halfWidth) * FIXED_UNITS_PER_PIXEL) - 1, bottom: Math.round(y * FIXED_UNITS_PER_PIXEL) - 1 }];
  });
}

const collisions = new WeakMap<RoomPlan, { readonly registry: ContentRegistry; readonly collision: CollisionMap }>();
export function roomPlanForSpace(registry: ContentRegistry, spaceId: number): { readonly plan: RoomPlan; readonly sizeTiles: number } | null {
  for (const space of registry.spaces.values()) if (space.spaceId === spaceId && space.retired !== true && space.roomPlan !== undefined)
    return { plan: space.roomPlan, sizeTiles: space.sizeTiles };
  return null;
}
export function roomPlanCollisionForSpace(registry: ContentRegistry, spaceId: number): CollisionMap | null {
  const found = roomPlanForSpace(registry, spaceId);
  if (found === null) return null;
  const known = collisions.get(found.plan);
  if (known?.registry === registry) return known.collision;
  const walls = roomPlanCollision(found.plan, found.sizeTiles), collision = { ...walls, obstacles: [...walls.obstacles ?? [], ...roomThingObstacles(registry, found.plan)] };
  collisions.set(found.plan, { registry, collision });
  return collision;
}
/** Someone saved where a wall now stands gets the doormat; anyone standing clear gets null. */
export function roomPlanRescueTile(registry: ContentRegistry, position: { readonly spaceId: number; readonly x: number; readonly y: number }): { readonly tileX: number; readonly tileY: number } | null {
  const collision = roomPlanCollisionForSpace(registry, position.spaceId);
  if (collision === null || !positionCollides(position, collision)) return null;
  const [tileX, tileY] = roomPlanForSpace(registry, position.spaceId)!.plan.arrival;
  return { tileX, tileY };
}
