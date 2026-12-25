import type { ContentRegistry } from './content/registry.js';
import { HEARTH_ISLANDS } from './hearth-archipelago.js';
import type { HearthEncounterDefinition } from './hearth-encounters.js';
import { TOPSIDE_SPACE_ID } from './spaces.js';
import { TILE_SIZE_FIXED } from './state.js';

/** Camps of enemies on a land beside the island (wiki: Architecture/Large Lands): where the beaten wake, and which camps are awake. */
type Tile = { readonly tileX: number; readonly tileY: number };

/** Where somebody knocked out in a space may wake, the nearest first. The island has its one arrival, a land its own list. */
export function knockoutPlaces(registry: Pick<ContentRegistry, 'spaces'>, spaceId: number, near?: Tile): readonly Tile[] {
  if (spaceId === TOPSIDE_SPACE_ID) return [HEARTH_ISLANDS.cinderwake.arrival];
  const land = [...registry.spaces.values()].find((space) => space.spaceId === spaceId && space.retired !== true);
  const places = (land?.knockoutPlaces ?? []).map(([tileX, tileY]) => ({ tileX, tileY }));
  if (near === undefined) return places;
  const far = (place: Tile) => (place.tileX - near.tileX) ** 2 + (place.tileY - near.tileY) ** 2;
  return places.sort((left, right) => far(left) - far(right));
}

/** How far around its ring a camp is awake, in tiles: well beyond what anybody sees or hears. */
export const LAND_CAMP_WAKE_TILES = 32;
/** A resting camp of a land looks this seldom whether it may stand up or fill up again, in ticks; a tenth of them at a time. */
export const LAND_CAMP_REST_TICKS = 200n;

/** Whether a camp of a land has anything to do on this tick. A land may have a hundred camps, and most have nobody near. */
export function landCampDue(definition: Pick<HearthEncounterDefinition, 'tileX' | 'tileY' | 'radiusTiles' | 'runtimeIndex'>, players: readonly { readonly x: number; readonly y: number }[],
  camp: { readonly activated: boolean; readonly phase: string } | null, tick: bigint): boolean {
  if (camp !== null && (camp.activated || camp.phase === 'returning')) return true;
  if (tick % LAND_CAMP_REST_TICKS === BigInt(definition.runtimeIndex % 10) * 20n) return true;
  const reach = (definition.radiusTiles + LAND_CAMP_WAKE_TILES) * TILE_SIZE_FIXED;
  return camp !== null && players.some(({ x, y }) => Math.abs(x - (definition.tileX + .5) * TILE_SIZE_FIXED) <= reach && Math.abs(y - (definition.tileY + .5) * TILE_SIZE_FIXED) <= reach);
}
