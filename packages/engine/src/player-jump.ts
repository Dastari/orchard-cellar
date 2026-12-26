import { climbPose, CLIMB_TICKS_PER_STEP, isClimbDirection, type ClimbPose } from '@orchard/sim/climb';
import { slipHeight } from '@orchard/sim/climbing-strength';
import { horseJumpPose, type HorseJumpPose } from './overworld-art.js';
import type { TerrainArray } from './terrain-array.js';
import { terrainContactWorldYForPlayer, terrainElevationAtWorldFoot, terrainVisualProjectionRowsPerLevel } from './terrain-sampling.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_PIXELS } from '@orchard/sim/state';

interface Way { readonly fromX: number; readonly fromY: number; readonly untilTick: bigint; /** It began up on a deck. */ readonly fromDeck?: boolean }
/** `lift`: how many pixels further up than on level 0 somebody is drawn who hangs on a wall. */
export interface PlayerClimb extends Pick<ClimbPose, 'level' | 'facing'> { readonly lift: number }
export type PlayerJump = HorseJumpPose & { readonly climb?: PlayerClimb };

/** Where the way ends, and since when and which way they are on it. */
interface End { readonly x: number; readonly y: number; readonly facing?: string; readonly actionStartedTick?: bigint; readonly deck?: boolean }
/** Somebody in the air or on a wall. Between two heights one climbs, everything else is a leap in an arc. A long way that ends where it began
 * is the climb of somebody whose strength does not last: up a part of the wall and back. */
export function playerJumpPose(terrain: TerrainArray, way: Way | undefined, to: End, renderTick: number, /** The ground with the decks laid on it. */ upper: TerrainArray = terrain): PlayerJump | null {
  if (way === undefined) return null;
  const level = (x: number, y: number, deck: boolean | undefined): number => terrainElevationAtWorldFoot(deck === true ? upper : terrain, x / FIXED_UNITS_PER_PIXEL, terrainContactWorldYForPlayer(y / FIXED_UNITS_PER_PIXEL));
  const from = { x: way.fromX, y: way.fromY, level: level(way.fromX, way.fromY, way.fromDeck) }, end = { x: to.x, y: to.y, level: level(to.x, to.y, to.deck) };
  const { facing, actionStartedTick } = to, rows = terrainVisualProjectionRowsPerLevel(terrain) * TILE_SIZE_PIXELS;
  if (way.fromX === to.x && way.fromY === to.y && facing !== undefined && isClimbDirection(facing) && actionStartedTick !== undefined && climbsStill(way, actionStartedTick, way.untilTick)) {
    const up = slipHeight(Number(actionStartedTick), Number(way.untilTick), renderTick), level = from.level + (up ?? 0);
    return up === null ? null : { x: to.x, y: to.y, footY: to.y, progress: 0, climb: { level, facing, lift: level * rows } };
  }
  if (from.level === end.level) return horseJumpPose(way.fromX, way.fromY, to.x, to.y, way.untilTick, renderTick);
  const pose = climbPose(from, end, Number(way.untilTick), renderTick);
  return pose === null ? null : { x: pose.x, y: pose.footY, footY: pose.footY, progress: pose.progress,
    climb: { level: pose.level, facing: pose.facing, lift: pose.level * rows } };
}

/** Is this way so long that the keys do nothing meanwhile? A leap is over before anybody notices. */
export const climbsStill = (way: Pick<Way, 'untilTick'> | undefined, startedTick: bigint, tick: bigint): boolean =>
  way !== undefined && tick <= way.untilTick && way.untilTick >= startedTick + BigInt(CLIMB_TICKS_PER_STEP);
