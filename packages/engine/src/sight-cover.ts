import { roomAt, roomHolds, roomWallHeight, type RoomPlan, type RoomShape } from '@orchard/sim/room-plan';
import { SIGHT_CELL, SIGHT_FADE, sightWall, type SightFan, type SightGround } from '@orchard/sim/sight-field';
import { markCanvasRevision, webglWorldBackend } from './webgl/hooks.js';

/**
 * The dark over what is out of sight (wiki: Decisions/World-D6). The ground is painted whole and once. Over it lies one small
 * picture, a quarter as fine: nothing over what the eye reaches, a veil over what is remembered, and black over the rest. Drawn
 * large, its edges are soft. It changes only while somebody walks or a door moves.
 */
/** Pixels of the place in one pixel of the cover. */
export const COVER_CELL = 4;
/** What was seen is drawn this much darker when it is out of sight. */
export const VEIL = { full: .74, soft: .4 } as const;
const DARK = '#07080f', RIM = 6, POST = 18, HEIGHT_CELL = 8, SQUARE = 8, LEARN = 4;
type Point = readonly [x: number, y: number];

/** How high the wall rises over a floor: up to the next floor behind it, as the painter draws it. */
export function wallRises(plan: RoomPlan, ground: SightGround): (x: number, foot: number) => number {
  const known = new Map<number, number>();
  const height = (x: number, y: number): number => {
    const key = Math.floor(y / HEIGHT_CELL) * 65_536 + Math.floor(x / HEIGHT_CELL);
    let high = known.get(key);
    if (high === undefined) {
      const part = roomAt(plan, x, y) ?? roomAt(plan, x, y + HEIGHT_CELL / 2);
      known.set(key, high = part === undefined ? 0 : 'height' in part ? roomWallHeight(part, x) : POST);
    }
    return high;
  };
  return (x, foot) => {
    const high = height(x, foot + 3);
    let up = 0;
    while (up < high && sightWall(ground, x, foot - up - SIGHT_CELL / 2)) up += SIGHT_CELL;
    return Math.min(up, high);
  };
}

export interface SightOutline {
  /** The floor in sight. */
  readonly floor: readonly Point[];
  /** The faces of the walls behind it. A face shows when the floor before it does. */
  readonly faces: readonly (readonly Point[])[];
  /** Where walls end the look: round these lies the rim of stones. */
  readonly edges: readonly (readonly Point[])[];
}
/** Whether the line between two points runs along a wall. Angles grow clockwise, so the wall is on its left. */
function wallBetween(ground: SightGround, [ax, ay]: Point, [bx, by]: Point): boolean {
  const long = Math.hypot(bx - ax, by - ay), nx = (by - ay) / long * 4, ny = (ax - bx) / long * 4, x = (ax + bx) / 2, y = (ay + by) / 2;
  return sightWall(ground, x + nx, y + ny) && !sightWall(ground, x - nx, y - ny);
}
export function sightOutline(fan: SightFan, ground: SightGround, rise: (x: number, foot: number) => number): SightOutline {
  const floor: Point[] = [], faces: (readonly Point[])[] = [], edges: (readonly Point[])[] = [];
  let edge: Point[] = [], foot: Point[] = [], top: Point[] = [], before = 0;
  const closeFace = () => { if (foot.length > 1) faces.push([...straightened(foot), ...[...straightened(top)].reverse()]); foot = []; top = []; };
  const closeEdge = () => { if (edge.length > 1) edges.push(straightened(edge)); edge = []; };
  for (let at = 0; at < fan.count; at++) {
    const dx = Math.cos(fan.angle[at]!), dy = Math.sin(fan.angle[at]!), far = fan.far[at]!, x = fan.x + dx * far, y = fan.y + dy * far;
    floor.push([x, y]);
    // Two looks that end far apart may have a corner between them, or a wall seen from the side.
    if (at > 0 && Math.abs(far - before) > 6 && !wallBetween(ground, floor[at - 1]!, [x, y])) { closeFace(); closeEdge(); }
    before = far;
    if (fan.ends[at] === 0) { closeFace(); closeEdge(); continue; }
    edge.push([x, y]);
    const nearX = x - dx * 1.5;
    if (dy < 0 && !sightWall(ground, nearX, y + 3) && sightWall(ground, nearX, y - 3)) { const high = rise(nearX, y); foot.push([x, y + 1]); top.push([x, y - high]); } else closeFace();
  }
  closeFace(); closeEdge();
  return { floor: straightened(floor), faces, edges };
}

/** A part of the cover in cells. `alpha` is how dark all of it is, or -1 where that changes. */
export interface CoverPart { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number; readonly alpha: number }
/** Cells in one block of the cover, and how much darkness may differ within a plain one. */
const BLOCK = 4, PLAIN = 2;
/**
 * Splits the cover into plain parts and the rest. Laying a soft picture over the whole window is the dearest thing of the dark on a
 * Canvas without a graphics card; most of it is plain, and a plain rectangle costs a fraction. What is clear is left out.
 */
export function coverParts(rgba: Uint8ClampedArray | Uint8Array, wide: number, high: number): readonly CoverPart[] {
  const across = Math.ceil(wide / BLOCK), down = Math.ceil(high / BLOCK), done: CoverPart[] = [];
  /** The one darkness of a block and of the cells round it, which its soft edge would mix in. */
  const plain = (bx: number, by: number): number => {
    const x1 = Math.min(wide, (bx + 1) * BLOCK + 1), y1 = Math.min(high, (by + 1) * BLOCK + 1), x0 = Math.max(0, bx * BLOCK - 1), y0 = Math.max(0, by * BLOCK - 1);
    let least = 255, most = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const alpha = rgba[(y * wide + x) * 4 + 3]!; if (alpha < least) least = alpha; if (alpha > most) most = alpha; if (most - least > PLAIN) return -1; }
    return most <= PLAIN ? 0 : most;
  };
  let above: CoverPart[] = [];
  for (let by = 0; by < down; by++) {
    const row: CoverPart[] = [], top = by * BLOCK, bottom = Math.min(high, top + BLOCK);
    for (let bx = 0; bx < across;) {
      const alpha = plain(bx, by); let end = bx + 1;
      while (end < across && plain(end, by) === alpha) end++;
      if (alpha !== 0) {
        const left = bx * BLOCK, right = Math.min(wide, end * BLOCK), over = above.find(part => part.left === left && part.right === right && part.alpha === alpha);
        row.push(over === undefined ? { left, top, right, bottom, alpha } : { ...over, bottom });
        if (over !== undefined) done.splice(done.indexOf(over), 1);
        done.push(row.at(-1)!);
      }
      bx = end;
    }
    above = row;
  }
  return done;
}

type Surface = { readonly canvas: HTMLCanvasElement; readonly context: CanvasRenderingContext2D };
function surface(width: number, height: number, read = false): Surface | null {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', read ? { willReadFrequently: true } : undefined);
  return context === null ? null : { canvas, context };
}
/** Leaves out the points along a straight wall. */
export function straightened(points: readonly Point[]): readonly Point[] {
  const kept: Point[] = [];
  for (const point of points) {
    const [bx, by] = kept.at(-1) ?? point, [ax, ay] = kept.at(-2) ?? point, long = Math.hypot(point[0] - ax, point[1] - ay);
    // Dropped points may add up, so one is kept every few tiles all the same.
    if (kept.length > 1 && long > 0 && long < 96 && Math.abs((bx - ax) * (point[1] - ay) - (by - ay) * (point[0] - ax)) < long * .3 && (bx - ax) * (point[0] - bx) + (by - ay) * (point[1] - by) >= 0) kept.pop();
    kept.push(point);
  }
  return kept;
}
const trace = (context: CanvasRenderingContext2D, points: readonly Point[]) => points.forEach(([x, y], index) => { if (index === 0) context.moveTo(x, y); else context.lineTo(x, y); });
const boxOf = (shape: RoomShape): readonly [number, number, number, number] => shape.length === 3
  ? [shape[0] - shape[2], shape[1] - shape[2], shape[0] + shape[2], shape[1] + shape[2]] : shape;

/** One place for as long as somebody is in it. */
export class SightCover {
  readonly rise: (x: number, foot: number) => number;
  private now?: Surface | null;
  private nowLeft = 0;
  private nowTop = 0;
  private memory?: Surface | null;
  private view?: Surface | null;
  /** What the view is made of. Only a Canvas is drawn in parts: a graphics card lays one picture over everything at once. */
  private parts?: readonly CoverPart[];
  private readonly squares: Uint8Array;
  private readonly wide: number;
  private learnt?: SightFan;
  private learntAt = '';
  private turn = 0;
  private drawn = '';
  private readonly tiles: Uint8Array;
  /** Grows whenever something is seen for the first time. */
  revision = 0;
  /** How many tiles of the place have been seen. */
  tilesSeen = 0;

  constructor(private readonly plan: RoomPlan, private readonly ground: SightGround, private readonly mode: 'full' | 'soft') {
    this.rise = wallRises(plan, ground);
    this.wide = Math.ceil(ground.size * SIGHT_CELL / SQUARE);
    this.squares = new Uint8Array(this.wide * this.wide);
    this.tiles = new Uint8Array(this.wide * this.wide / 4);
  }

  private mark(x: number, y: number): void {
    const cx = Math.floor(x / SQUARE), cy = Math.floor(y / SQUARE), at = cy * this.wide + cx;
    if (cx >= 0 && cy >= 0 && cx < this.wide && cy < this.wide && this.squares[at] === 0) {
      this.squares[at] = 1; this.revision++;
      const tile = (cy >> 1) * this.wide / 2 + (cx >> 1);
      if (this.tiles[tile] === 0) { this.tiles[tile] = 1; this.tilesSeen++; }
    }
  }
  /** Whether the floor here has been in sight; also just before a wall, where things stand and hang. */
  remembers(x: number, y: number): boolean {
    if (this.mode === 'soft') return true;
    const seen = (px: number, py: number) => this.squares[Math.floor(py / SQUARE) * this.wide + Math.floor(px / SQUARE)] === 1;
    return seen(x, y) || seen(x, y + SQUARE) || seen(x - SQUARE, y) || seen(x + SQUARE, y);
  }

  /** Whether anything that belongs to a point may have been in sight: a wide thing shows before the middle of its foot does. */
  near(x: number, y: number): boolean {
    if (this.mode === 'soft') return true;
    const cx = Math.floor(x / SQUARE), cy = Math.floor(y / SQUARE);
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (this.squares[(cy + dy) * this.wide + cx + dx] === 1) return true;
    return false;
  }

  /** Whether the small map shows a tile: floor that was in sight, or the wall beside it. */
  mapped(tileX: number, tileY: number): boolean {
    if (this.mode === 'soft') return true;
    for (let y = tileY - 1; y <= tileY + 1; y++) for (let x = tileX - 1; x <= tileX + 1; x++) if (x >= 0 && this.tiles[y * this.wide / 2 + x] === 1) return true;
    return false;
  }

  /** The eye is here now. `at` differs when a door has moved. */
  look(fan: SightFan, at = ''): void {
    this.turn++;
    const learns = this.mode === 'full' && (this.learnt === undefined || Math.hypot(this.learnt.x - fan.x, this.learnt.y - fan.y) >= LEARN || at !== this.learntAt);
    if (learns) { this.learnt = fan; this.learntAt = at; }
    if (learns) for (let at = 0; at < fan.count; at++) {
      const dx = Math.cos(fan.angle[at]!), dy = Math.sin(fan.angle[at]!), end = Math.min(fan.far[at]!, fan.reach - SIGHT_FADE / 2);
      for (let far = 0; far < end; far += SQUARE * .75) this.mark(fan.x + dx * far, fan.y + dy * far);
    }
    const size = Math.ceil(fan.reach * 2 / COVER_CELL) + 4, now = this.now ??= surface(size, size);
    if (now === null) return;
    const { context } = now, { floor, faces, edges } = sightOutline(fan, this.ground, this.rise);
    this.nowLeft = (Math.floor((fan.x - fan.reach) / COVER_CELL) - 1) * COVER_CELL; this.nowTop = (Math.floor((fan.y - fan.reach) / COVER_CELL) - 1) * COVER_CELL;
    context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, size, size);
    context.setTransform(1 / COVER_CELL, 0, 0, 1 / COVER_CELL, -this.nowLeft / COVER_CELL, -this.nowTop / COVER_CELL);
    const light = context.createRadialGradient(fan.x, fan.y, fan.reach - SIGHT_FADE, fan.x, fan.y, fan.reach);
    light.addColorStop(0, 'rgba(0,0,0,1)'); light.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = light; context.strokeStyle = light; context.lineWidth = RIM * 2; context.lineJoin = 'round'; context.lineCap = 'round';
    context.beginPath(); trace(context, floor); context.fill();
    context.beginPath();
    for (const edge of edges) trace(context, edge);
    for (const face of faces) { trace(context, face); context.closePath(); }
    context.stroke();
    context.beginPath();
    for (const face of faces) { trace(context, face); context.closePath(); }
    context.fill();
    if (learns) this.past()?.context.drawImage(now.canvas, this.nowLeft / COVER_CELL, this.nowTop / COVER_CELL);
  }

  /** Rooms somebody knows from an earlier day. */
  recall(rooms: Iterable<string>): void {
    if (this.mode === 'soft') return;
    const known = new Set(rooms), context = this.past()?.context;
    for (const room of this.plan.rooms) if (known.has(room.id)) for (const shape of room.shapes) {
      const [left, top, right, bottom] = boxOf(shape);
      for (let y = Math.floor(top / COVER_CELL) * COVER_CELL + 2; y < bottom; y += COVER_CELL) for (let x = Math.floor(left / COVER_CELL) * COVER_CELL + 2; x < right; x += COVER_CELL) {
        if (!roomHolds(room, x, y)) continue;
        this.mark(x, y);
        const up = sightWall(this.ground, x, y - COVER_CELL) ? this.rise(x, y - 2) : 0;
        context?.fillRect((x - 6) / COVER_CELL, (y - 6 - up) / COVER_CELL, 12 / COVER_CELL, (12 + up) / COVER_CELL);
      }
    }
    this.turn++;
  }
  private past(): Surface | null {
    const size = Math.ceil(this.ground.size * SIGHT_CELL / COVER_CELL);
    return this.memory ??= surface(size, size);
  }

  /** Lays it over the ground and over what is only remembered, before anything in sight is drawn. */
  draw(context: CanvasRenderingContext2D, cameraX: number, cameraY: number, scale: number, width: number, height: number): void {
    const left = Math.floor(cameraX / COVER_CELL) - 1, top = Math.floor(cameraY / COVER_CELL) - 1;
    const wide = Math.ceil(width / scale / COVER_CELL) + 3, high = Math.ceil(height / scale / COVER_CELL) + 3;
    const whole = webglWorldBackend(context) !== undefined;
    if (this.view === undefined || this.view !== null && (this.view.canvas.width !== wide || this.view.canvas.height !== high)) { this.view = surface(wide, high, !whole); this.drawn = ''; }
    const view = this.view;
    if (view === null) return;
    const key = `${this.turn}:${left}:${top}`;
    if (key !== this.drawn) {
      this.drawn = key; this.parts = undefined;
      const into = view.context, veil = VEIL[this.mode];
      into.globalCompositeOperation = 'copy'; into.globalAlpha = this.mode === 'soft' ? veil : 1; into.fillStyle = DARK; into.fillRect(0, 0, wide, high);
      into.globalCompositeOperation = 'destination-out';
      if (this.mode === 'full' && this.memory) { into.globalAlpha = 1 - veil; into.drawImage(this.memory.canvas, -left, -top); }
      into.globalAlpha = 1;
      if (this.now) into.drawImage(this.now.canvas, this.nowLeft / COVER_CELL - left, this.nowTop / COVER_CELL - top);
      markCanvasRevision(view.canvas, ++revisions);
    }
    const { imageSmoothingEnabled: smooth, globalAlpha: alpha, fillStyle } = context, x = (cell: number) => ((left + cell) * COVER_CELL - cameraX) * scale, y = (cell: number) => ((top + cell) * COVER_CELL - cameraY) * scale;
    const picture = () => context.drawImage(view.canvas, 0, 0, wide, high, x(0), y(0), wide * COVER_CELL * scale, high * COVER_CELL * scale);
    context.imageSmoothingEnabled = true;
    if (whole) picture();
    else for (const part of this.parts ??= coverParts(view.context.getImageData(0, 0, wide, high).data, wide, high)) {
      // Whole pixels, so that two parts neither overlap nor leave a line between them.
      const x0 = Math.max(0, Math.round(x(part.left))), y0 = Math.max(0, Math.round(y(part.top))), across = Math.min(width, Math.round(x(part.right))) - x0, down = Math.min(height, Math.round(y(part.bottom))) - y0;
      if (across <= 0 || down <= 0) continue;
      if (part.alpha > 0) { context.globalAlpha = alpha * part.alpha / 255; context.fillStyle = DARK; context.fillRect(x0, y0, across, down); context.globalAlpha = alpha; continue; }
      context.save(); context.beginPath(); context.rect(x0, y0, across, down); context.clip(); picture(); context.restore();
    }
    context.imageSmoothingEnabled = smooth; context.fillStyle = fillStyle;
  }
}
let revisions = 0;
