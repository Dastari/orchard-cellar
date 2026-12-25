import { TOPSIDE_SPACE_ID } from '@orchard/sim';
import { SPYGLASS, spyglassCentre } from '@orchard/sim/spyglass';
import {
  buildTopsideDynamicQueries, buildTopsideStaticQueries, chunkBoundsForTileBounds, fixedBoundsForTileBounds,
  outsideCenterDeadband, topsideTileBoundsForRadius, type TopsideWindowBounds,
} from './topside-fog-subscriptions.js';

/**
 * The one extra piece of the world that somebody who looks through a spyglass asks for (wiki Roadmap/Instruments). It
 * exists only while the world's own row says that they look, and it stands beside the usual window round the player.
 */
/** How far a ship may carry the looker before the window follows, in tiles. */
export const SPYGLASS_DEADBAND_TILES = 2;
/** Moving things: the round, the deadband and two tiles for what is wider than its feet. */
export const SPYGLASS_DYNAMIC_RADIUS_TILES = SPYGLASS.radius + SPYGLASS_DEADBAND_TILES + 2;
/** Fixed things reach further from the tile that they stand on. */
export const SPYGLASS_STATIC_RADIUS_TILES = SPYGLASS.radius + SPYGLASS_DEADBAND_TILES + 6;

/** The tile in the middle of the round, kept so far from the edge of the map that the whole round has land or sea. */
export function spyglassViewTile(tileX: number, tileY: number, way: number, worldSizeTiles: number): readonly [number, number] {
  const centre = spyglassCentre(tileX, tileY, way), low = SPYGLASS.radius + 2, high = Math.max(low, worldSizeTiles - 1 - low);
  return [Math.max(low, Math.min(high, centre.tileX)), Math.max(low, Math.min(high, centre.tileY))];
}

export function spyglassWindowBounds(centerX: number, centerY: number, radius: number, worldSizeTiles: number): TopsideWindowBounds {
  const tileBounds = topsideTileBoundsForRadius(centerX, centerY, radius, worldSizeTiles);
  return { centerX, centerY, tileBounds, chunkBounds: chunkBoundsForTileBounds(tileBounds, worldSizeTiles), fixedBounds: fixedBoundsForTileBounds(tileBounds) };
}
export function spyglassQueries(centre: readonly [number, number], worldSizeTiles: number, spaceId = TOPSIDE_SPACE_ID) {
  const moving = buildTopsideDynamicQueries(spyglassWindowBounds(...centre, SPYGLASS_DYNAMIC_RADIUS_TILES, worldSizeTiles), [], spaceId, true);
  const fixed = buildTopsideStaticQueries(spyglassWindowBounds(...centre, SPYGLASS_STATIC_RADIUS_TILES, worldSizeTiles), worldSizeTiles, spaceId);
  return [...moving.core, ...moving.auxiliary, ...fixed.core, ...fixed.auxiliary];
}

interface Handle { isActive(): boolean; unsubscribe(): void }
/** Asks for the queries; `applied` runs when the rows are there. */
export type SpyglassSubscribe = (queries: ReturnType<typeof spyglassQueries>, applied: () => void, failed: () => void) => Handle;

/** Holds at most two windows: the one that is shown and the one that is on its way. */
export class SpyglassWindow {
  private shown: Handle | null = null;
  private pending: Handle | null = null;
  private centre: readonly [number, number] | null = null;
  private turn = 0;
  constructor(private readonly subscribe: SpyglassSubscribe) {}

  /** The tile that one looks at, or null when nobody looks. Follows the last wish: a window on its way is given up. */
  follow(centre: readonly [number, number] | null, worldSizeTiles: number, spaceId = TOPSIDE_SPACE_ID): void {
    if (centre === null) { this.clear(); return; }
    if (this.centre !== null && !outsideCenterDeadband(this.centre, centre[0], centre[1], SPYGLASS_DEADBAND_TILES)) return;
    this.centre = centre;
    const turn = ++this.turn;
    this.drop(this.pending); this.pending = null;
    let next: Handle | null = null;
    next = this.subscribe(spyglassQueries(centre, worldSizeTiles, spaceId), () => {
      if (turn !== this.turn) { this.drop(next); return; }
      // The new piece is there before the old one goes, so nothing blinks where the two overlap.
      const old = this.shown;
      this.shown = next; this.pending = null;
      this.drop(old);
    }, () => {
      // Without its window the glass shows bare land. That must never cost the player the world round them.
      // It is not asked for again until the look goes somewhere else.
      if (turn === this.turn) this.pending = null;
    });
    if (turn === this.turn && this.shown !== next) this.pending = next;
  }
  clear(): void {
    this.turn += 1; this.centre = null;
    this.drop(this.shown); this.drop(this.pending);
    this.shown = null; this.pending = null;
  }
  /** The connection is gone, and with it every window. */
  forget(): void { this.turn += 1; this.centre = null; this.shown = null; this.pending = null; }
  get active(): boolean { return this.centre !== null; }

  private drop(handle: Handle | null): void { if (handle?.isActive()) handle.unsubscribe(); }
}
