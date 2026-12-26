/** A pebble that draws a watcher away. Design: wiki `Roadmap/Stealth and Thievery/Noise and Force`, section 2.
 *
 * It flies in a straight line and clacks where it lands, or where a wall stops it. Whoever hears it goes and looks, the first time.
 * What a thing is worth as a lure stands in the content of the item; here is how it flies and how often watchers fall for it. */
import type { ItemLure } from './content/definitions.js';
import { collisionOnLevel, standsUp, type Standing } from './deck.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { firstProjectileBlock, groundContact } from './ranged.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type Vec2Fixed } from './state.js';

/** It lands this far before a wall that stops it. */
const BEFORE_A_WALL = 4 * FIXED_UNITS_PER_PIXEL;
/** Where it lands for somebody who aims there: never nearer or farther than it can be thrown, and before a wall. Null when a wall is right in the way. */
export function lureLanding(from: Standing, aim: Vec2Fixed, lure: Pick<ItemLure, 'nearestTiles' | 'farthestTiles'>, map: CollisionMap): Vec2Fixed | null {
  const dx = aim.x - from.x, dy = aim.y - from.y, wanted = Math.hypot(dx, dy);
  if (wanted < 1) return null;
  const far = Math.max(lure.nearestTiles, Math.min(lure.farthestTiles, wanted / TILE_SIZE_FIXED)) * TILE_SIZE_FIXED;
  const place = (length: number): Vec2Fixed => ({ x: Math.round(from.x + dx / wanted * length), y: Math.round(from.y + dy / wanted * length) });
  const block = firstProjectileBlock(groundContact(from), groundContact(place(far)), collisionOnLevel(map, standsUp(from, from.deck, map)));
  if (block === null) return place(far);
  const until = block.fraction * far - BEFORE_A_WALL;
  return until < TILE_SIZE_FIXED ? null : place(until);
}
/** A short toss takes a third of a second, the farthest a little more than half. */
export const lureFlightTicks = (from: Vec2Fixed, to: Vec2Fixed): number => 5 + Math.round(Math.hypot(to.x - from.x, to.y - from.y) / TILE_SIZE_FIXED);

/** Watchers remember a throw for a minute, and think of the same spot up to four tiles round it. */
export const LURE_REMEMBERED_TICKS = 60 * AUTHORITY_HZ;
export const LURE_SAME_SPOT_TILES = 4;
/** What a throw is to those who hear it: 1 they go and look, 2 they only turn the head, 3 they look where it came from. */
export type LureTurn = 1 | 2 | 3;
interface Landed extends Vec2Fixed { readonly landsTick: bigint }
export function lureTurn(place: Vec2Fixed, tick: bigint, earlier: Iterable<Landed>): LureTurn {
  let before = 0;
  for (const one of earlier) if (one.landsTick < tick && one.landsTick + BigInt(LURE_REMEMBERED_TICKS) > tick
    && Math.hypot(one.x - place.x, one.y - place.y) <= LURE_SAME_SPOT_TILES * TILE_SIZE_FIXED) before += 1;
  return before === 0 ? 1 : before === 1 ? 2 : 3;
}
/** Where a watcher looks who hears it: at the place itself, or only a step that way without leaving its own. */
export function lureDraws(watcher: Vec2Fixed, noise: Vec2Fixed & { readonly turn: LureTurn; readonly fromX: number; readonly fromY: number }): Vec2Fixed {
  if (noise.turn === 1) return { x: noise.x, y: noise.y };
  const to = noise.turn === 2 ? noise : { x: noise.fromX, y: noise.fromY }, away = Math.hypot(to.x - watcher.x, to.y - watcher.y);
  return away <= TILE_SIZE_FIXED ? { x: to.x, y: to.y } : { x: Math.round(watcher.x + (to.x - watcher.x) / away * TILE_SIZE_FIXED), y: Math.round(watcher.y + (to.y - watcher.y) / away * TILE_SIZE_FIXED) };
}
