import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED as T, type CollisionMap, type CollisionObstacle } from './state.js';
import { collisionCellIndex, PLAYER_HITBOX_FOOT_OFFSET, playerHitboxBounds, positionCollides } from './movement.js';

/** A tile of a frozen path, in world tiles. */
export interface IceTile { readonly x: number; readonly y: number }
/** The tiles travel in the `subject` of a cast, and after `ice:` in that of the spell state that lets people walk there. */
export const writeIce = (tiles: readonly IceTile[]): string => tiles.map(({ x, y }) => `${x}:${y}`).join(',');
export const readIce = (text: string): IceTile[] => text === '' ? [] : text.split(',').map(part => { const [x, y] = part.split(':').map(Number); return { x: x!, y: y! }; });

/** The plates lie a little over the edge of their tile, and so may feet. Without it one tile would be too narrow to walk on without care. */
const LIP = 4 * FIXED_UNITS_PER_PIXEL;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const frozen = new WeakMap<Uint8Array, { readonly key: string; readonly blocked: Uint8Array; readonly edges: readonly CollisionObstacle[]; things?: CollisionMap['obstacles']; obstacles: readonly CollisionObstacle[] }>();
/**
 * The ground as someone on foot meets it while paths of ice lie on the water: those tiles are open, with a narrow lip
 * around them and around the bank they lead to; all else stays. Authority and prediction both ask here, so a step onto
 * the ice is the same step for both. The copy is made once for each ground and set of paths, not for every step.
 */
export function iceCollision(map: CollisionMap, paths: readonly string[]): CollisionMap {
  if (paths.length === 0) return map;
  const key = paths.join(',');
  let known = frozen.get(map.blocked);
  if (known?.key !== key) {
    const blocked = map.blocked.slice(), solid = (x: number, y: number) => { const index = collisionCellIndex(map, x, y); return index >= 0 && blocked[index] !== 0; };
    const path = readIce(key), rims = new Map<number, { left: number; right: number; top: number; bottom: number }>();
    for (const { x, y } of path) { const index = collisionCellIndex(map, x, y); if (index >= 0) blocked[index] = 0; }
    const banks = path.flatMap(({ x, y }) => SIDES.map(([dx, dy]) => ({ x: x + dx, y: y + dy }))).filter(({ x, y }) => collisionCellIndex(map, x, y) >= 0 && !solid(x, y));
    for (const { x, y } of [...path, ...banks]) for (const [dx, dy] of SIDES) if (solid(x + dx, y + dy)) {
      const index = collisionCellIndex(map, x + dx, y + dy), left = (x + dx) * T, top = (y + dy) * T;
      const rim = rims.get(index) ?? { left, top, right: left + T - 1, bottom: top + T - 1 };
      if (dx === 1) rim.left = left + LIP; else if (dx === -1) rim.right = left + T - 1 - LIP; else if (dy === 1) rim.top = top + LIP; else rim.bottom = top + T - 1 - LIP;
      rims.set(index, rim);
    }
    for (const index of rims.keys()) blocked[index] = 0;
    frozen.set(map.blocked, known = { key, blocked, edges: [...rims.values()], obstacles: [...rims.values()] });
  }
  // What stands about changes more often than the ground.
  if (known.things !== map.obstacles) { known.things = map.obstacles; known.obstacles = [...map.obstacles ?? [], ...known.edges]; }
  return { ...map, blocked: known.blocked, obstacles: known.obstacles };
}

/**
 * The path a caster freezes: straight on from where they stand, the way they aim. It begins at the first tile that can
 * freeze, at most two tiles on, and ends at the first that cannot.
 */
export function icePath(from: IceTile, towards: { readonly x: number; readonly y: number }, length: number, freezes: (x: number, y: number) => boolean): IceTile[] {
  const level = Math.abs(towards.x) >= Math.abs(towards.y), dx = level ? Math.sign(towards.x) : 0, dy = level ? 0 : Math.sign(towards.y);
  if (dx === 0 && dy === 0) return [];
  const at = (step: number): IceTile => ({ x: from.x + dx * step, y: from.y + dy * step }), open = (step: number) => { const { x, y } = at(step); return freezes(x, y); };
  const start = [1, 2].find(open), tiles: IceTile[] = [];
  for (let step = start ?? 0; start !== undefined && tiles.length < length && open(step); step += 1) tiles.push(at(step));
  return tiles;
}

type Point = { readonly x: number; readonly y: number };
/** Whether any part of that person's feet is on one of these tiles, or on the edge of the ice and the bank around them. */
export function standsByIce(at: Point, tiles: readonly IceTile[]): boolean {
  const { left, right, top, bottom } = playerHitboxBounds(at);
  return tiles.some(({ x, y }) => right >= (x - 1) * T - LIP && left < (x + 2) * T + LIP && bottom >= (y - 1) * T - LIP && top < (y + 2) * T + LIP);
}
/** The nearest middle of a tile within nine where that person can stand. */
export function nearestBank(map: CollisionMap, at: Point): Point | null {
  const tileX = Math.floor(at.x / T), tileY = Math.floor((at.y - PLAYER_HITBOX_FOOT_OFFSET - 1) / T);
  let best: Point | null = null, near = Infinity;
  for (let y = tileY - 9; y <= tileY + 9; y += 1) for (let x = tileX - 9; x <= tileX + 9; x += 1) {
    const spot = { x: (x + 0.5) * T, y: (y + 0.5) * T + PLAYER_HITBOX_FOOT_OFFSET }, away = Math.hypot(spot.x - at.x, spot.y - at.y);
    if (away < near && !positionCollides(spot, map)) { best = spot; near = away; }
  }
  return best;
}
