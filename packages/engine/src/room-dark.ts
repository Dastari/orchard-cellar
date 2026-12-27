import { roomAt, roomPlanShapes, roomHolds, type RoomPlan, type RoomShape } from '@orchard/sim/room-plan';
import { seenPlan } from '@orchard/sim/room-dark';
import { markCanvasRevision } from './webgl/hooks.js';

/**
 * Covers the rooms of a plan that somebody has not been in yet (wiki: Roadmap/Dark Rooms). The ground is painted whole and
 * once; this lays black over all that belongs to no known room, before anything that stands is drawn. So a new room opens
 * without painting the house again, and tall things of a known room still rise in front of the dark behind them.
 */
export interface DarkRooms {
  /** What can be seen of the plan: its things and lamps. */
  readonly plan: RoomPlan;
  /** Whether a point of the floor lies in a room that is still dark. */
  readonly hides: (x: number, y: number) => boolean;
  readonly cover: RoomCover;
}
/** How black each native pixel is, 0 to 255. Outside the picture there is nothing to cover. */
export interface RoomCover { readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly black: Uint8Array }

/** The rim of coping stones round a room, with its dark line, and the posts of a doorway. */
const RIM = 6, POST = 18, MARGIN = 8;
/** The dark reaches this far into a doorway, in steps. */
const STEPS = [208, 152, 96, 48] as const, STEP = 3;
const box = (shape: RoomShape): readonly [number, number, number, number] => shape.length === 3
  ? [shape[0] - shape[2], shape[1] - shape[2], shape[0] + shape[2], shape[1] + shape[2]] : shape;

export function roomCover(plan: RoomPlan, entered: { has(id: string): boolean }): RoomCover {
  const known = seenPlan(plan, entered), edges = roomPlanShapes(plan).map(box), high = Math.max(...plan.rooms.map(room => room.height));
  const left = Math.floor(Math.min(...edges.map(b => b[0]))) - MARGIN, top = Math.floor(Math.min(...edges.map(b => b[1]))) - high - MARGIN;
  const width = Math.ceil(Math.max(...edges.map(b => b[2]))) + MARGIN - left, height = Math.ceil(Math.max(...edges.map(b => b[3]))) + MARGIN - top;
  const KNOWN = 1, DARK = 2, WAY = 3, empty = () => new Uint8Array(width * height), floor = empty();
  const each = (shape: RoomShape, visit: (at: number, x: number, y: number) => void) => {
    const [l, t, r, b] = box(shape);
    for (let j = Math.floor(t) - top; j < Math.ceil(b) - top; j++) for (let i = Math.floor(l) - left; i < Math.ceil(r) - left; i++) visit(j * width + i, left + i + .5, top + j + .5);
  };
  for (const room of plan.rooms) for (const shape of room.shapes) each(shape, (at, x, y) => { if (roomHolds(room, x, y)) floor[at] = known.rooms.includes(room) ? KNOWN : DARK; });
  const under = floor.slice();
  // A way that nobody can see yet changes nothing about a room it cuts into.
  for (const door of plan.doors) each(door.bounds, at => { if (known.doors.includes(door)) floor[at] = WAY; else if (floor[at] === 0) floor[at] = DARK; });
  /** Marks a floor pixel and the column of wall above it, up to the next floor. */
  const mark = (on: Uint8Array, at: number, rise: number, behindDoor = false) => {
    on[at] = 1;
    for (let up = 1, next = at - width; up <= rise && next >= 0; up++, next -= width) {
      if (floor[next] !== 0 && !(behindDoor && floor[next] === WAY)) break;
      on[next] = 1;
    }
  };
  const rooms = empty(), ways = empty(), others = empty();
  for (const room of plan.rooms) {
    const [on, state] = known.rooms.includes(room) ? [rooms, KNOWN] : [others, DARK];
    // A passage can consist entirely of two doorways. It has no wall of its own
    // to black out above the door posts.
    if (state === DARK) {
      let exposed = false;
      for (const shape of room.shapes) each(shape, (at, x, y) => {
        if (floor[at] === DARK && roomHolds(room, x, y)) exposed = true;
      });
      if (!exposed) continue;
    }
    // A doorway may cut into a curved wall. Its floor is visible, but it cannot lend
    // its visibility to the entire column above it or to a neighbouring room's rim.
    for (const shape of room.shapes) each(shape, (at, x, y) => {
      if (roomHolds(room, x, y) && under[at] === state) mark(on, at, room.height, state === DARK);
    });
  }
  for (const door of known.doors) each(door.bounds, at => { if (floor[at] === WAY) mark(ways, at, POST); });
  // The rim round floor and wall, first along the rows and then down the columns.
  const spread = (from: Uint8Array, step: number, count: number, line: number, lines: number): Uint8Array => {
    const to = new Uint8Array(from.length);
    for (let k = 0; k < lines; k++) { let until = -1; for (let i = -RIM; i < count; i++) { if (i + RIM < count && from[k * line + (i + RIM) * step] === 1) until = i + RIM * 2; if (i >= 0 && i <= until) to[k * line + i * step] = 1; } }
    return to;
  };
  const rim = (from: Uint8Array) => spread(spread(from, 1, width, width, height), width, height, 1, width), seen = rim(rooms), passed = rim(ways), beside = rim(others), black = empty();
  // Beside a doorway stands the wall of the room behind it, and that one is still dark.
  for (let at = 0; at < black.length; at++) {
    const face = floor[at] === 0 && beside[at] === 0 && (seen[at] === 1 || passed[at] === 1);
    black[at] = floor[at] === KNOWN || floor[at] === WAY || face ? 0 : 255;
  }
  // In a doorway the dark begins softly, on the floor and on the jamb rising above its dark end.
  for (const door of known.doors) each(door.bounds, at => {
    if (floor[at] !== WAY) return;
    for (let far = 1; far <= STEPS.length * STEP; far++) if ([at - far, at + far, at - far * width, at + far * width].some(other => floor[other] === DARK)) {
      const shade = STEPS[Math.floor((far - 1) / STEP)]!;
      black[at] = shade;
      for (let up = 1, next = at - width; up <= POST && next >= 0 && floor[next] === 0 && ways[next] === 1 && seen[next] === 0; up++, next -= width) {
        if (black[next]! < shade) black[next] = shade;
      }
      return;
    }
  });
  return { left, top, width, height, black };
}

export function darkRooms(plan: RoomPlan, seen: ReadonlySet<string>): DarkRooms {
  const shown = seenPlan(plan, seen), parts = new Set<unknown>([...shown.rooms, ...shown.doors]), cover = roomCover(plan, seen);
  const hides = plan.dark !== true ? () => false : (x: number, y: number) => {
    const part = roomAt(plan, x, y);
    if (part !== undefined) return !parts.has(part);
    const ix = Math.floor(x) - cover.left, iy = Math.floor(y) - cover.top;
    return ix >= 0 && iy >= 0 && ix < cover.width && iy < cover.height && cover.black[iy * cover.width + ix] === 255;
  };
  return { plan: shown, hides, cover };
}

const pictures = new WeakMap<RoomCover, HTMLCanvasElement>();
function picture(cover: RoomCover): HTMLCanvasElement | null {
  let canvas = pictures.get(cover);
  if (canvas === undefined) {
    canvas = document.createElement('canvas'); canvas.width = cover.width; canvas.height = cover.height;
    const context = canvas.getContext('2d');
    if (context === null) return null;
    const image = context.createImageData(cover.width, cover.height);
    cover.black.forEach((alpha, at) => { image.data[at * 4 + 3] = alpha; });
    context.putImageData(image, 0, 0); markCanvasRevision(canvas); pictures.set(cover, canvas);
  }
  return canvas;
}
/** Lays the dark over the ground. `strength` below 1 lets a cover fade away. */
export function drawRoomCover(context: CanvasRenderingContext2D, cover: RoomCover, cameraX: number, cameraY: number, scale: number, strength = 1): void {
  const canvas = strength <= 0 ? null : picture(cover);
  if (canvas === null) return;
  const before = context.globalAlpha, smooth = context.imageSmoothingEnabled;
  context.globalAlpha = before * strength; context.imageSmoothingEnabled = false;
  context.drawImage(canvas, 0, 0, cover.width, cover.height, Math.round((cover.left - cameraX) * scale), Math.round((cover.top - cameraY) * scale), cover.width * scale, cover.height * scale);
  context.globalAlpha = before; context.imageSmoothingEnabled = smooth;
}
