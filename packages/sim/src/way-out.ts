import { collisionCellIndex, collisionTileIsBlockedAtPlane, playerHitboxBounds } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle, type Vec2Fixed } from './state.js';

/** Every second pixel: any passage somebody can walk through with a little room is found. */
const GRID = 2 * FIXED_UNITS_PER_PIXEL;
const PER_TILE = TILE_SIZE_FIXED / GRID;
/** Tiles, both ends included. */
export interface TileArea { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }
interface Ground { readonly area: TileArea; readonly width: number; readonly height: number; readonly shut: Uint8Array }

const body = playerHitboxBounds({ x: 0, y: 0 });
function shut(ground: Ground, { left, right, top, bottom }: CollisionObstacle) {
  const { area, width, height, shut: cells } = ground, x0 = area.minX * TILE_SIZE_FIXED, y0 = area.minY * TILE_SIZE_FIXED;
  const from = Math.max(0, Math.ceil((left - body.right - x0) / GRID)), to = Math.min(width - 1, Math.floor((right - body.left - x0) / GRID));
  const last = Math.min(height - 1, Math.floor((bottom - body.top - y0) / GRID));
  if (from > to) return;
  for (let y = Math.max(0, Math.ceil((top - body.bottom - y0) / GRID)); y <= last; y++) cells.fill(1, y * width + from, y * width + to + 1);
}
/** Where a player can stand: the walls and obstacles, each wider by the player's own size. */
function groundOf(map: CollisionMap, area: TileArea): Ground {
  const width = (area.maxX - area.minX + 1) * PER_TILE, height = (area.maxY - area.minY + 1) * PER_TILE;
  const ground = { area, width, height, shut: new Uint8Array(width * height) };
  for (let y = area.minY - 1; y <= area.maxY + 1; y++) for (let x = area.minX - 1; x <= area.maxX + 1; x++) {
    const plane = map.fixedTerrainPlane ?? map.elevations?.[collisionCellIndex(map, x, y)] ?? 0;
    if (collisionTileIsBlockedAtPlane(map, x, y, plane)) {
      shut(ground, { left: x * TILE_SIZE_FIXED, top: y * TILE_SIZE_FIXED, right: (x + 1) * TILE_SIZE_FIXED - 1, bottom: (y + 1) * TILE_SIZE_FIXED - 1 });
    }
  }
  for (const obstacle of map.obstacles ?? []) shut(ground, obstacle);
  return ground;
}
function withObstacles(ground: Ground, added: readonly CollisionObstacle[]): Ground {
  const next = { ...ground, shut: ground.shut.slice() };
  for (const obstacle of added) shut(next, obstacle);
  return next;
}
/** Marks everything that can be walked to from the starting points with `mark`. */
function flood({ width, height, shut: cells }: Ground, seen: Int32Array, mark: number, starts: readonly number[]) {
  const queue = starts.filter((at) => cells[at] === 0 && seen[at] === 0);
  for (const at of queue) seen[at] = mark;
  while (queue.length) {
    const at = queue.pop()!, x = at % width;
    for (const to of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
      if (to < 0 || to >= width * height || cells[to] !== 0 || seen[to] !== 0) continue;
      seen[to] = mark;
      queue.push(to);
    }
  }
}
function parts(ground: Ground) {
  const seen = new Int32Array(ground.shut.length);
  for (let at = 0, mark = 1; at < seen.length; at++) if (ground.shut[at] === 0 && seen[at] === 0) flood(ground, seen, mark++, [at]);
  return seen;
}
/** Whether the new obstacles cut ground in two that was in one piece right around them. */
function divides(before: Ground, after: Ground) {
  const old = parts(before), now = parts(after), piece = new Map<number, number>();
  for (let at = 0; at < now.length; at++) {
    if (now[at] === 0) continue;
    const known = piece.get(old[at]!);
    if (known === undefined) piece.set(old[at]!, now[at]!);
    else if (known !== now[at]) return true;
  }
  return false;
}
function openArea({ blocked, width, height, originX = 0, originY = 0 }: CollisionMap): TileArea {
  let minX = width, minY = height, maxX = 0, maxY = 0;
  for (let y = 0; y < height; y++) {
    const from = blocked.subarray(y * width, (y + 1) * width).indexOf(0);
    if (from < 0) continue;
    minX = Math.min(minX, from);
    maxX = Math.max(maxX, blocked.subarray(y * width, (y + 1) * width).lastIndexOf(0));
    minY = Math.min(minY, y);
    maxY = y;
  }
  return { minX: minX + originX, minY: minY + originY, maxX: Math.max(minX, maxX) + originX, maxY: Math.max(minY, maxY) + originY };
}
/**
 * Whether new obstacles would shut somebody in: a person who can walk to a way out now, and could not any more.
 * Nobody is held to a way out they do not have already, such as somebody behind a closed gate.
 *
 * `exits` are tiles; a door is used from the tiles around it. `area` is the ground people walk on in this space; left
 * out, it is everything that is not solid.
 */
export function closesWayOut(
  map: CollisionMap, added: readonly CollisionObstacle[], people: readonly Vec2Fixed[],
  exits: readonly { readonly tileX: number; readonly tileY: number }[], area: TileArea = openArea(map),
): boolean {
  if (added.length === 0 || people.length === 0 || exits.length === 0) return false;
  const tile = (value: number) => Math.floor(value / TILE_SIZE_FIXED);
  const near = groundOf(map, {
    minX: tile(Math.min(...added.map((o) => o.left))) - 2, minY: tile(Math.min(...added.map((o) => o.top))) - 2,
    maxX: tile(Math.max(...added.map((o) => o.right))) + 2, maxY: tile(Math.max(...added.map((o) => o.bottom))) + 2,
  });
  // Nearly always there is a way around it on the spot, and the rest of the ground need not be looked at.
  if (!divides(near, withObstacles(near, added))) return false;
  const before = groundOf(map, area), after = withObstacles(before, added);
  const cell = (ground: Ground, x: number, y: number) => (
    x < 0 || y < 0 || x >= ground.width || y >= ground.height ? [] : [y * ground.width + x]);
  const doors = exits.flatMap(({ tileX, tileY }) => {
    const found: number[] = [];
    for (let y = 0; y < 3 * PER_TILE; y++) for (let x = 0; x < 3 * PER_TILE; x++) {
      found.push(...cell(before, (tileX - 1 - area.minX) * PER_TILE + x, (tileY - 1 - area.minY) * PER_TILE + y));
    }
    return found;
  });
  const reached = (ground: Ground) => {
    const seen = new Int32Array(ground.shut.length);
    flood(ground, seen, 1, doors);
    return people.map(({ x, y }) => {
      const column = (x - area.minX * TILE_SIZE_FIXED) / GRID, row = (y - area.minY * TILE_SIZE_FIXED) / GRID;
      return [Math.floor(column), Math.ceil(column)].some((i) => [Math.floor(row), Math.ceil(row)].some((j) => cell(ground, i, j).some((at) => seen[at] === 1)));
    });
  };
  const still = reached(after);
  return still.includes(false) && reached(before).some((could, i) => could && !still[i]);
}
