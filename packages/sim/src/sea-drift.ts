import { statelessRoll } from './checks.js';
import { along, type Sailing } from './sailing.js';
import { TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';

/**
 * What drifts on the open sea (wiki Roadmap/The Crossing North). A ship that sails new water may see a crate, a barrel or a chest ahead, and now and then a
 * wreck. Whoever sails over goods has them hauled aboard. A wreck is worked from a ship that lies beside it with its sails down. Nothing here asks for a key.
 * Rough water washes up more and better things: the danger is what pays.
 */
export type DriftKind = 'crate' | 'barrel' | 'chest' | 'wreck';
export const DRIFT_KINDS: readonly DriftKind[] = ['crate', 'barrel', 'chest', 'wreck'];
/** Authority ticks (20 a second): how long goods float, how long a wreck stays, and how long the crew needs for one dive. */
export const GOODS_LAST = 20n * 60n * 4n, WRECK_LASTS = 20n * 60n * 14n, DIVE_TICKS = 20n * 6n;
/** Things on one sea at once. */
export const DRIFT_MOST = 24;
/** Dives until a wreck is empty. */
export const WRECK_DIVES = 4;
const REACH = 1.1, WRECK_REACH = 3.2;

/** Out of a thousand new squares of water (8 by 8 tiles), so many have something in them, on a calm sea and in the highest waves. A sloop crosses about one a second. */
const CALM = 14, HIGH = 46;
export function driftKind(seed: readonly (string | number | bigint)[], swell: number): DriftKind | null {
  if (statelessRoll([...seed, 'drift.any'], 1_000) >= CALM + Math.trunc((HIGH - CALM) * swell / 1_000)) return null;
  const roll = statelessRoll([...seed, 'drift.kind'], 100), wreck = 6 + Math.trunc(swell / 125), chest = wreck + 12 + Math.trunc(swell / 80);
  return roll < wreck ? 'wreck' : roll < chest ? 'chest' : roll < chest + 34 ? 'barrel' : 'crate';
}
/** Ahead of the ship and a little to one side: seen in time, never in the way. */
export function driftPlace(seed: readonly (string | number | bigint)[], ship: Pick<Sailing, 'x' | 'y' | 'heading'>): { readonly tileX: number; readonly tileY: number } {
  const far = (17 + statelessRoll([...seed, 'drift.far'], 9)) * TILE_SIZE_FIXED, side = (statelessRoll([...seed, 'drift.side'], 15) - 7) * TILE_SIZE_FIXED, ahead = along(ship.heading, far), beside = along(ship.heading + 16_384, side);
  return { tileX: Math.floor((ship.x + ahead.x + beside.x) / TILE_SIZE_FIXED), tileY: Math.floor((ship.y + ahead.y + beside.y) / TILE_SIZE_FIXED) };
}
/** Whether a hull of this beam, in pixels, has the thing within its reach. */
export function driftInReach(kind: string, ship: Vec2Fixed, beam: number, place: Vec2Fixed): boolean {
  const reach = (kind === 'wreck' ? WRECK_REACH : REACH) * TILE_SIZE_FIXED + beam * TILE_SIZE_FIXED / 32;
  return (ship.x - place.x) ** 2 + (ship.y - place.y) ** 2 <= reach * reach;
}
