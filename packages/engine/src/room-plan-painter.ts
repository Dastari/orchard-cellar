import { roomCircle, roomHolds, ROOM_POST_WIDTH, roomShapeDistance, roomWallHeight, type RoomFloor, type RoomPlan, type RoomPlanDoor, type RoomPlanRoom, type RoomShape, type RoomWater } from '@orchard/sim/room-plan';
import { SURVIVAL_CHUNK_TILES } from '@orchard/sim/survival-dimensions';
import { artStyleMap } from './art-styles.js';
import { wetFloor } from './room-water-paint.js';
import { fittingPaint, FITTING_SHADOW } from './room-fitting-paint.js';
import { houseBrass, houseTrim, onTileGrid } from './room-plan-house-patterns.js';
import { homeTrim, rimPiece } from './home-room-patterns.js';
import { courtTrim } from './court-room-patterns.js';
import { lodgeTrim } from './lodge-room-patterns.js';
import { drainStone, drainTrim } from './drain-room-patterns.js';
import { villageTrim } from './room-plan-village-patterns.js';
import { ashguardTrim } from './room-plan-ashguard-patterns.js';
import { unionBrass, unionTrim } from './room-plan-union-patterns.js';
import { hash, mod, ROOM_FLOOR_PATTERNS, ROOM_RAMPS, ROOM_WALL_PATTERNS, roomInlayPattern, ruinedWall, tone, wornFloor, type Colour, type FloorPattern, type InlayPattern } from './room-plan-patterns.js';

/**
 * Paints planned rooms (wiki: Roadmap/Mage Tower). One rule makes the walls of any floor shape: the far wall shows its
 * face, the sides show only their top, the near wall is cut down to its top. That is the floor swept upwards by the wall
 * height, with a rim of coping stones round it. Where a wall is thinner than it is high, its face ends under the rim, so
 * a wall of any thickness has face and top. Everything is painted at two pixels for one native pixel.
 */
const DENSITY = 2;
/** The dark outside. */
const OUTSIDE: Colour = 0x13101a;
/** Width of the rim, and how far the wall's own shadow falls below it, in painted pixels. */
const RIM = 5 * DENSITY, SHADE = 5 * DENSITY, REACH = RIM + 1;
/** Up to this thickness a wall between two floors is one solid piece: full face, closed top. */
const NARROW = 16 * DENSITY, MARGIN = REACH + 2 * (NARROW + 1);
const { stone, brass } = ROOM_RAMPS;

/** Painted pixels, one `0xRRGGBB` each, of a part of the plan. `left` and `top` are painted pixels too. */
export interface RoomPicture { readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly pixels: Uint32Array }

const boundsOf = (shape: RoomShape): readonly [number, number, number, number] => shape.length === 3
  ? [shape[0] - shape[2], shape[1] - shape[2], shape[0] + shape[2], shape[1] + shape[2]] : shape;
/** A stretch of wall. `middle` is where the pattern of a straight one starts; rectangles that touch share it, so their stones run on. */
interface Side { readonly shape: RoomShape; readonly middle: number }
function sidesOf({ shapes, solid = [], wall }: RoomPlanRoom): readonly Side[] {
  const sides: Side[] = [];
  // Walls that repeat with the tiles all count from the same corner of the map.
  if (onTileGrid(wall)) return [...shapes.map(shape => ({ shape, middle: shape.length === 3 ? shape[0] : 0 })), ...solid.map(shape => ({ shape, middle: 0 }))];
  for (const shape of shapes) {
    const touching = shape.length === 3 ? undefined : sides.find(({ shape: other }) => other.length === 4
      && other[0] <= shape[2] && other[2] >= shape[0] && other[1] <= shape[3]! && other[3] >= shape[1]);
    sides.push({ shape, middle: touching?.middle ?? (shape.length === 3 ? shape[0] : (shape[0] + shape[2]) / 2) });
  }
  return [...sides, ...solid.map(shape => ({ shape, middle: sides[0]!.middle }))];
}
/** The running length along a wall and how far it turns to the light. */
const along = ({ shape, middle }: Side, x: number, y: number): readonly [u: number, n: number] =>
  shape.length === 3 ? [Math.atan2(x - shape[0], shape[1] - y) * shape[2], (shape[0] - x) / shape[2]] : [x - middle, 0];

type Look = (x: number, y: number, foot: number) => Colour;
const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7], [-.7, .7], [.7, -.7], [-.7, -.7]] as const;
/** The floor of a room or a doorway with everything let into it. */
function floorOf(floor: FloorPattern, inlays: readonly InlayPattern[], room?: RoomPlanRoom): Look {
  const patches = (room?.patches ?? []).map(({ floor: look, shapes }) => ({ shapes, strip: houseBrass(look) ?? unionBrass(look) ?? ashguardTrim(look) ?? homeTrim(look) ?? courtTrim(look) ?? lodgeTrim(look) ?? drainTrim(look) ?? villageTrim(look) ?? brass, paint: ROOM_FLOOR_PATTERNS[look](shapes) }));
  return (x, y, foot) => {
    for (const inlay of inlays) { const colour = inlay(x, y); if (colour !== null) return colour; }
    for (const patch of patches) if (roomHolds(patch, x, y)) {
      // The join: a brass strip between two dark lines, along any edge that is not a wall.
      const edge = [.5, 1.5, 2].findIndex(far => AROUND.some(([a, b]) => !roomHolds(patch, x + a * far, y + b * far) && roomHolds(room!, x + a * far, y + b * far)));
      return edge < 0 ? patch.paint(x, y, foot) : tone(patch.strip, edge === 1 ? .62 : .1);
    }
    return floor(x, y, foot);
  };
}

/** The floor of a room with the water and the planks of its plan. */
function wateredFloor(plan: RoomPlan, look: RoomFloor, floor: FloorPattern, near: (water: RoomWater) => boolean): FloorPattern {
  return plan.waters === undefined ? floor : wetFloor(floor, drainStone(look) ?? drainTrim(look) ?? stone, plan.waters.filter(near), plan.bridges ?? []);
}

const FLOOR = 1, FACE = 2;
/** Marks every painted pixel whose middle lies in a shape. `gx, gy` is the first pixel of the field. */
function fillShape(field: Uint8Array, shape: RoomShape, gx: number, gy: number, W: number, H: number, value: number): void {
  // The first pixel whose middle lies past a line.
  const past = (line: number, from: number) => Math.floor(line * DENSITY - from - .5) + 1, until = (line: number, from: number) => Math.ceil(line * DENSITY - from - .5);
  const [left, top, right, bottom] = boundsOf(shape), y0 = Math.max(0, past(top, gy)), y1 = Math.min(H, until(bottom, gy));
  for (let j = y0; j < y1; j++) {
    let x0 = left, x1 = right;
    if (shape.length === 3) { const half = Math.sqrt(Math.max(0, shape[2] ** 2 - ((gy + j + .5) / DENSITY - shape[1]) ** 2)); x0 = shape[0] - half; x1 = shape[0] + half; }
    const from = Math.max(0, past(x0, gx)), to = Math.min(W, until(x1, gx));
    if (from < to) field.fill(value, j * W + from, j * W + to);
  }
}
function paintRoom(picture: RoomPicture, room: RoomPlanRoom, plan: RoomPlan): void {
  const { shapes, height } = room, rise = height * DENSITY, boxes = shapes.map(boundsOf);
  const reach = REACH + SHADE;
  // The part of the picture this room can touch.
  const x0 = Math.max(picture.left, Math.floor(Math.min(...boxes.map(b => b[0])) * DENSITY) - reach);
  const x1 = Math.min(picture.left + picture.width, Math.ceil(Math.max(...boxes.map(b => b[2])) * DENSITY) + reach);
  const y0 = Math.max(picture.top, Math.floor(Math.min(...boxes.map(b => b[1])) * DENSITY) - rise - reach);
  const y1 = Math.min(picture.top + picture.height, Math.ceil(Math.max(...boxes.map(b => b[3])) * DENSITY) + reach);
  if (x0 >= x1 || y0 >= y1) return;
  // Every pixel is decided by its surroundings, so parts painted on their own always fit together.
  const gx = x0 - MARGIN, gy = y0 - REACH * 2, W = x1 + MARGIN - gx, H = y1 + REACH * 2 + rise - gy;
  const kind = new Uint8Array(W * H), below = new Int32Array(W * H), other = new Uint8Array(W * H);
  /** Whether a shape reaches into what is looked at. In a maze only a few of all the walls are near. */
  const close = (shape: RoomShape): boolean => {
    const [left, top, right, bottom] = boundsOf(shape);
    return left * DENSITY < gx + W && right * DENSITY > gx && top * DENSITY < gy + H && bottom * DENSITY > gy;
  };
  const mark = (into: Uint8Array, near: Pick<RoomPlanRoom, 'shapes' | 'solid'>) => {
    const floor = near.solid === undefined || !near.solid.some(close) ? into : new Uint8Array(W * H);
    for (const shape of near.shapes) if (close(shape)) fillShape(floor, shape, gx, gy, W, H, 1);
    if (floor === into) return;
    for (const box of near.solid!) if (close(box)) fillShape(floor, box, gx, gy, W, H, 0);
    for (let at = 0; at < floor.length; at++) if (floor[at] === 1) into[at] = 1;
  };
  for (const next of plan.rooms) if (next !== room) mark(other, next);
  for (const door of plan.doors) mark(other, { shapes: [door.bounds] });
  mark(kind, room);
  if (!kind.includes(FLOOR)) return;
  for (let at = 0; at < kind.length; at++) if (kind[at] === FLOOR) other[at] = 0;
  const open = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H && (kind[j * W + i] === FLOOR || other[j * W + i] === 1);
  const rim = houseTrim(room.wall) ?? unionTrim(room.wall) ?? ashguardTrim(room.wall) ?? homeTrim(room.wall) ?? courtTrim(room.wall) ?? lodgeTrim(room.wall) ?? drainTrim(room.wall) ?? villageTrim(room.wall) ?? stone, piece = rimPiece(room.wall), sides = sidesOf(room).filter(({ shape }) => close(shape)), uprights = [...shapes, ...room.solid ?? []].filter(shape => shape.length === 4 && close(shape));
  /** Whether floor begins `step` pixels to the side behind an upright edge; the wall there shows its top, not its face. */
  const upright = (i: number, j: number): boolean => uprights.length > 0 && [1, -1].some(way => {
    for (let step = 1; step <= RIM; step++) if (open(i + way * step, j)) {
      const edge = (gx + i + way * step + (way < 0 ? 1 : 0)) / DENSITY, y = (gy + j + .5) / DENSITY;
      return uprights.some(([left, top, right, bottom]) => (left === edge || right === edge) && y > top && y < bottom!);
    }
    return false;
  });
  const face = (i: number, j: number) => i >= 0 && i < W && kind[j * W + i] === FACE;
  const narrow = (i: number, j: number, ends: (i: number, j: number) => boolean): boolean => {
    let right = 1;
    while (right <= NARROW && !ends(i + right, j)) right++;
    for (let left = 1; left + right <= NARROW + 1; left++) if (ends(i - left, j)) return true;
    return false;
  };
  for (let i = 0; i < W; i++) {
    let foot = -1, through = 0;
    const tall = Math.round(roomWallHeight(room, (gx + i + .5) / DENSITY) * DENSITY);
    for (let j = H - 1; j >= 0; j--) {
      const at = j * W + i;
      if (kind[at] === FLOOR) { foot = j; through = 0; }
      // Floor of another room: the wall behind it is that room's, except where a passage only cuts into the edge of a round one.
      else if (other[at] === 1) { through++; if (through > RIM * 2 || (foot >= 0 && kind[at + W] === FACE)) foot = -1; }
      else if (foot >= 0 && foot - j <= tall) {
        let above = false;
        for (let up = 1; up <= RIM && !above; up++) above = open(i, j - up);
        if (!above && (!upright(i, j) || narrow(i, j, open))) { kind[at] = FACE; below[at] = foot; }
      }
    }
  }
  const nearest = (x: number, y: number): Side => {
    let best = sides[0]!, distance = Infinity;
    for (const side of sides) { const d = Math.abs(roomShapeDistance(side.shape, x, y)); if (d < distance) { distance = d; best = side; } }
    return best;
  };
  const { worn } = room, wall = worn === undefined ? ROOM_WALL_PATTERNS[room.wall] : ruinedWall(room.wall, worn.wallSeed ?? worn.seed), whole = floorOf(wateredFloor(plan, room.floor, ROOM_FLOOR_PATTERNS[room.floor](shapes), ({ bounds }) => close(bounds)), (room.inlays ?? []).map(roomInlayPattern), room);
  const floor = worn === undefined ? whole : wornFloor(whole, room.floor, worn, (x, y) => -Math.min(...shapes.map(shape => roomShapeDistance(shape, x, y))));
  // Rows that hold nothing of the room near a pixel; most of the outside is skipped by them.
  const near = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) { let until = -1; for (let i = 0; i < W; i++) { if (kind[j * W + i] !== 0) until = i + REACH; if (i <= until) near[j * W + i] = 1; }
    until = W; for (let i = W - 1; i >= 0; i--) { if (kind[j * W + i] !== 0) until = i - REACH; if (i >= until) near[j * W + i] = 1; } }
  const shade = artStyleMap(room.style);
  const put = (i: number, j: number, colour: Colour) => { picture.pixels[(gy + j - picture.top) * picture.width + gx + i - picture.left] = shade(colour); };
  for (let j = y0 - gy; j < y1 - gy; j++) for (let i = x0 - gx; i < x1 - gx; i++) {
    const at = j * W + i, x = (gx + i + .5) / DENSITY, y = (gy + j + .5) / DENSITY;
    if (kind[at] === FLOOR) {
      let up = 0;
      while (up < 8 && j - up >= 0 && kind[at - up * W] === FLOOR) up++;
      put(i, j, floor(x, y, up < 8 ? up / 2 : 9));
      continue;
    }
    if (kind[at] === FACE) {
      const foot = (gy + below[at]!) / DENSITY, [u, n] = along(nearest(x, foot), x, foot);
      let top = 0;
      while (top < 9 && kind[at - top * W] === FACE) top++;
      const v = (below[at]! - j - .5) / DENSITY;
      put(i, j, wall({ u, v, n, height: top < 9 ? Math.min(height, v + top / DENSITY - .25) : roomWallHeight(room, x) }));
      continue;
    }
    if (other[at] === 1) continue;
  // The rim: the nearest pixel of the room decides which coping stone this is.
    let distance = Infinity, bi = 0, bj = 0;
    for (let b = -REACH; b <= REACH; b++) {
      const J = j + b;
      if (J < 0 || J >= H || near[J * W + i] === 0) continue;
      for (let a = -REACH; a <= REACH; a++) {
        const I = i + a;
        if (I < 0 || I >= W || kind[J * W + I] === 0) continue;
        const d = a * a + b * b;
        if (d < distance) { distance = d; bi = I; bj = J; }
      }
    }
    distance = Math.sqrt(distance);
    if (distance > RIM + .5) {
      if (narrow(i, j, (a, b) => open(a, b) || face(a, b))) { put(i, j, tone(rim, .7)); continue; }
      // Below a near wall: its cut side, falling into the dark, unless the wall of another room stands there.
      for (let b = 1; b <= SHADE; b++) if (j - b >= 0 && kind[at - b * W] === FLOOR) {
        let taken = false;
        for (let k = 1; k <= rise && !taken && j + k < H; k++) taken = open(i, j + k);
        if (b > RIM && !taken) put(i, j, b > RIM + SHADE - 2 ? 0x17121f : tone(rim, b < RIM + 3 ? .22 : .12));
        break;
      }
      continue;
    }
    const nx = (gx + bi) / DENSITY, ny = (gy + bj) / DENSITY, top = kind[bj * W + bi] === FACE, { shape } = nearest(nx, top ? ny + height : ny);
    const middle = shape.length !== 3 ? null : top && ny < shape[1] - height ? shape[1] - height : !top && ny > shape[1] ? shape[1] : null;
    const run = shape.length === 3 && middle !== null ? Math.atan2(nx - shape[0], middle - ny) * shape[2]
      : Math.abs(bi - i) > Math.abs(bj - j) ? ny : nx;
    const q = mod(run + 400, piece), id = Math.floor((run + 400) / piece), lit = j < bj || i < bi;
    let t = .7 + (hash(id, 1, 8) - .5) * .16;
    if (distance <= 1.01) t = .1; else if (distance < 2.3) t = lit ? .5 : .88; else if (distance / RIM > .88) t = lit ? .95 : .4;
    if (q < .5) t = Math.min(t, .3); else if (q < 1 && distance > 1.1) t += .1;
    put(i, j, tone(rim, t));
  }
}

/** Height of the posts beside an opening. */
const POST = 18;
/** The front of a post: `across` from its outer edge, `down` from its top. */
function postColour(trim: readonly Colour[], across: number, down: number): Colour {
  if (across < .5 || across > 3.9) return tone(trim, .1);
  if (down < 3) return tone(trim, down < 1 ? .95 : .6);
  return tone(trim, down < 3.6 ? .2 : across < 1.4 ? .84 : across < 3 ? .6 : .4);
}
function doorColour(door: RoomPlanDoor, floor: Look, x: number, y: number): Colour | null {
  const trim = houseTrim(door.floor) ?? unionTrim(door.floor) ?? ashguardTrim(door.floor) ?? homeTrim(door.floor) ?? courtTrim(door.floor) ?? lodgeTrim(door.floor) ?? drainTrim(door.floor) ?? villageTrim(door.floor) ?? stone, strip = houseBrass(door.floor) ?? unionBrass(door.floor) ?? ashguardTrim(door.floor) ?? homeTrim(door.floor) ?? courtTrim(door.floor) ?? lodgeTrim(door.floor) ?? drainTrim(door.floor) ?? villageTrim(door.floor) ?? brass, [left, top, right, bottom] = door.bounds, post = Math.min(x - left, right - x);
  if (door.posts === 'side') {
    if (post < 4.4 && y > top - POST && y < top + .6) return postColour(trim, post, y - top + POST);
    if (y < top || y > bottom) return null;
    if (post < 1.6) return tone(strip, post < .4 || post > 1.2 ? .2 : .66);
    return y < top + 2 ? tone(trim, .16) : floor(x, y, 9);
  }
  if (y < top || y > bottom) return null;
  if (door.posts !== 'front') return floor(x, y, 9);
  // The way leads through the wall towards the viewer: the cut wall on both sides seen from above, ending in a post.
  if (post < ROOM_POST_WIDTH + .4) {
    if (y > bottom - POST) return postColour(trim, post, y - bottom + POST);
    const joint = mod(y - bottom + 400, 8.5);
    return tone(trim, post < .5 || post > 3.9 ? .1 : joint < .5 ? .3 : .7 + (hash(Math.floor((y - bottom + 400) / 8.5), left, 8) - .5) * .16);
  }
  const sill = Math.min(y - top, bottom - y);
  if (sill < 1.6) return tone(strip, sill < .4 || sill > 1.2 ? .2 : .66);
  return floor(x, y, post < ROOM_POST_WIDTH + 1.6 ? 1 : 9);
}
function paintDoor(picture: RoomPicture, door: RoomPlanDoor): void {
  const [left, top, right, bottom] = door.bounds, shade = artStyleMap(door.style);
  const floor = floorOf(ROOM_FLOOR_PATTERNS[door.floor]([door.bounds]), (door.inlays ?? []).map(roomInlayPattern));
  for (let j = Math.max(picture.top, (top - POST) * DENSITY); j < Math.min(picture.top + picture.height, bottom * DENSITY); j++)
    for (let i = Math.max(picture.left, left * DENSITY); i < Math.min(picture.left + picture.width, right * DENSITY); i++) {
      const colour = doorColour(door, floor, (i + .5) / DENSITY, (j + .5) / DENSITY);
      if (colour !== null) picture.pixels[(j - picture.top) * picture.width + i - picture.left] = shade(colour);
    }
}

/** The far half of what follows a round wall. Everybody stands before it, so it is part of the ground. */
function paintFittings({ left, top, width, height, pixels }: RoomPicture, room: RoomPlanRoom): void {
  const circle = roomCircle(room), shade = artStyleMap(room.style);
  if (circle === undefined) return;
  const [cx, cy, radius] = circle, x0 = Math.max(left, (cx - radius - 1) * DENSITY), x1 = Math.min(left + width, (cx + radius + 1) * DENSITY);
  const y0 = Math.max(top, (cy - radius - room.height) * DENSITY), y1 = Math.min(top + height, (cy + 1) * DENSITY);
  for (const fitting of room.fittings ?? []) {
    const paint = fittingPaint(radius, fitting, true);
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
      const colour = paint((i + .5) / DENSITY - cx, (j + .5) / DENSITY - cy), at = (j - top) * width + i - left;
      if (colour === null) continue;
      if (colour !== FITTING_SHADOW) { pixels[at] = shade(colour); continue; }
      const under = pixels[at]!;
      pixels[at] = Math.round((under >> 16) * .64) << 16 | Math.round((under >> 8 & 255) * .64) << 8 | Math.round((under & 255) * .64);
    }
  }
}

/** Paints a part of a plan. All four numbers are painted pixels, two for one native pixel. */
export function paintRoomPlan(plan: RoomPlan, left: number, top: number, width: number, height: number): RoomPicture {
  const picture: RoomPicture = { left, top, width, height, pixels: new Uint32Array(width * height).fill(OUTSIDE) };
  for (const room of plan.rooms) paintRoom(picture, room, plan);
  for (const door of plan.doors) paintDoor(picture, door);
  for (const room of plan.rooms) paintFittings(picture, room);
  return picture;
}
const brightness = (colour: Colour): number => (colour >> 16) * 3 + (colour >> 8 & 255) * 6 + (colour & 255);
/** One native pixel for four painted ones: the colour most of them have; of equals the darkest, so thin joints stay. */
export function nativeRoomPicture(picture: RoomPicture): RoomPicture {
  const width = picture.width / 2, height = picture.height / 2, pixels = new Uint32Array(width * height), { pixels: from, width: W } = picture;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = y * 2 * W + x * 2, four = [from[at]!, from[at + 1]!, from[at + W]!, from[at + W + 1]!];
    let best = four[0]!, score = -1;
    for (const colour of four) {
      const count = four.reduce((sum, other) => sum + (other === colour ? 1 : 0), 0);
      if (count > score || (count === score && brightness(colour) < brightness(best))) { best = colour; score = count; }
    }
    pixels[y * width + x] = best;
  }
  return { left: picture.left / 2, top: picture.top / 2, width, height, pixels };
}

/** Paints one ground chunk of a plan into a canvas of `density` pixels for one native pixel. */
export function paintRoomPlanChunk(context: CanvasRenderingContext2D, plan: RoomPlan, chunkX: number, chunkY: number, density: number): void {
  const size = SURVIVAL_CHUNK_TILES * 16 * DENSITY, dense = paintRoomPlan(plan, chunkX * size, chunkY * size, size, size);
  const { width, height, pixels } = density > 1 ? dense : nativeRoomPicture(dense);
  const image = context.createImageData(width, height), data = image.data;
  for (let index = 0; index < pixels.length; index++) {
    // Outside the walls it is black, like everything past the edge of the map: no light changes that, so there is one dark all round.
    const own = pixels[index]!, colour = own === OUTSIDE ? 0 : own, at = index * 4;
    data[at] = colour >> 16; data[at + 1] = colour >> 8 & 255; data[at + 2] = colour & 255; data[at + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}
