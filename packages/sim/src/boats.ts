import { collisionCellIndex, collisionTileIsBlocked, positionCollides } from './movement.js';
import { belowDecks, standsUp, type DeckLayer } from './deck.js';
import { deckTiles } from './map-decks.js';
import { facingHeading, hullBounds, sailingShip, type Ship } from './sailing.js';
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
    ...(ground.decks === undefined ? {} : { footing: ground.footing ?? ground.blocked }),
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
  const ship = sailingShip(boat.kind ?? '');
  if (ship !== null) {
    // Search tile centres within boarding range, including a pier approached
    // obliquely. A longer diagonal jump would strand the returning pilot.
    const size = TILE_SIZE_FIXED;
    const [bx, by] = SHIP_PORT[facing], tiles = boardingTiles(ship), reach = shipReach(ship);
    let landing: Vec2Fixed | null = null;
    let best = Infinity;
    for (let dy = -tiles; dy <= tiles; dy++) {
      for (let dx = -tiles; dx <= tiles; dx++) {
        const x = (Math.floor(boat.x / size) + dx + 0.5) * size;
        const y = (Math.floor(boat.y / size) + dy + 0.5) * size;
        const distance = Math.hypot(x - boat.x, y - boat.y);
        if (distance > tiles * size || distance < reach) continue;
        const score = distance - Math.abs(dx * bx + dy * by);
        // Nobody steps from a boat onto a deck: it has its ends.
        if (score >= best || standsUp({ x, y }, undefined, ground) || positionCollides({ x, y }, ground)) continue;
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
      if (!standsUp(candidate, undefined, ground) && !positionCollides(candidate, ground)) return candidate;
    }
  }
  return null;
}

/** How far one steps from a ship to the quay, in tiles: its own half and a step more. The ship's row in the content has the same reach, so that whoever
 * steps off can board again. */
export const boardingTiles = ({ length }: Pick<Ship, 'length'>): number => Math.max(4, Math.ceil(length * FIXED_UNITS_PER_PIXEL / 2 / TILE_SIZE_FIXED) + 1);
/** Where the port side lies from the middle, in pixels. */
const SHIP_PORT: Readonly<Record<BoatFacing, readonly [number, number]>> = {
  up: [-22, 0], upRight: [-16, -16], right: [0, -22], downRight: [16, -16], down: [22, 0], downLeft: [16, 16], left: [0, 22], upLeft: [-16, 16],
};

// Reserve the swept circle so turning in place (including aiming) never
// rotates the bow through a pier or leaves the player wedged broadside.
const shipReach = ({ length }: Pick<Ship, 'length'>): number => length * FIXED_UNITS_PER_PIXEL / 2;

const masted = new WeakMap<Uint8Array, { readonly decks: DeckLayer; readonly blocked: Uint8Array }>();
/** The water for a ship with a mast, which passes below no deck. The very same map where there is none. */
export function waterForMasts(water: CollisionMap): CollisionMap {
  const decks = water.overhead;
  if (decks === undefined) return water;
  let known = masted.get(water.blocked);
  if (known?.decks !== decks) {
    const blocked = water.blocked.slice();
    for (const deck of decks.decks) for (const { tileX, tileY } of deckTiles(deck)) { const index = collisionCellIndex(water, tileX, tileY); if (index >= 0) blocked[index] = 1; }
    masted.set(water.blocked, known = { decks, blocked });
  }
  return belowDecks({ ...water, blocked: known.blocked });
}

/** How far the nearest solid thing is from the middle of the ship, squared, and never more than its reach, squared. */
function shipRoom({ x, y }: Vec2Fixed, reach: number, water: CollisionMap): number {
  const size = TILE_SIZE_FIXED;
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

/** Whether a ship of this kind, steered the old way, can lie and turn here. */
export function shipClearOf(kind: string, position: Vec2Fixed, water: CollisionMap): boolean {
  const ship = sailingShip(kind);
  return ship === null || shipRoom(position, shipReach(ship), waterForMasts(water)) === shipReach(ship) ** 2;
}

/** A ship may take a step into clear water. One that a longer hull or a new map has caught may also take a step that
 * brings it no nearer to anything than it lies already, so it always gets away and never through (BUG-196). */
function shipStep(reach: number, to: Vec2Fixed, from: Vec2Fixed | undefined, water: CollisionMap): boolean {
  const room = shipRoom(to, reach, water);
  return room === reach ** 2 || from !== undefined && room > 0 && room >= shipRoom(from, reach, water);
}

export function boatPlacementClear(position: Vec2Fixed, water: CollisionMap, kind: string): boolean {
  return !positionCollides(position, water) && shipClearOf(kind, position, water);
}

export function vesselCollision(ground: CollisionMap, kind: string | undefined): CollisionMap {
  const ship = sailingShip(kind ?? '');
  if (ship === null && kind !== 'boat') return kind === undefined || ground.decks === undefined ? ground : { ...ground, weight: 'horse' };
  // Whoever rows or sails is always below.
  if (ship === null) return belowDecks(ground);
  const map = belowDecks(waterForMasts(ground.overhead === undefined && ground.decks !== undefined ? { ...ground, overhead: ground.decks } : ground));
  return { ...map, clearance: (to, from) => shipStep(shipReach(ship), to, from, map) };
}

/**
 * Where a boat comes to lie when somebody at `person` puts it in the water at `tile`. A rowing boat lies right there. A ship needs room to turn, more than an arm reaches from a quay, so
 * it goes to the nearest tile where it can lie: over open water from the tile that was pointed at, free of other boats, and near enough to step aboard. Null when there is none.
 */
export function launchBerth(person: Vec2Fixed, tile: { readonly tileX: number; readonly tileY: number }, water: CollisionMap, kind: string, taken: (tileX: number, tileY: number) => boolean = () => false): Vec2Fixed | null {
  const centre = (tileX: number, tileY: number): Vec2Fixed => ({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED }), from = centre(tile.tileX, tile.tileY), ship = sailingShip(kind);
  if (positionCollides(from, water)) return null;
  if (ship === null) return taken(tile.tileX, tile.tileY) ? null : from;
  const far = boardingTiles(ship), near: { readonly at: Vec2Fixed; readonly way: number }[] = [];
  for (let dy = -far; dy <= far; dy += 1) for (let dx = -far; dx <= far; dx += 1) {
    const at = centre(tile.tileX + dx, tile.tileY + dy);
    if (Math.hypot(at.x - person.x, at.y - person.y) <= far * TILE_SIZE_FIXED) near.push({ at, way: Math.hypot(dx, dy) });
  }
  near.sort((one, two) => one.way - two.way);
  return near.find(({ at, way }) => !taken(Math.floor(at.x / TILE_SIZE_FIXED), Math.floor(at.y / TILE_SIZE_FIXED)) && boatPlacementClear(at, water, kind)
    && Array.from({ length: Math.ceil(way * 2) }, (_, step) => step / Math.ceil(way * 2)).every(part => !positionCollides({ x: Math.round(from.x + (at.x - from.x) * part), y: Math.round(from.y + (at.y - from.y) * part) }, water)))?.at ?? null;
}
