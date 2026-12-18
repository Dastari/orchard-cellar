import ship from '../../assets/props/vehicle_orchard_sloop.ship.json' with { type: 'json' };
import { collisionTileIsBlocked, positionCollides } from './movement.js';
import {
  FIXED_UNITS_PER_PIXEL,
  TILE_SIZE_FIXED,
  type CollisionMap,
  type Direction,
  type Vec2Fixed,
} from './state.js';

export const BOAT_MAX_HEALTH = 3;
export const BOAT_FIRST_NPC_ID = 100n;
export const BOAT_LAST_NPC_ID = 9_999n;

export type BoatFacing = Direction;

/** Boats preserve the rider's eight-way travel direction. Rendering and hull
 * bounds deliberately reserve vertical models for exact north/south. */
export function boatFacingForDirection(direction: Direction): BoatFacing {
  return direction;
}

/** Arrows may cross ordinary land and calm water, while terrain that blocks
 * both media (cliffs, borders, and solid projections) remains authoritative. */
export function projectileTraversalCollision(ground: CollisionMap, water: CollisionMap): CollisionMap {
  if (ground.width !== water.width || ground.height !== water.height) throw new Error('collision_map_size_mismatch');
  return {
    ...ground,
    blocked: ground.blocked.map((blocked, index) => blocked !== 0 && (water.blocked[index] ?? 1) !== 0 ? 1 : 0),
  };
}

export function boatProjectileBounds(boat: { readonly x: number; readonly y: number; readonly facing: string; readonly kind?: string }) {
  if (boat.kind === 'orchard_sloop') {
    const points = ship.headings[sloopHeading[boat.facing as Direction] ?? 'e'].footprint;
    const xs = points.map(p => Math.round(p[0]! * FIXED_UNITS_PER_PIXEL));
    const ys = points.map(p => Math.round(p[1]! * FIXED_UNITS_PER_PIXEL));
    return { left: boat.x + Math.min(...xs), right: boat.x + Math.max(...xs), top: boat.y + Math.min(...ys), bottom: boat.y + Math.max(...ys) };
  }
  const vertical = boat.facing === 'up' || boat.facing === 'down';
  const halfWidth = (vertical ? 9 : 21) * FIXED_UNITS_PER_PIXEL;
  const halfHeight = (vertical ? 21 : 9) * FIXED_UNITS_PER_PIXEL;
  return {
    left: boat.x - halfWidth,
    right: boat.x + halfWidth,
    top: boat.y - halfHeight,
    bottom: boat.y + halfHeight,
  };
}

/** Finds a dry, collision-free shore position, preferring the side the boat
 * faces and then expanding around it. */
export function findBoatDismountPosition(
  boat: Vec2Fixed & { readonly kind?: string },
  facing: BoatFacing,
  ground: CollisionMap,
): Vec2Fixed | null {
  if (boat.kind === 'orchard_sloop') {
    // Search tile centres within boarding range, including a pier approached
    // obliquely. A three-tile diagonal jump would strand the returning pilot.
    const size = TILE_SIZE_FIXED;
    const [bx, by] = ship.headings[sloopHeading[facing]].berth.port;
    let landing: Vec2Fixed | null = null;
    let best = Infinity;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const x = (Math.floor(boat.x / size) + dx + 0.5) * size;
        const y = (Math.floor(boat.y / size) + dy + 0.5) * size;
        const distance = Math.hypot(x - boat.x, y - boat.y);
        if (distance > 3 * size || distance < turnRadius) continue;
        const score = distance - Math.abs(dx * bx! + dy * by!);
        if (score >= best || positionCollides({ x, y }, ground)) continue;
        landing = { x, y };
        best = score;
      }
    }
    return landing;
  }
  const vectors: Record<BoatFacing, Vec2Fixed> = {
    up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
    upLeft: { x: -1, y: -1 }, upRight: { x: 1, y: -1 },
    downLeft: { x: -1, y: 1 }, downRight: { x: 1, y: 1 },
  };
  const preferred = vectors[facing];
  const offsets = [
    preferred,
    { x: -preferred.y, y: preferred.x },
    { x: preferred.y, y: -preferred.x },
    { x: -preferred.x, y: -preferred.y },
  ];
  for (let radius = 1; radius <= 3; radius += 1) {
    for (const offset of offsets) {
      const candidate = {
        x: boat.x + offset.x * radius * TILE_SIZE_FIXED,
        y: boat.y + offset.y * radius * TILE_SIZE_FIXED,
      };
      if (!positionCollides(candidate, ground)) return candidate;
    }
  }
  return null;
}

export const sloopHeading = {
  up: 'n', upRight: 'ne', right: 'e', downRight: 'se',
  down: 's', downLeft: 'sw', left: 'w', upLeft: 'nw',
} as const;

export const sloopArt = ship;

// Reserve the swept circle so turning in place (including aiming) never
// rotates the bow through a pier or leaves the player wedged broadside.
const turnRadius = Math.ceil(FIXED_UNITS_PER_PIXEL * Math.max(
  ...Object.values(ship.headings).flatMap(h => h.footprint.map(([x, y]) => Math.hypot(x!, y!))),
));

export function sloopClear(position: Vec2Fixed, water: CollisionMap): boolean {
  const { x, y } = position;
  const touches = (left: number, top: number, right: number, bottom: number) => {
    const dx = Math.max(0, left - x, x - right);
    const dy = Math.max(0, top - y, y - bottom);
    return dx * dx + dy * dy < turnRadius * turnRadius;
  };
  const size = TILE_SIZE_FIXED;
  for (let row = Math.floor((y - turnRadius) / size); row <= Math.floor((y + turnRadius) / size); row++) {
    for (let col = Math.floor((x - turnRadius) / size); col <= Math.floor((x + turnRadius) / size); col++) {
      if (collisionTileIsBlocked(water, col, row)
        && touches(col * size, row * size, (col + 1) * size, (row + 1) * size)) return false;
    }
  }
  return !water.obstacles?.some(o => touches(o.left, o.top, o.right, o.bottom));
}

export function boatPlacementClear(position: Vec2Fixed, water: CollisionMap, kind: string): boolean {
  return !positionCollides(position, water) && (kind !== 'orchard_sloop' || sloopClear(position, water));
}

export function vesselCollision(map: CollisionMap, kind: string | undefined): CollisionMap {
  return kind === 'orchard_sloop' ? { ...map, clearance: p => sloopClear(p, map) } : map;
}

export function mountedSpeed(kind: string | undefined): number {
  return kind === 'orchard_sloop' ? 3 : 2;
}
