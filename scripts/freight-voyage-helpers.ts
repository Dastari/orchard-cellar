import assert from 'node:assert/strict';
import {
  boatPlacementClear,
  movePlayerAtSpeed,
  mountedSpeed,
  TILE_SIZE_FIXED,
  vesselCollision,
  type CollisionMap,
  type Direction,
  type PlayerState,
  type Vec2Fixed,
} from '@orchard/sim';
import { vesselAtPort, type PortBerth } from '@orchard/sim/living/freight';

export interface TileCoord {
  readonly tileX: number;
  readonly tileY: number;
}

export interface ShipmentNoticeLike {
  readonly lotId: string;
  readonly status: string;
  readonly itemKind: string;
  readonly quantity: number;
  readonly destination: string;
  readonly atQuay: boolean;
}

export interface ShipHoldCellLike {
  readonly index: number;
  readonly itemKind: string;
  readonly quantity: number;
}

export interface ShipHoldLike {
  readonly id: bigint;
  readonly boatId: bigint;
  readonly capacity: number;
  readonly cells: readonly ShipHoldCellLike[];
}

export function tileCenterFixed(tileX: number, tileY: number): Vec2Fixed {
  return {
    x: (tileX + 0.5) * TILE_SIZE_FIXED,
    y: (tileY + 0.5) * TILE_SIZE_FIXED,
  };
}

export function tileOfFixed(position: Vec2Fixed): TileCoord {
  return {
    tileX: Math.floor(position.x / TILE_SIZE_FIXED),
    tileY: Math.floor(position.y / TILE_SIZE_FIXED),
  };
}

/** Pick an 8-way game steering direction from `current` toward `target`.
 * Returns `null` once within `arrivalToleranceFixed` on both axes. */
export function steeringDirectionToward(
  current: Vec2Fixed,
  target: Vec2Fixed,
  arrivalToleranceFixed = Math.floor(TILE_SIZE_FIXED * 0.4),
  axisDeadbandFixed = Math.floor(TILE_SIZE_FIXED * 0.25),
): Direction | null {
  const dx = target.x - current.x;
  const dy = target.y - current.y;
  if (Math.hypot(dx, dy) <= arrivalToleranceFixed) return null;

  const moveX = Math.abs(dx) > axisDeadbandFixed ? Math.sign(dx) : 0;
  const moveY = Math.abs(dy) > axisDeadbandFixed ? Math.sign(dy) : 0;
  const sx = moveX === 0 && moveY === 0 ? Math.sign(dx) : moveX;
  const sy = moveX === 0 && moveY === 0 ? Math.sign(dy) : moveY;

  if (sx > 0 && sy < 0) return 'upRight';
  if (sx < 0 && sy < 0) return 'upLeft';
  if (sx > 0 && sy > 0) return 'downRight';
  if (sx < 0 && sy > 0) return 'downLeft';
  if (sx > 0) return 'right';
  if (sx < 0) return 'left';
  if (sy < 0) return 'up';
  if (sy > 0) return 'down';
  return null;
}

/** Verify whether the real 8-way sloop movement solver (`movePlayerAtSpeed`)
 * reaches `target` from `start` without colliding or stalling. */
export function canSailStraightTo(
  start: Vec2Fixed,
  target: Vec2Fixed,
  sloopWater: CollisionMap,
  arrivalToleranceFixed = Math.floor(TILE_SIZE_FIXED * 0.6),
): boolean {
  const speed = mountedSpeed('orchard_sloop');
  const distanceTiles = Math.hypot(target.x - start.x, target.y - start.y) / TILE_SIZE_FIXED;
  const maxSteps = Math.max(24, Math.ceil(distanceTiles * 12) + 24);
  let state: PlayerState = {
    position: { ...start },
    facing: 'right',
    moving: false,
    location: 'estate',
  };
  let bestDist = Math.hypot(target.x - start.x, target.y - start.y);
  let stagnantSteps = 0;

  for (let step = 0; step < maxSteps; step += 1) {
    const dir = steeringDirectionToward(state.position, target, arrivalToleranceFixed);
    if (dir === null) return true;
    const next = movePlayerAtSpeed(state, dir, sloopWater, speed);
    if (next.position.x === state.position.x && next.position.y === state.position.y) {
      return false;
    }
    state = next;
    const dist = Math.hypot(target.x - state.position.x, target.y - state.position.y);
    if (dist <= arrivalToleranceFixed) return true;
    if (dist + 8 < bestDist) {
      bestDist = dist;
      stagnantSteps = 0;
    } else {
      stagnantSteps += 1;
      if (stagnantSteps > 12) return false;
    }
  }
  return false;
}

function buildSloopTileChecker(water: CollisionMap): (tileX: number, tileY: number) => boolean {
  const { width, height } = water;
  const bucketSize = 16;
  const bw = Math.ceil(width / bucketSize);
  const buckets = new Map<number, NonNullable<CollisionMap['obstacles']>[number][]>();
  for (const obstacle of water.obstacles ?? []) {
    const x0 = Math.max(0, Math.floor(obstacle.left / (TILE_SIZE_FIXED * bucketSize)) - 1);
    const x1 = Math.min(bw - 1, Math.floor(obstacle.right / (TILE_SIZE_FIXED * bucketSize)) + 1);
    const y0 = Math.max(0, Math.floor(obstacle.top / (TILE_SIZE_FIXED * bucketSize)) - 1);
    const y1 = Math.min(Math.ceil(height / bucketSize) - 1, Math.floor(obstacle.bottom / (TILE_SIZE_FIXED * bucketSize)) + 1);
    for (let by = y0; by <= y1; by += 1) {
      for (let bx = x0; bx <= x1; bx += 1) {
        const key = by * bw + bx;
        let list = buckets.get(key);
        if (!list) {
          list = [];
          buckets.set(key, list);
        }
        list.push(obstacle);
      }
    }
  }
  const cache = new Int8Array(width * height);
  return (tileX: number, tileY: number): boolean => {
    if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) return false;
    const index = tileY * width + tileX;
    const cached = cache[index]!;
    if (cached !== 0) return cached === 1;
    const bx = Math.floor(tileX / bucketSize);
    const by = Math.floor(tileY / bucketSize);
    const localWater: CollisionMap = { ...water, obstacles: buckets.get(by * bw + bx) ?? [] };
    const clear = boatPlacementClear(tileCenterFixed(tileX, tileY), localWater, 'orchard_sloop');
    cache[index] = clear ? 1 : -1;
    return clear;
  };
}

/** Plan a navigable `orchard_sloop` open-water tile route via 8-way A* from
 * `start` to any `sloopClear` berth tile satisfying `goalTest`. */
export function planSloopTilePath(
  water: CollisionMap,
  start: TileCoord,
  heuristicTarget: TileCoord,
  goalTest: (tileX: number, tileY: number) => boolean,
): TileCoord[] | null {
  const { width, height } = water;
  const isClear = buildSloopTileChecker(water);
  if (!isClear(start.tileX, start.tileY)) return null;

  const total = width * height;
  const gScore = new Float64Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const heapF: number[] = [];
  const heapI: number[] = [];

  const push = (f: number, idx: number) => {
    let i = heapF.length;
    heapF.push(f);
    heapI.push(idx);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heapF[parent]! <= f) break;
      heapF[i] = heapF[parent]!;
      heapI[i] = heapI[parent]!;
      i = parent;
    }
    heapF[i] = f;
    heapI[i] = idx;
  };

  const pop = (): number => {
    const root = heapI[0]!;
    const lastF = heapF.pop()!;
    const lastI = heapI.pop()!;
    if (heapF.length > 0) {
      let i = 0;
      const n = heapF.length;
      for (;;) {
        let smallest = i;
        const left = 2 * i + 1;
        const right = left + 1;
        if (left < n && heapF[left]! < lastF) smallest = left;
        if (right < n && heapF[right]! < (smallest === i ? lastF : heapF[smallest]!)) smallest = right;
        if (smallest === i) break;
        heapF[i] = heapF[smallest]!;
        heapI[i] = heapI[smallest]!;
        i = smallest;
      }
      heapF[i] = lastF;
      heapI[i] = lastI;
    }
    return root;
  };

  const startIdx = start.tileY * width + start.tileX;
  gScore[startIdx] = 0;
  push(Math.hypot(heuristicTarget.tileX - start.tileX, heuristicTarget.tileY - start.tileY), startIdx);

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ] as const;

  while (heapF.length > 0) {
    const cur = pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % width;
    const cy = (cur - cx) / width;
    if (goalTest(cx, cy)) {
      const path: TileCoord[] = [];
      let k = cur;
      while (k !== -1) {
        const tx = k % width;
        const ty = (k - tx) / width;
        path.push({ tileX: tx, tileY: ty });
        k = cameFrom[k]!;
      }
      path.reverse();
      return path;
    }
    for (const [dx, dy, stepCost] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!isClear(nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!isClear(nx, cy) || !isClear(cx, ny))) continue;
      const nIdx = ny * width + nx;
      if (closed[nIdx]) continue;
      const ng = gScore[cur]! + stepCost;
      if (ng < gScore[nIdx]!) {
        gScore[nIdx] = ng;
        cameFrom[nIdx] = cur;
        push(ng + Math.hypot(heuristicTarget.tileX - nx, heuristicTarget.tileY - ny), nIdx);
      }
    }
  }
  return null;
}

/** Plan a sloop open-water route to any `sloopClear` berth tile inside `port`. */
export function planSloopRouteToPort(
  water: CollisionMap,
  start: TileCoord,
  port: PortBerth,
): TileCoord[] | null {
  return planSloopTilePath(
    water,
    start,
    { tileX: port.tileX, tileY: port.tileY },
    (tileX, tileY) =>
      vesselAtPort({ spaceId: port.spaceId, ...tileCenterFixed(tileX, tileY) }, port),
  );
}

/** Simplify a dense tile path into steering-verified waypoints where each
 * leg is proven navigable by the real 8-way sloop movement solver. */
export function simplifySloopWaypoints(
  water: CollisionMap,
  tilePath: readonly TileCoord[],
  maxLookahead = 48,
): Vec2Fixed[] {
  if (tilePath.length === 0) return [];
  const sloopWater = vesselCollision(water, 'orchard_sloop');
  const points = tilePath.map((t) => tileCenterFixed(t.tileX, t.tileY));
  if (points.length <= 2) return points;

  const result: Vec2Fixed[] = [points[0]!];
  let anchorIdx = 0;
  while (anchorIdx < points.length - 1) {
    const limit = Math.min(points.length - 1, anchorIdx + maxLookahead);
    let chosen = anchorIdx + 1;
    // Binary/descending scan from furthest lookahead for smooth open-water legs.
    for (let candidate = limit; candidate > anchorIdx + 1; candidate -= 1) {
      if (canSailStraightTo(points[anchorIdx]!, points[candidate]!, sloopWater)) {
        chosen = candidate;
        break;
      }
    }
    result.push(points[chosen]!);
    anchorIdx = chosen;
  }
  return result;
}

/** Assert owner-only visibility for both `own_shipment` and `own_ship_holds`. */
export function assertOwnerPrivacyAndShipment(
  ownerShipments: readonly ShipmentNoticeLike[],
  bystanderShipments: readonly ShipmentNoticeLike[],
  bystanderHolds: readonly ShipHoldLike[],
  expected: Partial<ShipmentNoticeLike>,
): ShipmentNoticeLike {
  assert.deepEqual(
    bystanderShipments,
    [],
    'own_shipment must stay empty for connected non-owner client',
  );
  assert.deepEqual(
    bystanderHolds,
    [],
    'own_ship_holds must stay empty for connected non-owner client',
  );
  assert.equal(
    ownerShipments.length,
    1,
    `Expected exactly 1 owner shipment row, got ${ownerShipments.length}`,
  );
  const row = ownerShipments[0]!;
  for (const [field, value] of Object.entries(expected)) {
    assert.equal(
      row[field as keyof ShipmentNoticeLike],
      value,
      `Unexpected shipment.${field}: expected ${String(value)}, got ${String(row[field as keyof ShipmentNoticeLike])}`,
    );
  }
  return row;
}

/** Count total quantity of `itemKind` across a ship hold's sparse cells. */
export function holdItemCount(hold: ShipHoldLike | undefined, itemKind: string): number {
  if (!hold) return 0;
  let total = 0;
  for (const cell of hold.cells) {
    if (cell.itemKind === itemKind) total += cell.quantity;
  }
  return total;
}

/** Assert exact cargo quantities in a ship hold (no silent loss or duplication). */
export function assertExactHoldCargo(
  hold: ShipHoldLike | undefined,
  expectedQuantities: Readonly<Record<string, number>>,
): void {
  assert(hold, 'Expected owner ship hold row to exist');
  for (const [itemKind, expectedQty] of Object.entries(expectedQuantities)) {
    const actual = holdItemCount(hold, itemKind);
    assert.equal(
      actual,
      expectedQty,
      `Hold cargo mismatch for ${itemKind}: expected ${expectedQty}, got ${actual}`,
    );
  }
}
