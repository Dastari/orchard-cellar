import {
  FIXED_UNITS_PER_PIXEL,
  TILE_SIZE_FIXED,
  type CollisionMap,
  type Direction,
  type PlayerState,
  type Vec2Fixed,
} from './state.js';
import { collisionAt, collisionForStep, deckAt, deckEndBetween, deckTooWeak, footTile, standsUp, stepped, type Standing } from './deck.js';
import { terrainElevationAt, terrainStairFlightAt, terrainStairFlights, terrainStairPacePermille, terrainWalkingStepAllowed } from './terrain-elevation.js';

const CARDINAL_SPEED = FIXED_UNITS_PER_PIXEL;
const DIAGONAL_SPEED = 11;
export const PLAYER_HITBOX_HALF_WIDTH = 4 * FIXED_UNITS_PER_PIXEL;
export const PLAYER_HITBOX_TOP = 6 * FIXED_UNITS_PER_PIXEL;
export const PLAYER_HITBOX_BOTTOM = 0;
// The modular character sheets retain transparent rows below the visible
// shoes. Authority stays at the authored anchor while the physical foot box is
// raised six pixels to overlap the final visible shoe row.
export const PLAYER_HITBOX_FOOT_OFFSET = 6 * FIXED_UNITS_PER_PIXEL;

const DIRECTION_VECTORS: Record<Direction, Vec2Fixed> = {
  up: { x: 0, y: -CARDINAL_SPEED },
  down: { x: 0, y: CARDINAL_SPEED },
  left: { x: -CARDINAL_SPEED, y: 0 },
  right: { x: CARDINAL_SPEED, y: 0 },
  upLeft: { x: -DIAGONAL_SPEED, y: -DIAGONAL_SPEED },
  upRight: { x: DIAGONAL_SPEED, y: -DIAGONAL_SPEED },
  downLeft: { x: -DIAGONAL_SPEED, y: DIAGONAL_SPEED },
  downRight: { x: DIAGONAL_SPEED, y: DIAGONAL_SPEED },
};

/** The cell index of world tile (tileX, tileY) in a collision map, or -1 when
 * the tile is outside the map (or outside a windowed map's origin rectangle).
 * The single place CollisionMap cell arrays are addressed from world tiles. */
export function collisionCellIndex(map: Pick<CollisionMap, 'width' | 'height' | 'originX' | 'originY'>, tileX: number, tileY: number): number {
  const x = tileX - (map.originX ?? 0), y = tileY - (map.originY ?? 0);
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return -1;
  return y * map.width + x;
}

/** Flat (plane-independent) terrain blocking at a world tile; outside the map
 * or a window is blocked. */
export function collisionTileIsBlocked(map: CollisionMap, tileX: number, tileY: number): boolean {
  const index = collisionCellIndex(map, tileX, tileY);
  return index < 0 || (map.blocked[index] ?? 1) !== 0;
}

/** Resolves both ordinary terrain and blockers belonging to one elevation.
 * Callers must pass the actor's physical plane rather than infer it for each
 * sampled corner: a hitbox may intentionally overlap projected art belonging
 * to another logical terrain coordinate. */
export function collisionTileIsBlockedAtPlane(
  map: CollisionMap,
  tileX: number,
  tileY: number,
  elevation: number,
): boolean {
  if (collisionTileIsBlocked(map, tileX, tileY)) return true;
  if (map.terrainPlaneBlocked === undefined) return false;
  // The cliffs below a deck are not on it.
  if (map.onDeck === true && deckAt(map, tileX, tileY) !== undefined) return false;
  const stride = map.width * map.height;
  const planeIndex = elevation - (map.terrainMinimumElevation ?? 0);
  if (planeIndex < 0 || planeIndex * stride >= map.terrainPlaneBlocked.length) return false;
  return map.terrainPlaneBlocked[planeIndex * stride + collisionCellIndex(map, tileX, tileY)] === 1;
}

function tileIsHorseJumpableTerrain(map: CollisionMap, tileX: number, tileY: number): boolean {
  const index = collisionCellIndex(map, tileX, tileY);
  if (index < 0) return false;
  return (map.horseJumpableTerrain?.[index] ?? 0) !== 0;
}

export function positionCollidesTerrain(position: Standing, level: CollisionMap): boolean {
  const map = collisionAt(position, level);
  const { left, right, top, bottom } = playerHitboxBounds(position);
  const tileLeft = Math.floor(left / TILE_SIZE_FIXED);
  const tileRight = Math.floor(right / TILE_SIZE_FIXED);
  const tileTop = Math.floor(top / TILE_SIZE_FIXED);
  const tileBottom = Math.floor(bottom / TILE_SIZE_FIXED);

  const elevation = terrainPlaneAtPosition(position, map);
  const tileCollision = (
    collisionTileIsBlockedAtPlane(map, tileLeft, tileTop, elevation) ||
    collisionTileIsBlockedAtPlane(map, tileRight, tileTop, elevation) ||
    collisionTileIsBlockedAtPlane(map, tileLeft, tileBottom, elevation) ||
    collisionTileIsBlockedAtPlane(map, tileRight, tileBottom, elevation)
  );
  return tileCollision;
}

function terrainCollisionOverlapArea(position: Vec2Fixed, map: CollisionMap): number {
  const { left, right, top, bottom } = playerHitboxBounds(position);
  const tileLeft = Math.floor(left / TILE_SIZE_FIXED);
  const tileRight = Math.floor(right / TILE_SIZE_FIXED);
  const tileTop = Math.floor(top / TILE_SIZE_FIXED);
  const tileBottom = Math.floor(bottom / TILE_SIZE_FIXED);
  const elevation = terrainPlaneAtPosition(position, map);
  let area = 0;
  for (let tileY = tileTop; tileY <= tileBottom; tileY += 1) {
    for (let tileX = tileLeft; tileX <= tileRight; tileX += 1) {
      if (!collisionTileIsBlockedAtPlane(map, tileX, tileY, elevation)) continue;
      const overlapWidth = Math.min(right, (tileX + 1) * TILE_SIZE_FIXED - 1)
        - Math.max(left, tileX * TILE_SIZE_FIXED) + 1;
      const overlapHeight = Math.min(bottom, (tileY + 1) * TILE_SIZE_FIXED - 1)
        - Math.max(top, tileY * TILE_SIZE_FIXED) + 1;
      if (overlapWidth > 0 && overlapHeight > 0) area += overlapWidth * overlapHeight;
    }
  }
  return area;
}

export function positionCollidesObstacle(position: Standing, level: CollisionMap): boolean {
  const map = collisionAt(position, level);
  const { left, right, top, bottom } = playerHitboxBounds(position);
  return map.obstacles?.some((obstacle) => (
    left <= obstacle.right && right >= obstacle.left && top <= obstacle.bottom && bottom >= obstacle.top
  )) ?? false;
}

function obstacleMovementAllowed(from: Vec2Fixed, to: Vec2Fixed, map: CollisionMap): boolean {
  const before = playerHitboxBounds(from);
  const after = playerHitboxBounds(to);
  let stillEmbedded = false;
  let escaping = false;
  for (const obstacle of map.obstacles ?? []) {
    // Minimum axis displacement needed to separate the two closed rectangles.
    // Unlike intersection area, this decreases even when the entire foot box
    // is contained inside a newly solid object.
    const beforeDepth = Math.max(0, Math.min(
      before.right - obstacle.left + 1, obstacle.right - before.left + 1,
      before.bottom - obstacle.top + 1, obstacle.bottom - before.top + 1,
    ));
    const afterDepth = Math.max(0, Math.min(
      after.right - obstacle.left + 1, obstacle.right - after.left + 1,
      after.bottom - obstacle.top + 1, obstacle.bottom - after.top + 1,
    ));
    // Never enter another object or trade deeper overlap with one obstacle
    // for reduced overlap with another.
    if (afterDepth > beforeDepth) return false;
    if (afterDepth > 0) stillEmbedded = true;
    if (afterDepth < beforeDepth) escaping = true;
  }
  return !stillEmbedded || escaping;
}

export const PLAYER_JUMP_DURATION_TICKS = 10;

/** Finds a safe landing for an on-foot jump. Water/gap traversal is limited to
 * terrain explicitly marked jumpable, while cliff traversal is limited by the
 * elevation delta unlocked in the Explorer tree. Ordinary open ground never
 * becomes a teleport shortcut. */
export function findPlayerJumpLanding(
  player: Standing,
  facing: Direction,
  map: CollisionMap,
  maximumGapTiles: number,
  maximumCliffLevels: number,
): Vec2Fixed | null {
  const horizontal = facing.includes('Left') || facing === 'left' ? -1
    : facing.includes('Right') || facing === 'right' ? 1 : 0;
  const vertical = facing.includes('up') || facing === 'up' ? -1
    : facing.includes('down') || facing === 'down' ? 1 : 0;
  if (horizontal === 0 && vertical === 0) return null;
  // A deck is left at its ends only.
  if (standsUp(player, player.deck, map)) return null;
  const gapLimit = Math.max(0, Math.min(3, Math.floor(maximumGapTiles)));
  const cliffLimit = Math.max(0, Math.min(3, Math.floor(maximumCliffLevels)));
  const startPlane = terrainPlaneAtPosition(player, map);
  let blockedTiles = 0;
  let gapOnly = true;
  const maximumSamples = Math.max(gapLimit + 1, cliffLimit + 2);
  for (let distance = 1; distance <= maximumSamples; distance += 1) {
    const candidate = {
      x: player.x + horizontal * TILE_SIZE_FIXED * distance,
      y: player.y + vertical * TILE_SIZE_FIXED * distance,
    };
    // Nor does one get onto it by a jump.
    if (positionCollidesObstacle(candidate, map) || standsUp(candidate, undefined, map)) return null;
    if (positionCollidesTerrain(candidate, map)) {
      blockedTiles += 1;
      if (!positionCollidesOnlyHorseJumpableTerrain(candidate, map)) gapOnly = false;
      if ((gapOnly && blockedTiles > gapLimit) || (!gapOnly && cliffLimit === 0)) return null;
      continue;
    }
    const planeDelta = Math.abs(terrainPlaneAtPosition(candidate, map) - startPlane);
    if (blockedTiles > 0 && gapOnly && blockedTiles <= gapLimit && planeDelta === 0) return candidate;
    if (planeDelta > 0 && planeDelta <= cliffLimit) return candidate;
    // Open ground immediately ahead is not something jumping should skip.
    return null;
  }
  return null;
}

/** True only when the hitbox touches blocked tiles explicitly classified as
 * safe for a horse to jump. Missing semantic data deliberately fails closed. */
export function positionCollidesOnlyHorseJumpableTerrain(position: Standing, level: CollisionMap): boolean {
  const map = collisionAt(position, level);
  const { left, right, top, bottom } = playerHitboxBounds(position);
  const corners = [
    [Math.floor(left / TILE_SIZE_FIXED), Math.floor(top / TILE_SIZE_FIXED)],
    [Math.floor(right / TILE_SIZE_FIXED), Math.floor(top / TILE_SIZE_FIXED)],
    [Math.floor(left / TILE_SIZE_FIXED), Math.floor(bottom / TILE_SIZE_FIXED)],
    [Math.floor(right / TILE_SIZE_FIXED), Math.floor(bottom / TILE_SIZE_FIXED)],
  ] as const;
  const elevation = terrainPlaneAtPosition(position, map);
  let touchesBlockedTerrain = false;
  for (const [tileX, tileY] of corners) {
    if (!collisionTileIsBlockedAtPlane(map, tileX, tileY, elevation)) continue;
    touchesBlockedTerrain = true;
    // Elevation-specific cliff geometry is never a horse-jump shortcut.
    if (!collisionTileIsBlocked(map, tileX, tileY)) return false;
    if (!tileIsHorseJumpableTerrain(map, tileX, tileY)) return false;
  }
  return touchesBlockedTerrain;
}

export function positionCollides(position: Standing, level: CollisionMap): boolean {
  const map = collisionAt(position, level);
  if (positionCollidesTerrain(position, map)) return true;
  return positionCollidesObstacle(position, map);
}

function movementCrossesBlockedElevation(
  from: Vec2Fixed,
  to: Vec2Fixed,
  map: CollisionMap,
): boolean {
  const fromTileX = Math.floor(from.x / TILE_SIZE_FIXED);
  const fromTileY = Math.floor((from.y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED);
  const toTileX = Math.floor(to.x / TILE_SIZE_FIXED);
  const toTileY = Math.floor((to.y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED);
  const decks = map.onDeck === true ? map.decks : undefined;
  if (decks !== undefined) {
    // On a deck its rails stop people, not the edge of its height; between deck and ground there are only the ends.
    const fromDeck = deckAt(map, fromTileX, fromTileY), toDeck = deckAt(map, toTileX, toTileY);
    if (fromDeck !== undefined && toDeck !== undefined) return fromDeck !== toDeck;
    if (fromDeck !== undefined || toDeck !== undefined) return !deckEndBetween(decks, fromTileX, fromTileY, toTileX, toTileY);
  }
  if (map.fixedTerrainPlane !== undefined) return false;
  // Legacy maps expose height for rendering but still encode their authored
  // ramps in `blocked`. New/generated/editor maps opt into strict contour
  // validation by supplying the transition channel; an empty list therefore
  // deliberately means that no height crossing is allowed.
  if (map.elevations === undefined || map.terrainTransitions === undefined) return false;
  const elevations = map.elevations;
  const transitions = map.terrainTransitions;
  if ((fromTileX !== toTileX || fromTileY !== toTileY) && !terrainWalkingStepAllowed(
    elevations,
    map.width,
    map.height,
    transitions,
    fromTileX,
    fromTileY,
    toTileX,
    toTileY,
    map.originX,
    map.originY,
  )) return true;

  /** How much higher one tile of a column is than another. What lies outside the map or the loaded window is no step. */
  const rise = (tileX: number, fromTileY: number, toTileY: number): number => {
    const from = collisionCellIndex(map, tileX, fromTileY), to = collisionCellIndex(map, tileX, toTileY);
    return from < 0 || to < 0 ? 0 : elevations[to]! - elevations[from]!;
  };
  const footprintViolations = (position: Vec2Fixed): number => {
    const { left, right, top, bottom } = playerHitboxBounds(position);
    const centerTileX = Math.floor(position.x / TILE_SIZE_FIXED);
    const contactTileY = Math.floor(bottom / TILE_SIZE_FIXED);
    const frontTileY = Math.floor((bottom + CLIFF_LIP) / TILE_SIZE_FIXED);
    const topTileY = Math.floor(top / TILE_SIZE_FIXED);
    let violations = 0;
    for (const [bit, sampleX] of [[OVER_LEFT, left], [OVER_RIGHT, right]] as const) {
      const sampleTileX = Math.floor(sampleX / TILE_SIZE_FIXED);
      const allowed = (fromTileX: number, toTileY: number) => terrainWalkingStepAllowed(
        elevations, map.width, map.height, transitions, fromTileX, contactTileY, sampleTileX, toTileY, map.originX, map.originY)
        || (decks !== undefined && deckEndBetween(decks, fromTileX, contactTileY, sampleTileX, toTileY));
      if (sampleTileX !== centerTileX && !allowed(centerTileX, contactTileY)) violations |= bit;
      // The upper side of the foot box too: the shoes end at the back edge of a hill, and at the foot of a wall in every corner.
      if (topTileY !== contactTileY && rise(sampleTileX, contactTileY, topTileY) !== 0
        && !allowed(sampleTileX, topTileY)) violations |= OVER_BACK;
      // Where the foot box still hangs over the end of a deck, the rail of the deck stops it and not the low ground beyond (BUG-258).
      if (frontTileY !== contactTileY && (decks === undefined || deckAt(map, sampleTileX, contactTileY) === undefined) && rise(sampleTileX, contactTileY, frontTileY) < 0
        && !allowed(sampleTileX, frontTileY)) violations |= OVER_FRONT;
    }
    return violations;
  };

  const toViolations = footprintViolations(to);
  if (toViolations === 0) return false;
  const fromViolations = footprintViolations(from);
  // A live player may already straddle a contour. Permit only a step that takes the foot box off one edge and pushes it
  // over none; continued pressure into the boundary (including sprint) remains blocked.
  if ((toViolations & ~fromViolations) !== 0) return true;
  let escaping = false;
  for (const [side, off] of [[OVER_LEFT, to.x - from.x], [OVER_RIGHT, from.x - to.x], [OVER_BACK, to.y - from.y], [OVER_FRONT, from.y - to.y]] as const) {
    if ((toViolations & side) === 0) continue;
    if (off < 0) return true;
    if (off > 0) escaping = true;
  }
  return !escaping;
}

/** Which side of the foot box hangs over another level. */
const OVER_LEFT = 1, OVER_RIGHT = 2, OVER_BACK = 4, OVER_FRONT = 8;
/** In the last half tile before a southern drop the wall is already drawn. */
const CLIFF_LIP = 8 * FIXED_UNITS_PER_PIXEL;

/** Resolves an actor's terrain plane from its physical ground-contact point.
 * This is deliberately position-derived: teleports, respawns, and ordinary
 * walking all land on the same height without relying on transition history. */
export function terrainPlaneAtPosition(position: Standing, map: CollisionMap): number {
  if (map.decks !== undefined && map.onDeck !== true && standsUp(position, position.deck, map)) return deckAt(map, ...footTile(position))!.height;
  if (map.fixedTerrainPlane !== undefined) return map.fixedTerrainPlane;
  if (map.elevations === undefined) return 0;
  return terrainElevationAt(
    map.elevations,
    map.width,
    map.height,
    Math.floor(position.x / TILE_SIZE_FIXED) - (map.originX ?? 0),
    Math.floor((position.y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED) - (map.originY ?? 0),
  );
}

/** Shared actor-plane guard. Every grounded mover must use this instead of a
 * destination-only collision check so contour edges block at its current
 * height while lower-plane actors remain free behind projected wall art. */
export function movementPositionAllowed(from: Standing, to: Standing, level: CollisionMap): boolean {
  const map = collisionForStep(from, to, level);
  if (map.onDeck === true && deckTooWeak(map, to)) return false;
  if (map.clearance && !(map.decks === undefined ? map.clearance(to, from) : map.clearance({ ...to, deck: map.onDeck === true }, { ...from, deck: map.onDeck === true }))) return false;
  if (movementCrossesBlockedElevation(from, to, map) || !obstacleMovementAllowed(from, to, map)) return false;
  const destinationOverlap = terrainCollisionOverlapArea(to, map);
  if (destinationOverlap === 0) return true;
  // Schema/map revisions can make a persisted actor's current position newly
  // solid. Let that actor move only when each substep strictly reduces the
  // overlap, so recovery is possible without permitting traversal through it.
  return destinationOverlap < terrainCollisionOverlapArea(from, map);
}

export function playerHitboxBounds(position: Vec2Fixed): {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
} {
  return {
    left: position.x - PLAYER_HITBOX_HALF_WIDTH,
    right: position.x + PLAYER_HITBOX_HALF_WIDTH - 1,
    top: position.y - PLAYER_HITBOX_FOOT_OFFSET - PLAYER_HITBOX_TOP,
    bottom: position.y - PLAYER_HITBOX_FOOT_OFFSET + PLAYER_HITBOX_BOTTOM - 1,
  };
}

/** Stable origin for interactions aimed from the player's physical body.
 * Authority positions are anchored below the visible feet, which makes that
 * raw anchor unsuitable for deciding whether a target is north or south. */
export function playerInteractionOrigin(position: Vec2Fixed): Vec2Fixed {
  return {
    x: position.x,
    y: position.y - PLAYER_HITBOX_FOOT_OFFSET
      - (PLAYER_HITBOX_TOP - PLAYER_HITBOX_BOTTOM) / 2,
  };
}

/** A step up or down the screen. On the drawn steps of a stair it is shortened so that the figure keeps its walking pace there;
 * a step over the edge of the stair is shortened only for the part on it. */
function verticalStep(step: number, position: Vec2Fixed, map: CollisionMap): number {
  const transitions = map.terrainTransitions, own = map.onDeck === true && map.decks!.flights.size > 0 ? map.decks!.flights : undefined;
  if (step === 0 || map.fixedTerrainPlane !== undefined || own === undefined && (transitions === undefined || transitions.length === 0)) return step;
  // The stairs of the ground are not on the deck over them; a deck may have its own.
  const up = map.onDeck === true && deckAt(map, ...footTile(position)) !== undefined;
  if (up && own === undefined) return step;
  const flights = up ? own! : terrainStairFlights(transitions ?? []), tileX = Math.floor(position.x / TILE_SIZE_FIXED);
  const from = position.y - PLAYER_HITBOX_FOOT_OFFSET - 1, to = from + step;
  const flight = terrainStairFlightAt(flights, tileX, Math.floor(from / TILE_SIZE_FIXED))
    ?? terrainStairFlightAt(flights, tileX, Math.floor(to / TILE_SIZE_FIXED)) ?? (own === undefined || up ? null : terrainStairFlightAt(own, tileX, Math.floor(to / TILE_SIZE_FIXED)));
  if (flight === null) return step;
  const pace = terrainStairPacePermille(flight);
  if (pace === 1_000) return step;
  const bottom = flight.startPixel * FIXED_UNITS_PER_PIXEL, top = bottom - flight.runPixels * FIXED_UNITS_PER_PIXEL;
  const down = step > 0, first = down ? top : bottom, last = down ? bottom : top, length = Math.abs(step);
  const before = Math.max(0, Math.min(length, down ? first - from : from - first));
  const onSteps = Math.max(0, down ? last - Math.max(from, first) : Math.min(from, first) - last);
  // Distance the pace of level ground would cover, spent first in front of the stair, then on it, then behind it.
  const budget = length - before, used = Math.min(budget, onSteps * 1_000 / pace);
  return Math.sign(step) * roundedStep((before + budget - used) * 1_000 + used * pace, position.y);
}

/** The step of an animal, a person or an enemy from one place to the next, at the pace players keep on stairs. Whoever flies does not need it.
 * It never comes to nothing: the pace may only make a walker slower, not hold it on a step for good. */
export function stairPacedPosition(from: Standing, to: Vec2Fixed, map: CollisionMap): Vec2Fixed {
  const step = to.y - from.y, paced = verticalStep(step, from, collisionAt(from, map));
  return paced === step ? to : { x: to.x, y: from.y + (paced === 0 ? Math.sign(step) : paced) };
}

/** Where a player starts a step, with the level they are on. A map without decks gives the place itself. */
const standing = ({ position, deck }: PlayerState, map: CollisionMap): Standing => (map.decks !== undefined && standsUp(position, deck, map) ? { ...position, deck: true } : position);
const stepTo = (from: Standing, to: Vec2Fixed, map: CollisionMap): Standing => (!movementPositionAllowed(from, to, map) ? from : map.decks === undefined ? to : stepped<Standing>(from, to, map));
/** The player after a step from `start` to `end`. */
function walked({ location }: PlayerState, start: Standing, end: Standing, facing: Direction): PlayerState {
  if (end.deck === undefined) return { position: end, facing, moving: end !== start, location };
  const position = { x: end.x, y: end.y }; return end.deck ? { position, facing, moving: end !== start, location, deck: true } : { position, facing, moving: end !== start, location };
}

function movePlayerStep(player: PlayerState, direction: Direction | null, map: CollisionMap): PlayerState {
  if (direction === null) return { ...player, moving: false };
  const vector = DIRECTION_VECTORS[direction], start = standing(player, map);
  let position = start;
  if (vector.x !== 0) position = stepTo(position, { x: position.x + vector.x, y: position.y }, map);
  if (vector.y !== 0) position = stepTo(position, { x: position.x, y: position.y + verticalStep(vector.y, position, collisionAt(position, map)) }, map);
  return walked(player, start, position, direction);
}

/** One axis of a scaled step in whole fixed units. The left over fraction is paid out on some steps and not on others,
 * chosen by the position itself, so a 2% bonus is 2% over a walk while the world and a prediction from the same position
 * always agree. Whole results never vary. Both axes take the same choice, so a slanting way stays straight. */
function scaledStep(base: number, scale: number, position: Vec2Fixed): number {
  return Math.sign(base) * roundedStep(Math.abs(base) * scale, position.x ^ Math.imul(position.y, 0x9e37_79b1));
}
function roundedStep(thousandths: number, position: number): number {
  let mixed = Math.imul(position ^ (position >>> 7), 0x9e37_79b1);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x85eb_ca77);
  const threshold = ((mixed ^ (mixed >>> 13)) >>> 0) % 1_000;
  return Math.floor((thousandths + threshold) / 1_000);
}

/** Applies an integer per-mille movement scale, down to a quarter for a low walk, without rounding 1.5x down to a
 * whole repeated step. Fixed-point coordinates keep cardinal sprint speed exact
 * and both client prediction and authority call this same solver. */
export function movePlayerAtSpeedPermille(
  player: PlayerState,
  direction: Direction | null,
  map: CollisionMap,
  speedPermille: number,
): PlayerState {
  if (direction === null) return { ...player, moving: false };
  const scale = Math.max(250, Math.min(4_000, Math.floor(speedPermille)));
  const base = DIRECTION_VECTORS[direction];
  const vector = {
    x: scaledStep(base.x, scale, player.position),
    y: scaledStep(base.y, scale, player.position),
  };
  const start = standing(player, map);
  let position = start;
  let remainingX = vector.x;
  let remainingY = vector.y;
  const maximumSubstep = Math.max(Math.abs(base.x), Math.abs(base.y));
  while (remainingX !== 0 || remainingY !== 0) {
    const stepX = Math.sign(remainingX) * Math.min(Math.abs(remainingX), maximumSubstep);
    const stepY = Math.sign(remainingY) * Math.min(Math.abs(remainingY), maximumSubstep);
    if (stepX !== 0) position = stepTo(position, { x: position.x + stepX, y: position.y }, map);
    if (stepY !== 0) position = stepTo(position, { x: position.x, y: position.y + verticalStep(stepY, position, collisionAt(position, map)) }, map);
    remainingX -= stepX;
    remainingY -= stepY;
  }
  return walked(player, start, position, direction);
}

/** Repeats the normal collision-safe movement step for speed modifiers. */
export function movePlayerAtSpeed(
  player: PlayerState,
  direction: Direction | null,
  map: CollisionMap,
  speedMultiplier: number,
): PlayerState {
  const steps = Math.max(1, Math.min(4, Math.floor(speedMultiplier)));
  let moved = player;
  for (let step = 0; step < steps; step += 1) moved = movePlayerStep(moved, direction, map);
  return moved;
}

export function movePlayer(player: PlayerState, direction: Direction | null, map: CollisionMap): PlayerState {
  return movePlayerAtSpeed(player, direction, map, 1);
}
