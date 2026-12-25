/**
 * Letting oneself down a wall (wiki: Decisions/World-D2, Roadmap/Fewer Stairs on the Main Island). Whoever pushes against an edge for half a second
 * turns round and climbs down, from any height and without harm, if the ground below is free and dry. The world decides where one lands, the game
 * draws the way there and the map check looks for places nobody gets out of: all three from here. Up a wall it goes the same way, as many steps as
 * the skill allows.
 */
import { standsUp, type Standing } from './deck.js';
import { collisionTileIsBlocked, movementPositionAllowed, PLAYER_HITBOX_FOOT_OFFSET, positionCollides, terrainPlaneAtPosition } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type Vec2Fixed } from './state.js';

/** World ticks of pushing before anybody climbs, so that nobody does by accident. */
export const CLIMB_PUSH_TICKS = 10;
/** One second for each step of the wall. */
export const CLIMB_TICKS_PER_STEP = 20;
export const climbTicks = (fromLevel: number, toLevel: number): number => Math.abs(fromLevel - toLevel) * CLIMB_TICKS_PER_STEP;

export type ClimbDirection = 'up' | 'down' | 'left' | 'right';
const AHEAD: Readonly<Record<ClimbDirection, readonly [number, number]>> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
/** One tile that way. */
export const climbAhead = (direction: ClimbDirection): readonly [number, number] => AHEAD[direction];
export const isClimbDirection = (direction: string): direction is ClimbDirection => Object.hasOwn(AHEAD, direction);
/** Whoever climbs looks at the wall. */
export const climbFacing = (direction: ClimbDirection): ClimbDirection => ({ up: 'down', down: 'up', left: 'right', right: 'left' } as const)[direction];

/** What a push over an edge does now: `go` over it, `wait` before it, or nothing because the last piece of work is not done. `edge` is the action of whoever waits. */
export function climbPush(action: { readonly actionKind: string; readonly actionStartedTick: bigint }, tick: bigint): 'go' | 'wait' | 'busy' {
  const long = tick >= action.actionStartedTick + BigInt(CLIMB_PUSH_TICKS);
  return action.actionKind === 'edge' ? long ? 'go' : 'wait' : long ? 'wait' : 'busy';
}

/** How far a place to stand may lie from the edge: the ledge below may be narrow, or the wall may bend. */
const LANDING_REACH = 2 * TILE_SIZE_FIXED, LANDING_STEP = 2 * FIXED_UNITS_PER_PIXEL;
/** The tile somebody stands on. */
export const climbTile = ({ x, y }: Vec2Fixed): readonly [number, number] => [Math.floor(x / TILE_SIZE_FIXED), Math.floor((y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED)];

/** Rooms and caves use heights for their walls: nobody climbs those. */
const hasHills = (map: CollisionMap): boolean => map.fixedTerrainPlane === undefined && map.elevations !== undefined && map.terrainTransitions !== undefined;

/** Where somebody who pushes over an edge comes to stand below, or null where they stay. */
export function findClimbDownLanding(from: Standing, direction: string, map: CollisionMap): Vec2Fixed | null {
  if (!isClimbDirection(direction) || !hasHills(map) || standsUp(from, from.deck, map)) return null;
  const [dx, dy] = AHEAD[direction], level = terrainPlaneAtPosition(from, map), [startX, startY] = climbTile(from);
  let lowest = level;
  for (let far = LANDING_STEP; far <= LANDING_REACH; far += LANDING_STEP) {
    const at = { x: from.x + dx * far, y: from.y + dy * far }, [tileX, tileY] = climbTile(at);
    if (tileX === startX && tileY === startY) continue;
    const below = terrainPlaneAtPosition(at, map);
    // The edge is right ahead, and behind it goes only down: nobody hops over a ditch, over water or over a wall.
    if (below >= level || below > lowest || collisionTileIsBlocked(map, tileX, tileY)) return null;
    lowest = below;
    if (!positionCollides(at, map) && movementPositionAllowed(at, at, map)) return at;
  }
  return null;
}

/** Where somebody who pushes against a wall comes to stand on top of it. `steps` is asked only before a wall: the most it may be high. */
export function findClimbUpLanding(from: Standing, direction: string, map: CollisionMap, steps: () => number): Vec2Fixed | null {
  if (!isClimbDirection(direction) || !hasHills(map) || standsUp(from, from.deck, map)) return null;
  const [dx, dy] = AHEAD[direction], level = terrainPlaneAtPosition(from, map), [startX, startY] = climbTile(from);
  let top: number | null = null;
  for (let far = LANDING_STEP; far <= LANDING_REACH; far += LANDING_STEP) {
    const at = { x: from.x + dx * far, y: from.y + dy * far }, [tileX, tileY] = climbTile(at);
    if (tileX === startX && tileY === startY) continue;
    const above = terrainPlaneAtPosition(at, map);
    // One wall at a time, and the hill has to be wide enough to stand on.
    if (above <= level || (top !== null && above !== top) || collisionTileIsBlocked(map, tileX, tileY)) return null;
    if (top === null && above - level > steps()) return null;
    top = above;
    if (!positionCollides(at, map) && movementPositionAllowed(at, at, map)) return at;
  }
  return null;
}

export interface ClimbPose { readonly x: number; readonly footY: number; /** Height, in steps, with every part of a step. */ readonly level: number; readonly facing: ClimbDirection; readonly progress: number }
/** The part of the way in which one gets over the edge. */
const OVER = .15;
/** Where a climber is on the way, up or down: over the edge first, then along the wall. Null when the way is no climb or is done. */
export function climbPose(from: Vec2Fixed & { readonly level: number }, to: Vec2Fixed & { readonly level: number }, untilTick: number, tick: number): ClimbPose | null {
  const ticks = climbTicks(from.level, to.level);
  if (ticks === 0 || tick > untilTick) return null;
  const progress = Math.max(0, Math.min(1, 1 - (untilTick - tick) / ticks)), down = from.level > to.level;
  const [high, low] = down ? [from, to] : [to, from], gone = down ? progress : 1 - progress;
  const over = Math.min(1, gone / OVER), sunk = Math.max(0, (gone - OVER / 2) / (1 - OVER / 2));
  const dx = low.x - high.x, dy = low.y - high.y, towards: ClimbDirection = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up';
  return { x: high.x + dx * over, footY: high.y + dy * over, level: high.level + (low.level - high.level) * sunk, facing: climbFacing(towards), progress };
}
