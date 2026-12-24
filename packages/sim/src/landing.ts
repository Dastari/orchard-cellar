import type { MapBiomeId } from './biomes.js';
import { findBoatDismountPosition, SLOOP_BOARDING_TILES as SHIP_BOARDING_TILES } from './boats.js';
import type { MapDocumentV3 } from './map-document-v3.js';
import { collisionCellIndex, positionCollides, positionCollidesObstacle, PLAYER_HITBOX_FOOT_OFFSET } from './movement.js';
import { anchorRefusal, canTurnRound, facingHeading, sailingShip, startSailing, type NoAnchor, type Sailing, type Ship } from './sailing.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type Direction, type Vec2Fixed } from './state.js';
import { terrainWalkingStepAllowed } from './terrain-elevation.js';

/**
 * Where one gets off a boat. A shore is a landing when its ground is one, or when something made stands there for boats, and when it lies as high as the
 * water. World, client and map editor all ask here. No place is listed: a new kind of ground or a new dock says below what it is.
 */
export type LandingKind = 'beach' | 'bank' | 'dock';
/** Every ground says what it is to a boat. `water` that people can stand on carries something made: a pier, a bridge or a row of planks. */
const SHORE: Readonly<Record<MapBiomeId, LandingKind | 'rock' | 'water'>> = {
  beach: 'beach', desert: 'beach', desert_shore: 'beach', black_beach: 'beach',
  plains: 'bank', meadow: 'bank', forest: 'bank', valley: 'bank', savanna: 'bank', oasis: 'bank', dirt_terrace: 'bank',
  paving: 'dock',
  highland: 'rock', ridge: 'rock', desert_ridge: 'rock', dirt_ridge: 'rock', coastal_cliff: 'rock', volcanic_ash: 'rock', lava: 'rock',
  water: 'water', freshwater: 'water', oasis_water: 'water', waterfall: 'water',
};
/** Pictures that make a landing of the tile they lie on, whatever ground is below: the floors, planks and stairs of a dock. */
const DOCK_PICTURE = /^prop_cinder_harbour_(?:floor|jetty_a|sea_stair)/;

export interface Shore {
  readonly ground: CollisionMap;
  readonly water: CollisionMap;
  /** Undefined where the land is not known: there it counts as a bank. */
  biomeAt(tileX: number, tileY: number): MapBiomeId | undefined;
  readonly docks?: ReadonlySet<string> | undefined;
}

type DockRecords = Pick<MapDocumentV3, 'objects' | 'prefabs'>;
const docksOf = new WeakMap<DockRecords['objects'], ReadonlySet<string>>();
/** The tiles of a map, `x,y`, on which something made for boats lies. */
export function dockTiles({ objects, prefabs }: DockRecords): ReadonlySet<string> {
  let tiles = docksOf.get(objects);
  if (tiles === undefined) {
    const made = new Map<string, readonly (readonly [number, number])[]>();
    for (const { id, placements, pivot } of prefabs) {
      const offsets: [number, number][] = [];
      for (const { assetName, tileX = 0, tileY = 0 } of placements) {
        if (DOCK_PICTURE.test(assetName)) offsets.push([tileX - (pivot?.tileX ?? 0), tileY - (pivot?.tileY ?? 0)]);
      }
      if (offsets.length > 0) made.set(id, offsets);
    }
    const found = new Set<string>();
    for (const { enabled, prefabId, tileX, tileY } of objects) {
      if (!enabled) continue;
      for (const [dx, dy] of made.get(prefabId) ?? []) found.add(`${tileX + dx},${tileY + dy}`);
    }
    docksOf.set(objects, tiles = found);
  }
  return tiles;
}

const T = TILE_SIZE_FIXED, SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
/** A position is anchored below the feet; this is where they are, and the keel of a boat with them. */
const footing = ({ x, y }: Vec2Fixed): Vec2Fixed => ({ x, y: y - PLAYER_HITBOX_FOOT_OFFSET - 1 });
/** Where somebody stands who stands in the middle of a tile. */
const standing = (tileX: number, tileY: number): Vec2Fixed => ({ x: (tileX + 0.5) * T, y: (tileY + 0.5) * T + PLAYER_HITBOX_FOOT_OFFSET + 1 });
const tileOf = (position: Vec2Fixed): readonly [number, number] => { const { x, y } = footing(position); return [Math.floor(x / T), Math.floor(y / T)]; };
const open = (map: CollisionMap, x: number, y: number): boolean => { const index = collisionCellIndex(map, x, y); return index >= 0 && map.blocked[index] === 0; };
const height = ({ ground }: Shore, x: number, y: number): number => { const index = collisionCellIndex(ground, x, y); return index < 0 ? 0 : ground.elevations?.[index] ?? 0; };

/** What the ground of a tile is to a boat, whether or not somebody can stand there. */
function shoreAt(shore: Shore, x: number, y: number): LandingKind | 'rock' | 'water' {
  if (shore.docks?.has(`${x},${y}`) === true) return 'dock';
  const biome = shore.biomeAt(x, y);
  return biome === undefined ? 'bank' : SHORE[biome];
}
/** What kind of landing a tile is, or null: rock, ash, a wall, and all that nobody can stand on. */
export function landingKind(shore: Shore, tileX: number, tileY: number): LandingKind | null {
  if (!open(shore.ground, tileX, tileY)) return null;
  const kind = shoreAt(shore, tileX, tileY);
  return kind === 'rock' ? null : kind === 'water' ? 'dock' : kind;
}

/** Whether one gets off here: a landing at the edge of open water that lies as high as it does. The map editor shows these. */
export const landingAtWater = (shore: Shore, x: number, y: number): boolean => landingKind(shore, x, y) !== null
  && SIDES.some(([dx, dy]) => open(shore.water, x + dx, y + dy) && height(shore, x + dx, y + dy) === height(shore, x, y));

/** The same map with only the things near this place, so that a look round does not read the whole land. */
function around(map: CollisionMap, { x, y }: Vec2Fixed, tiles: number): CollisionMap {
  const far = tiles * T;
  return map.obstacles === undefined ? map : { ...map, obstacles: map.obstacles.filter(({ left, right, top, bottom }) => left <= x + far && right >= x - far && top <= y + far && bottom >= y - far) };
}
/** One can pass from the boat to the shore: over open water and flat landings, not through a thing, a rock or a wall, nor between two that touch. */
function freeLine(from: Vec2Fixed, to: Vec2Fixed, shore: Shore): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (2 * FIXED_UNITS_PER_PIXEL))), [fromX, fromY] = [Math.floor(from.x / T), Math.floor(from.y / T)], level = height(shore, fromX, fromY);
  const passes = (x: number, y: number): boolean => height(shore, x, y) === level && (open(shore.water, x, y) || landingKind(shore, x, y) !== null);
  const onGround = shore.ground.obstacles ?? [], onWater = shore.water.obstacles ?? [];
  const hits = (boxes: readonly { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }[], x: number, y: number): boolean =>
    boxes.some(({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom);
  let atX = fromX, atY = fromY;
  for (let step = 1; step <= steps; step += 1) {
    const x = from.x + (to.x - from.x) * step / steps, y = from.y + (to.y - from.y) * step / steps, tileX = Math.floor(x / T), tileY = Math.floor(y / T);
    if (tileX !== atX || tileY !== atY) {
      if (!passes(tileX, tileY) || tileX !== atX && tileY !== atY && !passes(tileX, atY) && !passes(atX, tileY)) return false;
      atX = tileX; atY = tileY;
    }
    // A water-only obstacle on a walkable landing is the pier itself (keeping boats out from under it), not a wall on the dock.
    if (hits(onGround, x, y) || (landingKind(shore, tileX, tileY) === null && hits(onWater, x, y))) return false;
  }
  return true;
}

export interface Landing extends Vec2Fixed { readonly kind: LandingKind }
/** Why nobody gets off here: open water all round, a shore this ship is too large for, rock, ground above the water, or things that leave no room. */
export type NoLanding = 'far' | 'shallow' | 'rock' | 'high' | 'full';
export type Boat = Vec2Fixed & { readonly kind?: string | undefined; readonly ship?: Ship | null | undefined };
const shipOf = (boat: Pick<Boat, 'kind' | 'ship'>): Ship | null => boat.ship !== undefined ? boat.ship : sailingShip(boat.kind ?? '');

const VECTOR: Readonly<Record<Direction, readonly [number, number]>> = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], upLeft: [-1, -1], upRight: [1, -1], downLeft: [-1, 1], downRight: [1, 1],
};
/** Where the port side of a ship lies from its middle; people step off there if they can. */
const PORT: Readonly<Record<Direction, readonly [number, number]>> = {
  up: [-1, 0], upRight: [-0.7, -0.7], right: [0, -1], downRight: [0.7, -0.7], down: [1, 0], downLeft: [0.7, 0.7], left: [0, 1], upLeft: [-0.7, 0.7],
};

/** Where whoever leaves this boat comes to stand, or why they cannot: beside a rowing boat the next tile, beside a ship as far as its boarding reach.
 * `feet` is the ground as this person meets it, where it differs. */
export function boatLanding(boat: Boat, facing: Direction, shore: Shore, feet: CollisionMap = shore.ground): Landing | NoLanding {
  const ship = shipOf(boat), reach = ship === null ? 1 : SHIP_BOARDING_TILES, least = ship === null ? 0 : ship.length * FIXED_UNITS_PER_PIXEL / 2;
  const near: Shore = { ground: around(shore.ground, boat, reach + 2), water: around(shore.water, boat, reach + 2), docks: shore.docks, biomeAt: (x, y) => shore.biomeAt(x, y) }, stands = around(feet, boat, reach + 2);
  const [boatX, boatY] = tileOf(boat), from = footing(boat), level = height(shore, boatX, boatY), [aheadX, aheadY] = ship !== null ? PORT[facing] : VECTOR[facing];
  let best: Landing | null = null, score = Infinity, why: NoLanding = 'far';
  const worse = { far: 0, rock: 1, shallow: 2, high: 3, full: 4 } as const, no = (reason: NoLanding): void => { if (worse[reason] > worse[why]) why = reason; };
  for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) {
    const tileX = boatX + dx, tileY = boatY + dy, spot = standing(tileX, tileY), distance = Math.hypot(spot.x - boat.x, spot.y - boat.y);
    if (dx === 0 && dy === 0 || ship !== null && (distance > reach * T || distance < least)) continue;
    const kind = landingKind(near, tileX, tileY);
    if (kind === null || height(near, tileX, tileY) !== level) {
      const ground = shoreAt(near, tileX, tileY);
      if (ground !== 'water' && collisionCellIndex(near.ground, tileX, tileY) >= 0) no(ground === 'rock' ? 'rock' : height(near, tileX, tileY) !== level ? 'high' : 'full');
      else if (ground === 'water' && collisionCellIndex(near.water, tileX, tileY) >= 0 && (!open(near.water, tileX, tileY) || positionCollides(spot, near.water) || positionCollidesObstacle(spot, near.ground))) no('rock');
      continue;
    }
    if (ship !== null && !ship.landsAt.includes(kind)) { no('shallow'); continue; }
    if (positionCollides(spot, stands) || !freeLine(from, footing(spot), near)) { no('full'); continue; }
    const value = distance - (dx * aheadX + dy * aheadY) * T / 2;
    if (value < score) { score = value; best = { ...spot, kind }; }
  }
  return best ?? why;
}
/** Water no larger than this, in tiles, is looked through for a landing; anything larger is the sea, and the sea has landings. */
const POND_TILES = 2_000;
/** Tiles somebody or something fills, so that a long search asks one byte for each tile. */
function closedTiles(map: CollisionMap): Uint8Array {
  const closed = Uint8Array.from(map.blocked, value => value === 0 ? 0 : 1);
  for (const { left, right, top, bottom } of map.obstacles ?? []) for (let y = Math.floor(top / T); y <= Math.floor(bottom / T); y += 1) for (let x = Math.floor(left / T); x <= Math.floor(right / T); x += 1) {
    const { x: centreX, y: centreY } = footing(standing(x, y)), index = collisionCellIndex(map, x, y);
    if (index >= 0 && centreX >= left && centreX <= right && centreY >= top && centreY <= bottom) closed[index] = 1;
  }
  return closed;
}
/** All tiles of one water, from this boat outwards, until `visit` says stop. Returns how many it saw. */
function overWater(boat: Vec2Fixed, water: CollisionMap, most: number, visit: (x: number, y: number) => boolean): number {
  const { width, originX = 0, originY = 0 } = water, closed = closedTiles(water), [boatX, boatY] = tileOf(boat), start = collisionCellIndex(water, boatX, boatY);
  if (start < 0) return 0;
  const queue = [start]; closed[start] = 1;
  for (let at = 0; at < queue.length; at += 1) {
    const index = queue[at]!, x = index % width + originX, y = Math.floor(index / width) + originY;
    if (visit(x, y) || at >= most) return at + 1;
    for (const [dx, dy] of SIDES) { const next = collisionCellIndex(water, x + dx, y + dy); if (next >= 0 && closed[next] === 0) { closed[next] = 1; queue.push(next); } }
  }
  return queue.length;
}
const besideLanding = (shore: Shore, x: number, y: number): boolean => {
  for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (landingKind(shore, x + dx, y + dy) !== null) return true;
  return false;
};
/** Whether this water is a pond without any landing. */
export function waterWithoutLanding(boat: Boat, shore: Shore): boolean {
  if (overWater(boat, shore.water, POND_TILES, () => false) > POND_TILES) return false;
  let found = false;
  overWater(boat, shore.water, POND_TILES, (x, y) => found = (shipOf(boat) !== null || besideLanding(shore, x, y)) && typeof boatLanding({ ...standing(x, y), kind: boat.kind, ship: boat.ship }, 'down', shore) !== 'string');
  return !found;
}
/** Where whoever leaves this boat comes to stand. On a pond without any landing every shore will do, so that nobody stays there for good. */
export function leaveBoat(boat: Boat, facing: Direction, shore: Shore, feet: CollisionMap = shore.ground): Vec2Fixed | NoLanding {
  const landing = boatLanding(boat, facing, shore, feet);
  if (typeof landing !== 'string' || !waterWithoutLanding(boat, shore)) return landing;
  // First whatever a rowing boat could land at, then any dry ground at all.
  const bank = boatLanding({ x: boat.x, y: boat.y }, facing, shore, feet);
  return typeof bank !== 'string' ? bank : findBoatDismountPosition({ x: boat.x, y: boat.y, ...(boat.kind === undefined ? {} : { kind: boat.kind }) }, facing, feet) ?? landing;
}

/** Land with less room than this, in tiles, is a rock in the sea: nobody is put ashore there who has lost their boat. */
const ROOM_TO_WALK = 300;
/** The landing nearest to a boat that has sunk, over the water, from which its people can walk on. */
export function nearestLanding(boat: Vec2Fixed, shore: Shore, feet: CollisionMap = shore.ground): Landing | null {
  const closed = closedTiles(feet), small = new Set<number>();
  let landing: Landing | null = null;
  overWater(boat, shore.water, Infinity, (x, y) => {
    if (!SIDES.some(([dx, dy]) => landingKind(shore, x + dx, y + dy) !== null)) return false;
    const at = boatLanding(standing(x, y), 'down', shore, feet);
    if (typeof at === 'string') return false;
    const [tileX, tileY] = tileOf(at), start = collisionCellIndex(feet, tileX, tileY);
    if (small.has(start)) return false;
    const room = walkable(feet, closed, tileX, tileY, ROOM_TO_WALK, () => false);
    if (room.size < ROOM_TO_WALK) { room.forEach(index => small.add(index)); return false; }
    landing = at; return true;
  });
  return landing;
}
/** The tiles one can walk to, up to so many, or until `there` is reached. */
function walkable(ground: CollisionMap, closed: Uint8Array, tileX: number, tileY: number, most: number, there: (x: number, y: number) => boolean): Set<number> {
  const { width, height: rows, originX = 0, originY = 0, elevations, terrainTransitions } = ground, start = collisionCellIndex(ground, tileX, tileY), seen = new Set(start < 0 ? [] : [start]);
  for (const index of seen) {
    const x = index % width + originX, y = Math.floor(index / width) + originY;
    if (there(x, y) || seen.size >= most) break;
    for (const [dx, dy] of SIDES) {
      const next = collisionCellIndex(ground, x + dx, y + dy);
      if (next < 0 || seen.has(next) || closed[next] !== 0) continue;
      if (elevations !== undefined && terrainTransitions !== undefined && elevations[next] !== elevations[index]
        && !terrainWalkingStepAllowed(elevations, width, rows, terrainTransitions, x, y, x + dx, y + dy, originX, originY)) continue;
      seen.add(next);
    }
  }
  return seen;
}

/** A boat goes into the water from a landing with a free way to it, a ship from a dock. */
export function launchesFrom(person: Vec2Fixed, boat: Boat, shore: Shore): boolean {
  if (typeof boatLanding(boat, 'down', shore) !== 'string') return true;
  const [tileX, tileY] = tileOf(person), [boatX, boatY] = tileOf(boat), near: Shore = { ground: around(shore.ground, boat, 6), water: around(shore.water, boat, 6), docks: shore.docks, biomeAt: (x, y) => shore.biomeAt(x, y) };
  const kind = landingKind(near, tileX, tileY);
  return kind !== null && shipOf(boat)?.landsAt.includes(kind) !== false && height(near, tileX, tileY) === height(near, boatX, boatY) && freeLine(footing(boat), footing(person), near);
}
/** Whether somebody who stands here can walk to a landing for such a boat on the same water. If not, they may launch where they stand. */
export function walksToLanding(person: Vec2Fixed, boat: Boat, shore: Shore): boolean {
  const [tileX, tileY] = tileOf(person), ship = shipOf(boat), asked = new Set<number>(), { width } = shore.water, same = new Uint8Array(shore.water.blocked.length); let found = false;
  const at = (x: number, y: number): number => { const index = collisionCellIndex(shore.water, x, y); return index >= 0 && same[index] === 1 ? index : -1; };
  overWater(boat, shore.water, Infinity, (x, y) => { same[(y - (shore.water.originY ?? 0)) * width + x - (shore.water.originX ?? 0)] = 1; return false; });
  // A dock counts for a ship when there is water beside it in which the whole ship can lie and turn.
  const berth = (x: number, y: number): boolean => {
    for (let dy = -SHIP_BOARDING_TILES; dy <= SHIP_BOARDING_TILES; dy += 1) for (let dx = -SHIP_BOARDING_TILES; dx <= SHIP_BOARDING_TILES; dx += 1) {
      const index = at(x + dx, y + dy), place = { x: (x + dx + 0.5) * T, y: (y + dy + 0.5) * T, kind: boat.kind, ship: boat.ship };
      if (index < 0 || asked.has(index)) continue;
      asked.add(index);
      if (canTurnRound(ship!, place, around(shore.water, place, SHIP_BOARDING_TILES)) && typeof boatLanding(place, 'down', shore) !== 'string') return true;
    }
    return false;
  };
  walkable(shore.ground, closedTiles(shore.ground), tileX, tileY, Infinity, (x, y) => {
    if (!landingAtWater(shore, x, y) || !SIDES.some(([dx, dy]) => at(x + dx, y + dy) >= 0) || ship?.landsAt.includes(landingKind(shore, x, y)!) === false) return false;
    return found = ship === null || berth(x, y);
  });
  return found;
}

/** How whoever sails or rows leaves their boat: on foot, in the rowing boat of the ship, or not here and why. `anchor`: once the anchor is down the ship can put out its boat. */
export type WayOff = { readonly by: 'foot'; readonly at: Vec2Fixed } | { readonly by: 'boat'; readonly at: Vec2Fixed; readonly kind: string } | { readonly by: 'none'; readonly why: NoLanding | 'anchor' };
/** `helm` is how the ship sails, null for one steered the old way, which has no anchor of its own and lies still by itself. */
export function wayOff(boat: Boat, facing: Direction, helm: Sailing | null, shore: Shore, keepOpen: readonly NoAnchor[], feet: CollisionMap = shore.ground): WayOff {
  const ship = shipOf(boat);
  const landing = ship?.boat == null ? leaveBoat(boat, facing, shore, feet) : boatLanding(boat, facing, shore, feet);
  if (typeof landing !== 'string') return { by: 'foot', at: { x: landing.x, y: landing.y } };
  if (ship?.boat == null) return { by: 'none', why: landing };
  if (helm?.anchor === 'down' || helm?.anchor === 'falling') return { by: 'boat', at: besideShip(boat, facing, shore.water), kind: ship.boat };
  if (anchorRefusal(helm ?? startSailing(ship, { x: boat.x, y: boat.y, heading: facingHeading(facing) }), ship, shore.water, keepOpen) !== null) return { by: 'none', why: landing };
  return helm === null ? { by: 'boat', at: besideShip(boat, facing, shore.water), kind: ship.boat } : { by: 'none', why: 'anchor' };
}
/** Where a ship lets down its boat: open water beside the hull, on the port side if it can, and near enough to climb aboard again. The water under the ship itself is always open. */
export function besideShip(ship: Boat, facing: Direction, water: CollisionMap): Vec2Fixed {
  const near = around(water, ship, SHIP_BOARDING_TILES + 1), [shipX, shipY] = tileOf(ship), [portX, portY] = PORT[facing], from = footing(ship), hull = (shipOf(ship)?.beam ?? 0) * FIXED_UNITS_PER_PIXEL / 2 + T / 2;
  const afloat: Shore = { ground: { width: 0, height: 0, blocked: new Uint8Array(0) }, water: near, biomeAt: () => 'water' };
  let best: Vec2Fixed = { x: ship.x, y: ship.y }, score = Infinity;
  for (let dy = 1 - SHIP_BOARDING_TILES; dy < SHIP_BOARDING_TILES; dy += 1) for (let dx = 1 - SHIP_BOARDING_TILES; dx < SHIP_BOARDING_TILES; dx += 1) {
    const at = { x: (shipX + dx + 0.5) * T, y: (shipY + dy + 0.5) * T }, distance = Math.hypot(at.x - ship.x, at.y - ship.y), side = Math.abs(dx * portX + dy * portY) * T;
    if (distance > (SHIP_BOARDING_TILES - 0.5) * T || side < hull || positionCollides(at, near) || !freeLine(from, footing(at), afloat)) continue;
    const value = distance - (dx * portX + dy * portY) * T / 4;
    if (value < score) { score = value; best = at; }
  }
  return best;
}
