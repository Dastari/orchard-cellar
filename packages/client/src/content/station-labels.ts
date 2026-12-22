import type { ContentRegistry } from '@orchard/sim';
import type { WorldPlaceable } from '@orchard/world-bindings/types';
import { cachedProcessorRuntime } from './processor-timing.js';

const REACH_TILES = 3;

/** The furnace, press or barrel a player with Workshop Eye reads in passing: the nearest one within three tiles.
 * Pointing at a station tells everybody; this tells it without pointing, also on a phone. */
export function nearestStation(input: {
  readonly registry: ContentRegistry; readonly spaceId: number; readonly rows: Iterable<WorldPlaceable>;
  /** Where the player stands, in tiles. */
  readonly x: number; readonly y: number;
}): WorldPlaceable | null {
  let nearest: WorldPlaceable | null = null, distance = REACH_TILES;
  for (const row of input.rows) {
    if (row.spaceId !== input.spaceId || row.carriedBy !== undefined) continue;
    const away = Math.hypot(row.tileX + 0.5 - input.x, row.tileY + 0.5 - input.y);
    if (away >= distance || cachedProcessorRuntime(input.registry, row) === null) continue;
    nearest = row; distance = away;
  }
  return nearest;
}

export function stationLine(name: string, labels: { readonly status: string; readonly time: string }): string {
  return [name, labels.status, labels.time].filter(Boolean).join(' · ');
}
