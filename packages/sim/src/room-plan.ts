import type { ArtStyle } from './art-styles.js';
import { positionCollides } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, type CollisionMap, type CollisionObstacle } from './state.js';

/**
 * Floor plans of rooms that need not be rectangles (wiki: Roadmap/Mage Tower). All measures are native pixels.
 * A shape is a circle `[middle x, middle y, radius]` or a rectangle `[left, top, right, bottom]`. Shapes of one room share
 * its walls; rooms that touch are open to each other. The server and the client get their walls from `roomPlanCollision`.
 */
export type RoomShape = readonly [x: number, y: number, radius: number] | readonly [left: number, top: number, right: number, bottom: number];
/** Looks of walls and floors. The client paints them along any shape, so each fits every room. */
export const ROOM_WALLS = ['panelled', 'hall', 'study', 'passage', 'stone', 'crimson_cloth', 'violet_cloth', 'teal_cloth', 'glass', 'dome', 'vault', 'dark_stone',
  'old_oak', 'old_red_cloth', 'old_green_cloth', 'old_low_oak', 'old_plaster', 'old_bare_stone', 'old_roof_boards', 'old_high_oak', 'old_great_hall', 'old_blind_arches',
  'union_hall', 'ashguard_hall', 'tent_canvas', 'hut_boards', 'court_painted', 'lodge_logs', 'drain_brick', 'inn_wainscot', 'smithy_stone', 'store_panels', 'joiner_boards', 'loom_panels', 'greenhouse_glass',
  'drain_quay', 'drain_green', 'drain_old', 'drain_dry', 'drain_low', 'drain_warm', 'drain_cistern'] as const;
export const ROOM_FLOORS = ['boards', 'flagstones', 'slate', 'wide_slate', 'teal_stone', 'cellar_stone',
  'old_boards', 'old_laid_wood', 'old_flagstones', 'old_two_stones', 'old_brick', 'old_planks',
  'union_flagstones', 'union_planks', 'ashguard_flags', 'ashguard_planks', 'ashguard_store_flags', 'trodden_earth', 'farm_tiles', 'hut_planks', 'court_flags', 'court_treads', 'lodge_planks', 'lodge_shavings', 'drain_paving', 'inn_boards', 'smithy_setts',
  'drain_quay_flags', 'drain_green_flags', 'drain_old_flags', 'drain_dry_flags', 'drain_low_mud', 'drain_warm_flags', 'drain_cistern_flags'] as const;
/** Rugs and pictures laid into a floor: round ones, and long ones that run along their longer side. */
export const ROOM_ROUND_INLAYS = ['moon_circle', 'rune_ward', 'hex_ward', 'seven_ward', 'chalk_ward', 'brass_ring', 'hearth', 'teal_rug', 'crimson_rug', 'violet_rug', 'braided_rug'] as const;
export const ROOM_LONG_INLAYS = ['teal_runner', 'crimson_runner', 'violet_runner', 'brass_bow', 'old_runner', 'old_rug', 'old_carpet', 'union_rug', 'union_rug_diamond', 'ashguard_rug', 'ashguard_rug_char', 'ashguard_step', 'camp_rug', 'rope_mat', 'court_mat', 'lodge_rug', 'oak_steps'] as const;
export type RoomWall = typeof ROOM_WALLS[number];
export type RoomFloor = typeof ROOM_FLOORS[number];
export type RoomRoundInlay = typeof ROOM_ROUND_INLAYS[number];
export type RoomLongInlay = typeof ROOM_LONG_INLAYS[number];
/** A `worn` one has holes, and its edges are frayed. */
export interface RoomInlay { readonly look: RoomRoundInlay | RoomLongInlay; readonly shape: RoomShape; readonly worn?: true }
/** What the years did to a room that nobody looks after. Works on every wall and floor. */
export interface RoomWear {
  /** Where dust, damp and missing stones are; the wall may have a number of its own. */
  readonly seed: number;
  readonly wallSeed?: number;
  /** Dust lies where chance, in thousandths, is above this; 1000 leaves the floor clean. */
  readonly dust?: number;
  /** Cracks in the floor. `width` is in tenths of a pixel. */
  readonly cracks?: readonly { readonly points: readonly (readonly [x: number, y: number])[]; readonly width: number; readonly seed: number }[];
  /** Thin roots over the floor, out from a point; `from` one angle `to` another in degrees, 0 is to the right, 90 down. */
  readonly roots?: readonly { readonly at: readonly [x: number, y: number]; readonly radius: number; readonly arms: number; readonly from: number; readonly to: number; readonly seed: number }[];
}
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
  /** What a player reads who looks at it from close by, such as at a door that stays shut. */
  readonly words?: string;
}
/** The light of a room. The colour follows the style; `radius` is in pixels, `strength` in thousandths. */
export const ROOM_LIGHTS = ['warm', 'fire', 'rune', 'hex', 'toxin', 'day'] as const;
export const ROOM_HOURS = ['day', 'night'] as const;
export interface RoomLamp {
  readonly at: readonly [x: number, y: number];
  readonly radius: number;
  readonly light: typeof ROOM_LIGHTS[number];
  readonly strength?: number;
  readonly style?: ArtStyle;
  /** Only while the windows are bright, or only while they are dark; without it the lamp shines at all hours. */
  readonly when?: typeof ROOM_HOURS[number];
}
export interface RoomPlanRoom {
  readonly id: string;
  readonly shapes: readonly RoomShape[];
  /** Solid parts inside the shapes: pillars, corners cut off, walls between. */
  readonly solid?: readonly Rectangle[];
  /** Height of the far wall. */
  readonly height: number;
  /** Under a ridge the far wall falls to this height at both sides, and hangs a little in between, as cloth does. For rooms of one rectangle. */
  readonly eaves?: number;
  readonly wall: RoomWall;
  readonly floor: RoomFloor;
  readonly style?: ArtStyle;
  /** The first one lies on top, here and in `inlays`; inlays lie on patches. */
  readonly patches?: readonly RoomPatch[];
  readonly inlays?: readonly RoomInlay[];
  readonly worn?: RoomWear;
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
export const ROOM_HOUSE_KINDS = ['inn', 'general-store', 'carpenter', 'furnisher', 'smith', 'guild', 'garden-cottage', 'orchard-cottage', 'barn', 'greenhouse', 'river-hut', 'river-cottage', 'farmhouse', 'bakery', 'school', 'square-house', 'river-house', 'rope-walk', 'tide-house'] as const;
export type RoomHouseKind = typeof ROOM_HOUSE_KINDS[number];
/** What a house of the village is, and where its keeper and its guests stand: the tile behind the counter, and the one before it. */
export interface RoomHouse {
  readonly kind: RoomHouseKind;
  readonly service: readonly [tileX: number, tileY: number];
  readonly approach: readonly [tileX: number, tileY: number];
}
/** Water lies in a bed below the floor. One looks over it and does not walk through it: a `stream` and a `brook` flow along their longer
 * side, a `pool` is still and clear, a `basin` is still and green. */
export const ROOM_WATERS = ['stream', 'brook', 'pool', 'basin'] as const;
export interface RoomWater { readonly look: typeof ROOM_WATERS[number]; readonly bounds: Rectangle }
/** What a wheel does. Until it is turned, water stands in the ways it `dries` and its `grates` are down; while it is turned, water stands in the ways it `floods`. */
export interface RoomSluice {
  /** The runtime id of the wheel, a placed thing of the space with the state `open`. */
  readonly wheel: string;
  readonly dries?: readonly Rectangle[];
  readonly floods?: readonly Rectangle[];
  /** Bars one can look through. */
  readonly grates?: readonly Rectangle[];
}
export interface RoomPlan {
  /** Its rooms stay dark for everybody until they have been in them; see `room-dark.ts`. */
  readonly dark?: true;
  /** Nobody has drawn a map of it, so the small map stays empty in here. */
  readonly unmapped?: true;
  /** The light everywhere in it while the windows are dark; without it the light of the space at all hours. */
  readonly night?: readonly [red: number, green: number, blue: number];
  /** Only a house in which people of the village live, work or serve; see `living/room-homes.ts`. */
  readonly house?: RoomHouse;
  readonly arrival: readonly [tileX: number, tileY: number];
  readonly exit: readonly [tileX: number, tileY: number];
  /** Painted in this order, so a passage comes before the rooms it joins. */
  readonly rooms: readonly RoomPlanRoom[];
  readonly doors: readonly RoomPlanDoor[];
  readonly things?: readonly RoomThing[];
  readonly lamps?: readonly RoomLamp[];
  /** Parts of a room with a rule of their own, as behind a counter: rows of tiles `[y, from, to, ...]`. Who may be there says `private-areas.ts`. */
  readonly areas?: readonly RoomArea[];
  readonly waters?: readonly RoomWater[];
  /** Planks one walks on over water. */
  readonly bridges?: readonly Rectangle[];
  readonly sluices?: readonly RoomSluice[];
}
export interface RoomArea { readonly id: string; readonly rows: readonly (readonly number[])[]; /** On the deck over these tiles. */ readonly deck?: true }

export type RoomBox = Rectangle;
type Box = RoomBox;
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

/** How high the far wall is at `x`: the same everywhere, or under a ridge highest in the middle. */
export function roomWallHeight({ shapes, height, eaves }: Pick<RoomPlanRoom, 'shapes' | 'height' | 'eaves'>, x: number): number {
  const [left, , right] = shapes[0]!;
  if (eaves === undefined || right === undefined) return height;
  const up = Math.max(0, 1 - Math.abs(x * 2 - left - right) / (right - left));
  return eaves + (height - eaves) * (up - Math.sin(up * Math.PI) * .09);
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
export function joinedBoxes(boxes: readonly Box[]): readonly Box[] {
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
  return joinedBoxes([...walls, ...solid, ...plan.rooms.flatMap(room => (room.fittings ?? []).flatMap(fitting => roomFittingBoxes(room, fitting)))]);
}
/** Where water keeps everybody out: all of it, but not under a bridge. */
export const roomWaterBoxes = (plan: RoomPlan): readonly Box[] =>
  joinedBoxes((plan.bridges ?? []).reduce<readonly Box[]>((boxes, bridge) => boxes.flatMap(box => without(box, bridge)), (plan.waters ?? []).map(({ bounds }) => bounds)));
/** The ways that stand under water while a wheel is turned, or while it is not. */
export const roomSluiceWater = (sluice: RoomSluice, turned: boolean): readonly Box[] => (turned ? sluice.floods : sluice.dries) ?? [];
/** What a wheel keeps out of the way. Nobody has to be moved when it turns: whoever stands inside a new box can walk out of it. */
export const roomSluiceBoxes = (sluice: RoomSluice, turned: boolean): readonly Box[] => [...roomSluiceWater(sluice, turned), ...turned ? [] : sluice.grates ?? []];
const obstacleOf = ([left, top, right, bottom]: Box): CollisionObstacle => ({
  left: left * FIXED_UNITS_PER_PIXEL, top: top * FIXED_UNITS_PER_PIXEL, right: right * FIXED_UNITS_PER_PIXEL - 1, bottom: bottom * FIXED_UNITS_PER_PIXEL - 1,
});
/** Boxes one looks and shoots over. */
export const roomLowObstacles = (boxes: readonly Box[]): readonly CollisionObstacle[] => boxes.map(box => ({ ...obstacleOf(box), low: true }));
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
  const obstacles = [...roomPlanWallBoxes(plan).map(obstacleOf), ...roomLowObstacles(roomWaterBoxes(plan))];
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
    if (room.eaves !== undefined && (room.eaves < TILE || room.eaves > room.height || room.shapes.length !== 1 || isRound(room.shapes[0]!))) problems.push(`${room.id}: a ridge needs one rectangle, and eaves of 16 pixels or more under it`);
    [...room.shapes, ...room.solid ?? [], ...(room.patches ?? []).flatMap(patch => patch.shapes)].forEach(value => shape(value, room.id));
  }
  plan.doors.forEach((door, index) => shape(door.bounds, `door ${index}`));
  for (const [name, boxes] of [['water', (plan.waters ?? []).map(({ bounds }) => bounds)], ['bridge', plan.bridges ?? []],
    ...(plan.sluices ?? []).map(({ wheel, dries = [], floods = [], grates = [] }) => [`wheel ${wheel}`, [...dries, ...floods, ...grates]] as const)] as const) boxes.forEach((box, index) => {
    shape(box, `${name} ${index}`);
    if (roomAt(plan, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2) === undefined) problems.push(`${name} ${index}: lies outside the rooms`);
  });
  for (const { wheel } of plan.sluices ?? []) if (plan.sluices!.filter(other => other.wheel === wheel).length > 1) problems.push(`wheel ${wheel}: is named twice`);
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
  for (const [name, tile] of [['arrival', plan.arrival], ['exit', plan.exit], ...plan.house === undefined ? [] : [['service', plan.house.service], ['approach', plan.house.approach]] as const] as const)
    if (positionCollides(middle(tile), collision)) problems.push(`${name}: stands in a wall`);
  return problems;
}
