import { collisionCellIndex, collisionTileIsBlockedAtPlane, playerHitboxBounds } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle, type Vec2Fixed } from './state.js';

/** Every second pixel: any passage somebody can walk through with a little room is found. */
const GRID = 2 * FIXED_UNITS_PER_PIXEL;
const PER_TILE = TILE_SIZE_FIXED / GRID;
/** Tiles, both ends included. */
export interface TileArea { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }
interface Ground { readonly area: TileArea; readonly width: number; readonly height: number; readonly shut: Uint8Array }

const body = playerHitboxBounds({ x: 0, y: 0 });
function shutBox(
  cells: Uint8Array, width: number, height: number, x0: number, y0: number,
  { left, right, top, bottom }: CollisionObstacle,
) {
  const from = Math.max(0, Math.ceil((left - body.right - x0) / GRID));
  const to = Math.min(width - 1, Math.floor((right - body.left - x0) / GRID));
  const last = Math.min(height - 1, Math.floor((bottom - body.top - y0) / GRID));
  if (from > to) return;
  for (let y = Math.max(0, Math.ceil((top - body.bottom - y0) / GRID)); y <= last; y++) {
    cells.fill(1, y * width + from, y * width + to + 1);
  }
}
function shut(ground: Ground, obstacle: CollisionObstacle) {
  shutBox(ground.shut, ground.width, ground.height, ground.area.minX * TILE_SIZE_FIXED, ground.area.minY * TILE_SIZE_FIXED, obstacle);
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
/** Ladders have a single approach tile. Ordinary doors can be used from either side. */
interface ExitTile { readonly tileX: number; readonly tileY: number; readonly exact?: boolean }
function exitCells(ground: Ground, exits: readonly ExitTile[]): number[] {
  const found: number[] = [];
  for (const { tileX, tileY, exact } of exits) {
    const radius = exact ? 0 : 1, size = (2 * radius + 1) * PER_TILE;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const cx = (tileX - radius - ground.area.minX) * PER_TILE + x, cy = (tileY - radius - ground.area.minY) * PER_TILE + y;
      if (cx >= 0 && cy >= 0 && cx < ground.width && cy < ground.height) found.push(cy * ground.width + cx);
    }
  }
  return found;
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
  exits: readonly ExitTile[], area: TileArea = openArea(map),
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
  const doors = exitCells(before, exits);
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

export interface GateObstacles {
  readonly id: bigint;
  readonly closed: readonly CollisionObstacle[];
  readonly open: readonly CollisionObstacle[];
}

function gateBorderCells(
  base: Ground,
  closed: Ground,
  gate: GateObstacles,
  otherGates: readonly GateObstacles[],
): number[] {
  if (gate.closed.length === 0) return [];
  const x0 = base.area.minX * TILE_SIZE_FIXED, y0 = base.area.minY * TILE_SIZE_FIXED;
  let xFrom = base.width, xTo = -1, yFrom = base.height, yTo = -1;
  for (const obstacle of gate.closed) {
    xFrom = Math.min(xFrom, Math.max(0, Math.ceil((obstacle.left - body.right - x0) / GRID)));
    xTo = Math.max(xTo, Math.min(base.width - 1, Math.floor((obstacle.right - body.left - x0) / GRID)));
    yFrom = Math.min(yFrom, Math.max(0, Math.ceil((obstacle.top - body.bottom - y0) / GRID)));
    yTo = Math.max(yTo, Math.min(base.height - 1, Math.floor((obstacle.bottom - body.top - y0) / GRID)));
  }
  if (xFrom > xTo || yFrom > yTo) return [];
  const boxWidth = xTo - xFrom + 1, boxHeight = yTo - yFrom + 1;
  const openSub = new Uint8Array(boxWidth * boxHeight);
  for (let gy = yFrom; gy <= yTo; gy += 1) {
    openSub.set(base.shut.subarray(gy * base.width + xFrom, gy * base.width + xTo + 1), (gy - yFrom) * boxWidth);
  }
  const subX0 = x0 + xFrom * GRID, subY0 = y0 + yFrom * GRID;
  for (const obstacle of gate.open) shutBox(openSub, boxWidth, boxHeight, subX0, subY0, obstacle);
  for (const other of otherGates) {
    if (other.id === gate.id) continue;
    for (const obstacle of other.closed) shutBox(openSub, boxWidth, boxHeight, subX0, subY0, obstacle);
  }
  const border = new Set<number>();
  for (let gy = yFrom; gy <= yTo; gy += 1) {
    for (let gx = xFrom; gx <= xTo; gx += 1) {
      const fullAt = gy * closed.width + gx;
      const subAt = (gy - yFrom) * boxWidth + (gx - xFrom);
      if (closed.shut[fullAt] !== 1 || openSub[subAt] !== 0) continue;
      if (gx > 0 && closed.shut[fullAt - 1] === 0) border.add(fullAt - 1);
      if (gx + 1 < closed.width && closed.shut[fullAt + 1] === 0) border.add(fullAt + 1);
      if (gy > 0 && closed.shut[fullAt - closed.width] === 0) border.add(fullAt - closed.width);
      if (gy + 1 < closed.height && closed.shut[fullAt + closed.width] === 0) border.add(fullAt + closed.width);
    }
  }
  return [...border];
}

/**
 * Whether a visitor without a farm role stands on the inside of a player-built gate,
 * or beside a gate in a wall that closes nothing in (where both sides count as inside).
 *
 * `baseMap` carries every obstacle except the gates in `gates` (walls still keep their
 * gate joins). Evaluates all gates as shut so opening a gate never makes the outside
 * look like the inside, and handles nested or multi-gate rings via shortest gate-hop
 * depth from `exits`.
 */
export function visitorInsideGate(
  baseMap: CollisionMap,
  gates: readonly GateObstacles[],
  targetId: bigint,
  visitor: Vec2Fixed,
  exits: readonly ExitTile[],
  area: TileArea = openArea(baseMap),
): boolean {
  const target = gates.find((gate) => gate.id === targetId);
  if (target === undefined || target.closed.length === 0 || exits.length === 0) return false;
  const tile = (value: number) => Math.floor(value / TILE_SIZE_FIXED);
  // Cheap local check: if both sides of the gate already meet right around it, it closes nothing in.
  const localArea: TileArea = {
    minX: Math.max(area.minX, tile(Math.min(...target.closed.map((o) => o.left))) - 2),
    minY: Math.max(area.minY, tile(Math.min(...target.closed.map((o) => o.top))) - 2),
    maxX: Math.min(area.maxX, tile(Math.max(...target.closed.map((o) => o.right))) + 2),
    maxY: Math.min(area.maxY, tile(Math.max(...target.closed.map((o) => o.bottom))) + 2),
  };
  if (localArea.minX <= localArea.maxX && localArea.minY <= localArea.maxY) {
    const localBase = groundOf(baseMap, localArea);
    const localClosed = withObstacles(localBase, gates.flatMap((gate) => gate.closed));
    const localBorder = gateBorderCells(localBase, localClosed, target, gates);
    if (localBorder.length === 0) return false;
    const localSeen = new Int32Array(localClosed.shut.length);
    flood(localClosed, localSeen, 1, [localBorder[0]!]);
    if (localBorder.every((at) => localSeen[at] === 1)) return true;
  }

  const baseGround = groundOf(baseMap, area);
  const closedGround = withObstacles(baseGround, gates.flatMap((gate) => gate.closed));
  const targetBorder = gateBorderCells(baseGround, closedGround, target, gates);
  if (targetBorder.length === 0) return false;

  const seen = new Int32Array(closedGround.shut.length);
  flood(closedGround, seen, 1, exitCells(closedGround, exits));
  // Every side of the gate reaches an exit directly: the wall closes nothing in.
  if (targetBorder.every((at) => seen[at] === 1)) return true;

  const column = (visitor.x - area.minX * TILE_SIZE_FIXED) / GRID;
  const row = (visitor.y - area.minY * TILE_SIZE_FIXED) / GRID;
  const visitorCells: number[] = [];
  for (const cx of new Set([Math.floor(column), Math.ceil(column)])) {
    for (const cy of new Set([Math.floor(row), Math.ceil(row)])) {
      if (cx < 0 || cy < 0 || cx >= closedGround.width || cy >= closedGround.height) continue;
      const at = cy * closedGround.width + cx;
      if (closedGround.shut[at] === 0) visitorCells.push(at);
    }
  }
  if (visitorCells.length === 0) return false;
  // Visitor reaches an exit directly while the gate has an enclosed side: outside.
  if (visitorCells.some((at) => seen[at] === 1)) return false;

  // Visitor is behind at least one closed gate. Label touched regions and compute shortest
  // gate-hop depth from region 1 (exits) so nested rings and sibling rings resolve accurately.
  const borders = gates.map((gate) => (gate.id === targetId ? targetBorder : gateBorderCells(baseGround, closedGround, gate, gates)));
  let nextMark = 2;
  const label = (cells: readonly number[]) => {
    for (const at of cells) {
      if (closedGround.shut[at] === 0 && seen[at] === 0) {
        flood(closedGround, seen, nextMark++, [at]);
      }
    }
  };
  label(visitorCells);
  for (const border of borders) label(border);

  const adj = new Map<number, Set<number>>();
  const link = (a: number, b: number) => {
    let set = adj.get(a);
    if (set === undefined) adj.set(a, set = new Set());
    set.add(b);
  };
  for (const border of borders) {
    const regions = [...new Set(border.map((at) => seen[at]!).filter((id) => id > 0))];
    for (let i = 0; i < regions.length; i += 1) {
      for (let j = i + 1; j < regions.length; j += 1) {
        link(regions[i]!, regions[j]!);
        link(regions[j]!, regions[i]!);
      }
    }
  }

  const depth = new Map<number, number>([[1, 0]]);
  const queue = [1];
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]!;
    const nextDepth = depth.get(current)! + 1;
    for (const neighbor of adj.get(current) ?? []) {
      if (depth.has(neighbor)) continue;
      depth.set(neighbor, nextDepth);
      queue.push(neighbor);
    }
  }

  const targetRegions = new Set(targetBorder.map((at) => seen[at]!).filter((id) => id > 0));
  if (targetRegions.size <= 1) return true;
  const targetDepths = [...targetRegions].map((region) => depth.get(region) ?? Infinity);
  if (targetDepths.every((d) => d === 0)) return true;
  const minSideDepth = Math.min(...targetDepths);
  const visitorDepth = Math.min(...visitorCells.map((at) => depth.get(seen[at]!) ?? Infinity));
  return visitorDepth > minSideDepth;
}

/** Reach from the edge of a bounded patch of island, on the same two-pixel grid as
 * the farm exit check. A strip just outside the patch is included in the collision test. */
export function islandExitReach(map: CollisionMap, area: TileArea, added: readonly CollisionObstacle[]) {
  const before = groundOf(map, area), after = withObstacles(before, added);
  const { width, height } = before;
  const rim: number[] = [];
  for (let x = 0; x < width; x++) rim.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) rim.push(y * width, y * width + width - 1);
  const reached = (ground: Ground) => {
    const seen = new Int32Array(ground.shut.length);
    flood(ground, seen, 1, rim);
    return seen;
  };
  const open = reached(after);
  // An empty pocket matters too. A visitor could already be in it on reconnect.
  const trapped = reached(before).some((was, i) =>
    was === 1 && after.shut[i] === 0 && open[i] === 0);
  return { trapped, canLeave({ x, y }: Vec2Fixed) {
    const column = Math.round((x - area.minX * TILE_SIZE_FIXED) / GRID);
    const row = Math.round((y - area.minY * TILE_SIZE_FIXED) / GRID);
    return column >= 0 && column < width && row >= 0 && row < height && open[row * width + column] === 1;
  } };
}
