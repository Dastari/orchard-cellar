/** Where people can stand, and what covers them there.
 *
 * A thing stands on the ground with its footprint and rises from it by its height. BLOCKED is the footprint, nothing more. BEHIND is
 * free ground where a picture covers whoever stands there; HIDDEN is the part of it where nothing of them is left to see. That is
 * right behind something tall, and the see-through circle shows them, but no door and no find belongs there. UNDER is free ground
 * below something that lies over everybody.
 *
 * Nothing here has rules of its own. The game's collision says where somebody fits, and the game's drawing order says what covers
 * them: a drawing with rank r covers whoever is drawn before it. */
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_PIXELS, collisionTileIsBlockedAtPlane, movementPositionAllowed, positionCollides, type CollisionMap } from '@orchard/sim';
import { compareWorldDepthItems, type WorldDepthItem } from './renderer.js';

export const WALK_AREAS = ['free', 'blocked', 'behind', 'under', 'hidden'] as const;
export type WalkArea = (typeof WALK_AREAS)[number];
export const WALK_BLOCKED = 1, WALK_BEHIND = 2, WALK_UNDER = 3, WALK_HIDDEN = 4;
/** A drawing of a thing, or the ground itself covers in the order of the drawings; what lies over everybody does so always. */
export type WalkCoverKind = 'thing' | 'over';

/** The outline of a person who stands still: a row of pixels above their foot line, and its span from their middle. */
export const WALK_BODY: readonly (readonly [row: number, left: number, right: number])[] = [
  [-27, -3, 4], [-26, -5, 5], [-25, -6, 6], [-24, -7, 6], [-23, -7, 6], [-22, -7, 6], [-21, -7, 6], [-20, -7, 5], [-19, -6, 5], [-18, -6, 5],
  [-17, -6, 5], [-16, -5, 4], [-15, -5, 4], [-14, -5, 4], [-13, -6, 5], [-12, -6, 5], [-11, -5, 4], [-10, -5, 4], [-9, -5, 4],
];
/** The rows of somebody's foot box end so far above their foot line: there they touch the ground. */
export const WALK_SOLES = 6;
const BODY: readonly (readonly [number, number])[] = WALK_BODY.flatMap(([row, left, right], index) => index % 2 ? [] : Array.from({ length: Math.ceil((right - left) / 2) }, (_, at): [number, number] => [left + at * 2, row]));
/** From these shares of a body on, somebody is behind, under, and wholly covered. */
export const WALK_SHARES = { behind: .12, under: .25, hidden: .9 } as const;
/** How much of a pixel must be drawn before it hides anything: shadows do not. */
const DRAWN = 150;
/** So many rows of the ground on top belong to the picture of the wall below it. The game keeps people off them. */
const WALL_RIM = 8;

export interface WalkSight { readonly hidden: number; readonly under: number }
/** What is drawn over each pixel of a part of the picture, one world pixel each. */
export class WalkCover {
  readonly #front: Int32Array; readonly #over: Uint8Array;
  constructor(readonly left: number, readonly top: number, readonly width: number, readonly height: number) {
    const size = width * height; this.#front = new Int32Array(size).fill(-1); this.#over = new Uint8Array(size);
  }
  /** One drawing. `alpha` says how much of pixel (x, y) of this part is drawn; only the box is asked. */
  add(rank: number, kind: WalkCoverKind, box: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }, alpha: (x: number, y: number) => number): void {
    const { width, height } = this, left = Math.max(0, Math.floor(box.left - this.left)), right = Math.min(width, Math.ceil(box.right - this.left)), bottom = Math.min(height, Math.ceil(box.bottom - this.top));
    for (let y = Math.max(0, Math.floor(box.top - this.top)); y < bottom; y++) for (let x = left; x < right; x++) {
      if (alpha(x + this.left, y + this.top) < DRAWN) continue;
      const at = y * width + x; if (kind === 'over') this.#over[at] = 1; else if (this.#front[at]! < rank) this.#front[at] = rank;
    }
  }
  /** What covers somebody whose middle and drawn foot line are here, when the first `before` drawings lie behind them. */
  sight(x: number, footY: number, before: number): WalkSight {
    let hidden = 0, under = 0;
    for (const [dx, dy] of BODY) {
      const px = x + dx - this.left, py = footY + dy - this.top; if (px < 0 || py < 0 || px >= this.width || py >= this.height) continue;
      const at = py * this.width + px; if (this.#over[at]) under++; if (this.#front[at]! >= before) hidden++;
    }
    return { hidden: hidden / BODY.length, under: under / BODY.length };
  }
}
export function walkAreaOf({ hidden, under }: WalkSight): number {
  return under > WALK_SHARES.under ? WALK_UNDER : hidden > WALK_SHARES.hidden ? WALK_HIDDEN : hidden > WALK_SHARES.behind ? WALK_BEHIND : 0;
}

type Depth = Pick<WorldDepthItem, 'footY' | 'mapY' | 'tie' | 'depthOffset' | 'elevationLayer' | 'depthPhase'>;
/** How many of the sorted drawings lie behind somebody with this depth. */
export function walkDrawnBefore(sorted: readonly Depth[], person: Depth): number {
  let low = 0, high = sorted.length;
  while (low < high) { const middle = (low + high) >> 1; if (compareWorldDepthItems(sorted[middle]!, person) > 0) high = middle; else low = middle + 1; }
  return low;
}

export interface WalkGround {
  readonly collision: CollisionMap;
  /** Height of the ground at a tile, as the collision counts it. */
  readonly plane: (tileX: number, tileY: number) => number;
  /** How far up the ground is drawn that somebody with this foot line stands on. */
  readonly lift: (x: number, footY: number) => number;
  /** How far up a tile is drawn, and the most that any tile is. */
  readonly tileLift: (tileX: number, tileY: number) => number; readonly highest: number;
  /** How many drawings lie behind somebody who stands here. */
  readonly before: (x: number, footY: number) => number;
  /** Which tiles are asked at all: those of a deck, when it is looked at alone. Left out: every tile. */
  readonly counts?: (tileX: number, tileY: number) => boolean;
}
/** The areas of a part of the picture, one byte for each world pixel as it is drawn. A place where somebody can stand counts at the
 * pixel under their soles; what is blocked counts where it lies. `step`: every how many pixels somebody is tried. */
export function walkAreas(part: { readonly left: number; readonly top: number; readonly width: number; readonly height: number }, cover: WalkCover, ground: WalkGround, step = 2): Uint8Array {
  const { left, top, width, height } = part, { collision } = ground, areas = new Uint8Array(width * height), stood = new Uint8Array(width * height), U = FIXED_UNITS_PER_PIXEL, T = TILE_SIZE_PIXELS, last = top + height + ground.highest;
  const near = { ...collision, obstacles: (collision.obstacles ?? []).filter(box => box.right / U > left - 8 && box.left / U < left + width + 8 && box.bottom / U > top - 16 && box.top / U < last + 16) };
  const mark = (x: number, y: number, area: number, over: boolean) => { if (x < left || y < top || x >= left + width || y >= top + height) return; const at = (y - top) * width + x - left; if (over || areas[at]! < area) areas[at] = area; };
  // What lies hidden behind higher ground counts too: somebody can stand there.
  for (let soles = Math.floor(top / step) * step; soles < last + step; soles += step) for (let x = Math.floor(left / step) * step; x < left + width; x += step) {
    if (ground.counts?.(Math.floor(x / T), Math.floor((soles - 1) / T)) === false) continue;
    const footY = soles + WALK_SOLES, lift = ground.lift(x, footY), y = soles - lift, at = { x: x * U, y: footY * U };
    // Whoever may not even stay where they are hangs over the edge of a hill.
    if (y <= top - step || y >= top + height || positionCollides(at, near) || !movementPositionAllowed(at, at, near)) continue;
    const area = walkAreaOf(cover.sight(x, Math.round(footY - lift), ground.before(x, footY))), row = Math.round(y);
    if (row >= top && row < top + height && x >= left) stood[(row - top) * width + x - left] = 1;
    if (area) for (let dy = 0; dy < step; dy++) for (let dx = 0; dx < step; dx++) mark(x + dx, row + dy, area, false);
  }
  const free = (x0: number, y0: number, y1: number): boolean => {
    for (let y = Math.max(top, y0); y < Math.min(top + height, y1); y++) for (let x = Math.max(left, x0); x < Math.min(left + width, x0 + T); x++) if (stood[(y - top) * width + x - left]) return true;
    return false;
  };
  for (let tileY = Math.floor(top / T); tileY * T < last; tileY++) for (let tileX = Math.floor(left / T); tileX * T < left + width; tileX++) {
    if (ground.counts?.(tileX, tileY) === false) continue;
    // The front of a wall (its first row still carries the soles of whoever stands at the edge): between the ground on it and the lower ground south of it nobody can stand. On stairs somebody does.
    const foot = (tileY + 1) * T, wall = foot - Math.round(ground.tileLift(tileX, tileY)), base = foot - Math.round(ground.tileLift(tileX, tileY + 1));
    // The ground on top ends a little before the wall, where the picture of the wall begins.
    const rim = wall < base && !free(tileX * T, wall - WALL_RIM + 1, wall + 1) ? wall - WALL_RIM : wall;
    if (wall < base && rim < top + height && base > top && !free(tileX * T, wall + 1, base)) for (let y = rim; y < base; y++) for (let x = tileX * T; x < tileX * T + T; x++) mark(x, y, WALK_BLOCKED, true);
    if (!collisionTileIsBlockedAtPlane(collision, tileX, tileY, ground.plane(tileX, tileY))) continue;
    const y0 = tileY * T - Math.round(ground.tileLift(tileX, tileY)); if (y0 + T <= top || y0 >= top + height) continue;
    for (let y = y0; y < y0 + T; y++) for (let x = tileX * T; x < tileX * T + T; x++) mark(x, y, WALK_BLOCKED, true);
  }
  for (const box of near.obstacles) for (let y = Math.round(box.top / U); y < Math.round((box.bottom + 1) / U); y++) for (let x = Math.max(left, Math.round(box.left / U)); x < Math.min(left + width, Math.round((box.right + 1) / U)); x++) {
    if (ground.counts?.(Math.floor(x / T), Math.floor(y / T)) !== false) mark(x, y - Math.round(ground.tileLift(Math.floor(x / T), Math.floor(y / T))), WALK_BLOCKED, true);
  }
  return areas;
}
/** Puts the answers for a deck over those for the ground: where the floor of a deck is drawn one sees the deck, everywhere else the ground, also what
 * shows of the ground below a deck. `lift`: how far up a tile of the deck is drawn. */
export function layWalkAreas(part: { readonly left: number; readonly top: number; readonly width: number; readonly height: number }, ground: Uint8Array, up: Uint8Array, tiles: Iterable<{ readonly tileX: number; readonly tileY: number; readonly lift: number }>): Uint8Array {
  const { left, top, width, height } = part, T = TILE_SIZE_PIXELS, areas = ground.slice();
  for (const { tileX, tileY, lift } of tiles) {
    const x0 = Math.max(0, tileX * T - left), x1 = Math.min(width, (tileX + 1) * T - left), y0 = tileY * T - Math.round(lift) - top;
    if (x0 < x1) for (let y = Math.max(0, y0); y < Math.min(height, y0 + T); y++) areas.set(up.subarray(y * width + x0, y * width + x1), y * width + x0);
  }
  return areas;
}
/** Whether a blocked pixel lies at the rim of what is blocked. The rim of the part itself is not known, so it does not count. */
export function walkRim(areas: Uint8Array, width: number, at: number): boolean {
  const x = at % width; return x > 0 && areas[at - 1] !== WALK_BLOCKED || x < width - 1 && areas[at + 1] !== WALK_BLOCKED || at >= width && areas[at - width] !== WALK_BLOCKED || at + width < areas.length && areas[at + width] !== WALK_BLOCKED;
}
