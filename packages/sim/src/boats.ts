import { collisionTileIsBlocked, positionCollides } from './movement.js';
import { facingHeading, hullBounds, sailingShip } from './sailing.js';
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
  const ship = boat.kind === undefined ? null : sailingShip(boat.kind);
  if (ship !== null) {
    const { x, y } = hullBounds(ship, facingHeading(boat.facing as Direction));
    return { left: boat.x - x, right: boat.x + x, top: boat.y - y, bottom: boat.y + y };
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
    // obliquely. A longer diagonal jump would strand the returning pilot.
    const size = TILE_SIZE_FIXED;
    const [bx, by] = SLOOP_PORT[facing];
    let landing: Vec2Fixed | null = null;
    let best = Infinity;
    for (let dy = -SLOOP_BOARDING_TILES; dy <= SLOOP_BOARDING_TILES; dy++) {
      for (let dx = -SLOOP_BOARDING_TILES; dx <= SLOOP_BOARDING_TILES; dx++) {
        const x = (Math.floor(boat.x / size) + dx + 0.5) * size;
        const y = (Math.floor(boat.y / size) + dy + 0.5) * size;
        const distance = Math.hypot(x - boat.x, y - boat.y);
        if (distance > SLOOP_BOARDING_TILES * size || distance < sloopReach()) continue;
        const score = distance - Math.abs(dx * bx + dy * by);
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

/** From the sloop's own reach in its content, so that whoever steps off can board again. */
export const SLOOP_BOARDING_TILES = 4;
/** Where the port side lies from the middle, in pixels. */
const SLOOP_PORT: Readonly<Record<BoatFacing, readonly [number, number]>> = {
  up: [-22, 0], upRight: [-16, -16], right: [0, -22], downRight: [16, -16], down: [22, 0], downLeft: [16, 16], left: [0, 22], upLeft: [-16, 16],
};

// Reserve the swept circle so turning in place (including aiming) never
// rotates the bow through a pier or leaves the player wedged broadside.
// Asked for when needed: sailing.ts reads this file too.
const sloopReach = (): number => sailingShip('orchard_sloop')!.length * FIXED_UNITS_PER_PIXEL / 2;

/** How far the nearest solid thing is from the middle of the sloop, squared, and never more than its reach, squared. */
function sloopRoom({ x, y }: Vec2Fixed, water: CollisionMap): number {
  const reach = sloopReach(), size = TILE_SIZE_FIXED;
  let room = reach * reach;
  const see = (left: number, top: number, right: number, bottom: number) => {
    const dx = Math.max(0, left - x, x - right);
    const dy = Math.max(0, top - y, y - bottom);
    room = Math.min(room, dx * dx + dy * dy);
  };
  for (let row = Math.floor((y - reach) / size); row <= Math.floor((y + reach) / size); row++) {
    for (let col = Math.floor((x - reach) / size); col <= Math.floor((x + reach) / size); col++) {
      if (collisionTileIsBlocked(water, col, row)) see(col * size, row * size, (col + 1) * size, (row + 1) * size);
    }
  }
  for (const { left, top, right, bottom } of water.obstacles ?? []) see(left, top, right, bottom);
  return room;
}

export const sloopClear = (position: Vec2Fixed, water: CollisionMap): boolean => sloopRoom(position, water) === sloopReach() ** 2;

/** A sloop may take a step into clear water. One that a longer hull or a new map has caught may also take a step that
 * brings it no nearer to anything than it lies already, so it always gets away and never through (BUG-196). */
function sloopStep(to: Vec2Fixed, from: Vec2Fixed | undefined, water: CollisionMap): boolean {
  const room = sloopRoom(to, water);
  return room === sloopReach() ** 2 || from !== undefined && room > 0 && room >= sloopRoom(from, water);
}

export function boatPlacementClear(position: Vec2Fixed, water: CollisionMap, kind: string): boolean {
  return !positionCollides(position, water) && (kind !== 'orchard_sloop' || sloopClear(position, water));
}

export function vesselCollision(map: CollisionMap, kind: string | undefined): CollisionMap {
  return kind === 'orchard_sloop' ? { ...map, clearance: (to, from) => sloopStep(to, from, map) } : map;
}

export function mountedSpeed(kind: string | undefined): number {
  if (kind === 'orchard_sloop') return 3;
  if (kind === 'boat') return 1.4;
  return 2;
}
