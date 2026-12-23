import type { ContentRegistry } from '@orchard/sim';
import type { WorldPlaceable } from '@orchard/world-bindings/types';
import { cachedProcessorRuntime } from './processor-timing.js';

const REACH_TILES = 3;

/** How far somebody at `player` is from the middle of a tile, in tiles. */
export const tilesAway = (tile: { readonly tileX: number; readonly tileY: number }, player: { readonly x: number; readonly y: number }): number =>
  Math.hypot(tile.tileX + 0.5 - player.x, tile.tileY + 0.5 - player.y);

/** The one rule for everything that is read or used in passing: of what is within reach, the nearest.
 * `away` leaves something out by saying null. */
export function nearestInReach<T>(rows: Iterable<T>, away: (row: T) => number | null, reach = REACH_TILES): T | null {
  let nearest: T | null = null, distance = reach;
  for (const row of rows) {
    const here = away(row);
    if (here !== null && here < distance) { nearest = row; distance = here; }
  }
  return nearest;
}

/** The furnace, press or barrel a player with Workshop Eye reads in passing: the nearest one within three tiles.
 * Pointing at a station tells everybody; this tells it without pointing, also on a phone. */
export function nearestStation(input: {
  readonly registry: ContentRegistry; readonly spaceId: number; readonly rows: Iterable<WorldPlaceable>;
  /** Where the player stands, in tiles. */
  readonly x: number; readonly y: number;
}): WorldPlaceable | null {
  return nearestInReach(input.rows, (row) => {
    if (row.spaceId !== input.spaceId || row.carriedBy !== undefined) return null;
    const away = tilesAway(row, input);
    return away >= REACH_TILES || cachedProcessorRuntime(input.registry, row) === null ? null : away;
  });
}

export function stationLine(name: string, labels: { readonly status: string; readonly time: string }): string {
  return [name, labels.status, labels.time].filter(Boolean).join(' · ');
}
