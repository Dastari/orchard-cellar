import type { ContentRegistry } from './content/registry.js';
import { placeAreas, placeContains, type PlaceArea } from './content/place-definition.js';
import { activeNewPlayerLoadout } from './new-player-loadout.js';
import { TILE_SIZE_FIXED } from './state.js';

type Open = (tileX: number, tileY: number) => boolean;
/** The place where a new character steps into the world: the `start` of the new-player loadout. Null when the content names none. */
export function newPlayerStart(registry: Pick<ContentRegistry, 'loadouts' | 'places' | 'spaces'>): PlaceArea | null {
  const start = activeNewPlayerLoadout(registry)?.start;
  return start === undefined ? null : placeAreas(registry)(start) ?? null;
}
/**
 * A tile of the place that is open and leads away from it. Characters share the ground of the place in turn, `turn` counts
 * them, so it never fills up. Null when nothing there is open: then the old search takes over.
 */
export function startTileIn(place: PlaceArea, open: Open, turn: number, taken: ReadonlySet<string> = new Set()): { readonly tileX: number; readonly tileY: number } | null {
  const middleX = Math.floor(place.x / TILE_SIZE_FIXED), middleY = Math.floor(place.y / TILE_SIZE_FIXED), reach = Math.ceil(place.radiusFixed / TILE_SIZE_FIXED);
  const tiles: { readonly tileX: number; readonly tileY: number }[] = [];
  for (let tileY = middleY - reach; tileY <= middleY + reach; tileY += 1) for (let tileX = middleX - reach; tileX <= middleX + reach; tileX += 1) {
    if (taken.has(`${tileX},${tileY}`) || !placeContains(place, { spaceId: place.spaceId, x: (tileX + 0.5) * TILE_SIZE_FIXED, y: (tileY + 0.5) * TILE_SIZE_FIXED })) continue;
    if (open(tileX, tileY)) tiles.push({ tileX, tileY });
  }
  return tiles[turn % Math.max(1, tiles.length)] ?? null;
}
