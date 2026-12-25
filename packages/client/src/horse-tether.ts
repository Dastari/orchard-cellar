import type { Direction } from '@orchard/sim';
import { HITCHING_RAIL } from '@orchard/sim/horse-cart';

/** The rope from a tied horse to the rail beside it. All places are pixels of the game. */
export interface Point { readonly x: number; readonly y: number }
export interface Tether { readonly mouth: Point; readonly ring: Point; /** The line on the ground by which it sorts: in front of both. */ readonly footY: number }
interface Rail { readonly kind: string; readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly carriedBy?: unknown }

/** The two rings of the rail, from its left tile, and the mouth of a horse, from its feet. */
const RINGS = [3, 13] as const, RING_HEIGHT = 11, TILE = 16;
const mouthOf = (facing: Direction): Point => (facing.includes('left') ? { x: -13, y: -17 } : facing.includes('right') ? { x: 13, y: -17 } : { x: 0, y: facing === 'up' ? -22 : -13 });

/** The nearest ring for a horse that stands here, or null when no rail is in reach. */
export function tetherOf(horse: { readonly x: number; readonly y: number; readonly spaceId: number; readonly facing: Direction }, placed: Iterable<Rail>): Tether | null {
  const lip = mouthOf(horse.facing), mouth = { x: horse.x + lip.x, y: horse.y + lip.y };
  let best: Tether | null = null, least = Infinity;
  for (const { kind, spaceId, tileX, tileY, carriedBy } of placed) {
    if (kind !== HITCHING_RAIL.object || spaceId !== horse.spaceId || carriedBy !== undefined) continue;
    const foot = (tileY + 1) * TILE, left = tileX * TILE;
    // The same reach as on the server, with a tile to spare for a horse that is still drawn on its way.
    const away = Math.hypot(Math.max(left - horse.x, 0, horse.x - left - HITCHING_RAIL.wide * TILE), Math.max(foot - TILE - horse.y, 0, horse.y - foot));
    if (away > (HITCHING_RAIL.reachTiles + 1) * TILE) continue;
    for (const ring of RINGS) {
      const at = { x: left + TILE / 2 + ring, y: foot - RING_HEIGHT }, far = Math.hypot(at.x - mouth.x, at.y - mouth.y);
      if (far < least) { least = far; best = { mouth, ring: at, footY: Math.max(horse.y, foot) + 0.5 }; }
    }
  }
  return best;
}
/** Where the rope lies, in half pixels, every one beside the one before. It hangs down between its ends, but not onto the ground. */
export function ropeCells({ mouth, ring, footY }: Tether): Point[] {
  const ax = Math.round(mouth.x * 2), ay = Math.round(mouth.y * 2), bx = Math.round(ring.x * 2), by = Math.round(ring.y * 2), ground = Math.round(footY * 2) - 3;
  const sag = Math.max(3, 16 - Math.hypot(bx - ax, by - ay) / 8), steps = Math.ceil(2 * (Math.abs(bx - ax) + Math.abs(by - ay) + 4 * sag)), cells: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const k = i / steps, x = Math.round(ax + (bx - ax) * k), y = Math.min(ground, Math.round(ay + (by - ay) * k + 4 * sag * k * (1 - k))), last = cells.at(-1);
    if (last === undefined || last.x !== x || last.y !== y) cells.push({ x, y });
  }
  return cells;
}
/** The colours of the rope that hangs on the rail (`prop_hitching_rail`): its line, its shade, itself and its light. */
const LINE = '#1e1216', TWIST = ['#c8a154', '#e4c67c', '#a37b38'] as const;
export function drawTether(context: CanvasRenderingContext2D, tether: Tether, { cameraX, cameraY, scale }: { readonly cameraX: number; readonly cameraY: number; readonly scale: number }): void {
  const cells = ropeCells(tether), size = scale / 2, left = Math.round(cameraX * scale), top = Math.round(cameraY * scale);
  const put = ({ x, y }: Point, dx: number, dy: number, w: number, h: number) => context.fillRect(Math.round((x + dx) * size) - left, Math.round((y + dy) * size) - top, Math.ceil(w * size), Math.ceil(h * size));
  context.fillStyle = LINE;
  for (const cell of cells) { put(cell, -1, 0, 4, 2); put(cell, 0, -1, 2, 4); }
  cells.forEach((cell, i) => { context.fillStyle = TWIST[Math.floor(i / 2) % TWIST.length]!; put(cell, 0, 0, 2, 2); });
}
/** The rope of this horse, when it is tied and stands still. */
export const tetherFor = (horse: { readonly wanderDirection: string; readonly moving: boolean; readonly spaceId: number }, at: Point, facing: Direction, placed: Iterable<Rail>): Tether | null =>
  horse.wanderDirection === 'tied' && !horse.moving ? tetherOf({ ...at, spaceId: horse.spaceId, facing }, placed) : null;
