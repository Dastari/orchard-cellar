/** What a plot on the island keeps its distance from, beside the houses and bridges of the map: doors, landings and the written places of plants, ore and camps. */
import type { ContentRegistry } from './content/registry.js';
import type { IslandTile } from './farm-land-plots.js';
import { activeHearthEncounterDefinitions } from './hearth-encounters.js';
import { activeHearthResourceSites } from './hearth-resource-sites.js';
import { TOPSIDE_SPACE_ID } from './spaces.js';
import { wildPlantSites } from './wild-plants.js';

export interface FarmPortal { readonly kind?: string; readonly fromSpace: number; readonly fromTileX: number; readonly fromTileY: number; readonly toSpace?: number; readonly toTileX?: number; readonly toTileY?: number }

export function farmKeepsOff(registry: ContentRegistry, portals: Iterable<FarmPortal>): readonly IslandTile[] {
  const tiles: IslandTile[] = [];
  for (const { kind, fromSpace, fromTileX, fromTileY, toSpace, toTileX, toTileY } of portals) {
    // Other farms are asked for as plots.
    if (kind?.startsWith('homestead_')) continue;
    if (fromSpace === TOPSIDE_SPACE_ID) tiles.push({ tileX: fromTileX, tileY: fromTileY });
    if (toSpace === TOPSIDE_SPACE_ID && toTileX !== undefined && toTileY !== undefined) tiles.push({ tileX: toTileX, tileY: toTileY });
  }
  for (const list of [wildPlantSites(registry), activeHearthResourceSites(registry), activeHearthEncounterDefinitions(registry)]) for (const { tileX, tileY } of list) tiles.push({ tileX, tileY });
  return tiles;
}
