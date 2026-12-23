import { roomShapeDistance, type RoomPlan, type RoomPlanDoor, type RoomPlanRoom, type RoomShape } from '@orchard/sim/room-plan';
import { SURVIVAL_CHUNK_TILES } from '@orchard/sim/survival-dimensions';
import { hash, mod, ROOM_FLOOR_PATTERNS, ROOM_RAMPS, ROOM_WALL_PATTERNS, roomInlayPattern, tone, type Colour, type FloorPattern, type InlayPattern } from './room-plan-patterns.js';

/**
 * Paints planned rooms (wiki: Roadmap/Mage Tower). One rule makes the walls of any floor shape: the far wall shows its
 * face, the sides show only their top, the near wall is cut down to its top. That is the floor swept upwards by the wall
 * height, with a rim of coping stones round it. Everything is painted at two pixels for one native pixel.
 */
const DENSITY = 2;
/** The dark outside. */
const OUTSIDE: Colour = 0x13101a;
/** Width of the rim, and how far the wall's own shadow falls below it, in painted pixels. */
const RIM = 5 * DENSITY, SHADE = 5 * DENSITY, REACH = RIM + 1;
const { stone, brass } = ROOM_RAMPS;

/** Painted pixels, one `0xRRGGBB` each, of a part of the plan. `left` and `top` are painted pixels too. */
export interface RoomPicture { readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly pixels: Uint32Array }

/** The running length along the wall of a shape and how far that wall turns to the light. */
function along(shape: RoomShape, x: number, y: number): readonly [u: number, n: number] {
  return shape.length === 3 ? [Math.atan2(x - shape[0], shape[1] - y) * shape[2], (shape[0] - x) / shape[2]] : [x - (shape[0] + shape[2]) / 2, 0];
}
const boundsOf = (shape: RoomShape): readonly [number, number, number, number] => shape.length === 3
  ? [shape[0] - shape[2], shape[1] - shape[2], shape[0] + shape[2], shape[1] + shape[2]] : shape;

function floorAt(inlays: readonly InlayPattern[], floor: FloorPattern, x: number, y: number, foot: number): Colour {
  for (const inlay of inlays) { const colour = inlay(x, y); if (colour !== null) return colour; }
  return floor(x, y, foot);
}

function paintRoom(picture: RoomPicture, room: RoomPlanRoom): void {
  const { shapes, height } = room, rise = height * DENSITY, boxes = shapes.map(boundsOf);
  const reach = REACH + SHADE;
  // The part of the picture this room can touch.
  const x0 = Math.max(picture.left, Math.floor(Math.min(...boxes.map(b => b[0])) * DENSITY) - reach);
  const x1 = Math.min(picture.left + picture.width, Math.ceil(Math.max(...boxes.map(b => b[2])) * DENSITY) + reach);
  const y0 = Math.max(picture.top, Math.floor(Math.min(...boxes.map(b => b[1])) * DENSITY) - rise - reach);
  const y1 = Math.min(picture.top + picture.height, Math.ceil(Math.max(...boxes.map(b => b[3])) * DENSITY) + reach);
  if (x0 >= x1 || y0 >= y1) return;
  // Every pixel is decided by its surroundings, so parts painted on their own always fit together.
  const gx = x0 - REACH, gy = y0 - REACH, W = x1 + REACH - gx, H = y1 + REACH + rise - gy;
  const floors = new Uint8Array(W * H), kind = new Uint8Array(W * H), below = new Int32Array(W * H);
  const inside = (x: number, y: number) => shapes.some(shape => roomShapeDistance(shape, x, y) < 0);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (inside((gx + i + .5) / DENSITY, (gy + j + .5) / DENSITY)) floors[j * W + i] = 1;
  for (let i = 0; i < W; i++) {
    let next = -1;
    for (let j = H - 1; j >= 0; j--) {
      const at = j * W + i;
      if (floors[at] === 1) { next = j; kind[at] = 1; } else if (next >= 0 && next - j <= rise) { kind[at] = 2; below[at] = next; }
    }
  }
  const nearest = (x: number, y: number): RoomShape => {
    let best = shapes[0]!, distance = Infinity;
    for (const shape of shapes) { const d = Math.abs(roomShapeDistance(shape, x, y)); if (d < distance) { distance = d; best = shape; } }
    return best;
  };
  const wall = ROOM_WALL_PATTERNS[room.wall], floor = ROOM_FLOOR_PATTERNS[room.floor](shapes), inlays = (room.inlays ?? []).map(roomInlayPattern);
  // Rows and columns that hold nothing of the room near a pixel; most of the outside is skipped by them.
  const near = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) { let until = -1; for (let i = 0; i < W; i++) { if (kind[j * W + i] !== 0) until = i + REACH; if (i <= until) near[j * W + i] = 1; }
    until = W; for (let i = W - 1; i >= 0; i--) { if (kind[j * W + i] !== 0) until = i - REACH; if (i >= until) near[j * W + i] = 1; } }
  const put = (i: number, j: number, colour: Colour) => { picture.pixels[(gy + j - picture.top) * picture.width + gx + i - picture.left] = colour; };
  for (let j = y0 - gy; j < y1 - gy; j++) for (let i = x0 - gx; i < x1 - gx; i++) {
    const at = j * W + i, x = (gx + i + .5) / DENSITY, y = (gy + j + .5) / DENSITY;
    if (kind[at] === 1) {
      let up = 0;
      while (up < 8 && j - up >= 0 && kind[at - up * W] === 1) up++;
      put(i, j, floorAt(inlays, floor, x, y, up < 8 ? up / 2 : 9));
      continue;
    }
    if (kind[at] === 2) {
      const foot = (gy + below[at]!) / DENSITY, [u, n] = along(nearest(x, foot), x, foot);
      put(i, j, wall({ u, v: (below[at]! - j - .5) / DENSITY, n, height }));
      continue;
    }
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
      // Below a near wall: its cut side, falling into the dark.
      for (let b = 1; b <= SHADE; b++) if (j - b >= 0 && kind[at - b * W] === 1) {
        if (b > RIM) put(i, j, b > RIM + SHADE - 2 ? 0x17121f : tone(stone, b < RIM + 3 ? .22 : .12));
        break;
      }
      continue;
    }
    const nx = (gx + bi) / DENSITY, ny = (gy + bj) / DENSITY, top = kind[bj * W + bi] === 2, shape = nearest(nx, top ? ny + height : ny);
    const middle = shape.length !== 3 ? null : top && ny < shape[1] - height ? shape[1] - height : !top && ny > shape[1] ? shape[1] : null;
    const run = shape.length === 3 && middle !== null ? Math.atan2(nx - shape[0], middle - ny) * shape[2]
      : Math.abs(bi - i) > Math.abs(bj - j) ? ny : nx;
    const q = mod(run + 400, 8.5), id = Math.floor((run + 400) / 8.5), lit = j < bj || i < bi;
    let t = .7 + (hash(id, 1, 8) - .5) * .16;
    if (distance <= 1.01) t = .1; else if (distance < 2.3) t = lit ? .5 : .88; else if (distance / RIM > .88) t = lit ? .95 : .4;
    if (q < .5) t = Math.min(t, .3); else if (q < 1 && distance > 1.1) t += .1;
    put(i, j, tone(stone, t));
  }
}

/** Height of the posts beside an opening. */
const POST = 18;
function doorColour(door: RoomPlanDoor, floor: FloorPattern, inlays: readonly InlayPattern[], x: number, y: number): Colour | null {
  const [left, top, right, bottom] = door.bounds;
  if (door.posts !== true) return y < top || y > bottom ? null : floorAt(inlays, floor, x, y, 9);
  const post = Math.min(x - left, right - x);
  if (post < 4.4 && y > top - POST && y < top + .6) {
    if (post < .5 || post > 3.9) return tone(stone, .1);
    if (y < top - 15) return tone(stone, y < top - 17 ? .95 : .6);
    return tone(stone, y < top - 14.4 ? .2 : post < 1.4 ? .84 : post < 3 ? .6 : .4);
  }
  if (y < top || y > bottom) return null;
  if (post < 1.6) return tone(brass, post < .4 || post > 1.2 ? .2 : .66);
  if (y < top + 2) return tone(stone, .16);
  return floorAt(inlays, floor, x, y, 9);
}
function paintDoor(picture: RoomPicture, door: RoomPlanDoor): void {
  const [left, top, right, bottom] = door.bounds, floor = ROOM_FLOOR_PATTERNS[door.floor]([door.bounds]), inlays = (door.inlays ?? []).map(roomInlayPattern);
  for (let j = Math.max(picture.top, (top - POST) * DENSITY); j < Math.min(picture.top + picture.height, bottom * DENSITY); j++)
    for (let i = Math.max(picture.left, left * DENSITY); i < Math.min(picture.left + picture.width, right * DENSITY); i++) {
      const colour = doorColour(door, floor, inlays, (i + .5) / DENSITY, (j + .5) / DENSITY);
      if (colour !== null) picture.pixels[(j - picture.top) * picture.width + i - picture.left] = colour;
    }
}

/** Paints a part of a plan. All four numbers are painted pixels, two for one native pixel. */
export function paintRoomPlan(plan: RoomPlan, left: number, top: number, width: number, height: number): RoomPicture {
  const picture: RoomPicture = { left, top, width, height, pixels: new Uint32Array(width * height).fill(OUTSIDE) };
  for (const room of plan.rooms) paintRoom(picture, room);
  for (const door of plan.doors) paintDoor(picture, door);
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
    const colour = pixels[index]!, at = index * 4;
    data[at] = colour >> 16; data[at + 1] = colour >> 8 & 255; data[at + 2] = colour & 255; data[at + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}
