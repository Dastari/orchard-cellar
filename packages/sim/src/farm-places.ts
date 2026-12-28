/** What a plot on the island keeps its distance from, beside the houses and bridges of the map: doors, landings and the written places of plants, ore and camps. */
import type { ContentRegistry } from './content/registry.js';
import type { IslandTile } from './farm-land-plots.js';
import { activeHearthEncounterDefinitions } from './hearth-encounters.js';
import { activeHearthResourceSites } from './hearth-resource-sites.js';
import { TOPSIDE_SPACE_ID } from './spaces.js';
import { isScattered, wildPlantSites } from './wild-plants.js';

export interface FarmPortal { readonly kind?: string; readonly fromSpace: number; readonly fromTileX: number; readonly fromTileY: number; readonly toSpace?: number; readonly toTileX?: number; readonly toTileY?: number }

function doorTiles(portals: Iterable<FarmPortal>): IslandTile[] {
  const tiles: IslandTile[] = [];
  for (const { kind, fromSpace, fromTileX, fromTileY, toSpace, toTileX, toTileY } of portals) {
    // Other farms are asked for as plots.
    if (kind?.startsWith('homestead_')) continue;
    if (fromSpace === TOPSIDE_SPACE_ID) tiles.push({ tileX: fromTileX, tileY: fromTileY });
    if (toSpace === TOPSIDE_SPACE_ID && toTileX !== undefined && toTileY !== undefined) tiles.push({ tileX: toTileX, tileY: toTileY });
  }
  return tiles;
}
const written = (lists: readonly Iterable<IslandTile>[]): IslandTile[] => lists.flatMap(list => [...list].map(({ tileX, tileY }) => ({ tileX, tileY })));

/** The plants that keep their place. */
const keptPlants = (registry: ContentRegistry) => wildPlantSites(registry).filter(({ definition }) => !isScattered(definition));

export function farmKeepsOff(registry: ContentRegistry, portals: Iterable<FarmPortal>): readonly IslandTile[] {
  return [...doorTiles(portals), ...written([keptPlants(registry), activeHearthResourceSites(registry), activeHearthEncounterDefinitions(registry)])];
}

/** A camp for the night keeps three tiles from doors and from the places of foes. Of a plant or an ore it only leaves the tile
 * free, also while there is nothing to pick: the plants round the first camp would close the whole meadow otherwise (BUG-297). */
export function campKeepsOff(registry: ContentRegistry, portals: Iterable<FarmPortal>): { readonly doors: readonly IslandTile[]; readonly plants: readonly IslandTile[] } {
  return { doors: [...doorTiles(portals), ...written([activeHearthEncounterDefinitions(registry)])], plants: written([keptPlants(registry), activeHearthResourceSites(registry)]) };
}
