import type { SpaceDefinition } from '@orchard/sim';
import {
  HOMESTEAD_TENT_TILE, TOPSIDE_SPACE_ID, homesteadBlocksPortal, homesteadMarkerPlacementTiles, isFarmLand,
  type HomesteadPortalEndpoint,
} from '@orchard/sim/spaces';

export interface HomesteadPresentationRow {
  readonly spaceId: number;
  readonly overworldTileX: number;
  readonly overworldTileY: number;
  readonly sizeTier?: number;
}

export interface HomesteadTentPresentationTarget {
  readonly spaceId: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly interior: boolean;
}

/** An active homestead always owns one interior tent. Its presentation must
 * not disappear when overlapping self/region subscriptions temporarily remove
 * the backing homestead row from the client's shared cache. */
export function homesteadTentPresentationTargets(
  activeSpace: Pick<SpaceDefinition, 'spaceId' | 'generator' | 'homesteadTent'>,
  homesteads: Iterable<HomesteadPresentationRow>,
): readonly HomesteadTentPresentationTarget[] {
  if (activeSpace.generator === 'homestead') {
    return [{
      spaceId: activeSpace.spaceId,
      ...activeSpace.homesteadTent ?? HOMESTEAD_TENT_TILE,
      interior: true,
    }];
  }
  if (activeSpace.spaceId !== TOPSIDE_SPACE_ID) return [];
  // A farm on the land of the island has a plot there and no tent (`farm-plot-picture.ts`).
  return [...homesteads].filter(home => !isFarmLand(home)).map((home) => ({
    spaceId: home.spaceId,
    tileX: home.overworldTileX,
    tileY: home.overworldTileY,
    interior: false,
  }));
}

type Tile = { readonly tileX: number; readonly tileY: number };

/** Check subscribed thresholds while aiming. Authority also checks remote one-way arrivals. */
export function homesteadPreviewBlocked(
  snapshot: {
    readonly portals: Iterable<HomesteadPortalEndpoint>;
    readonly homesteads: Iterable<HomesteadPresentationRow>;
  },
  anchor: Tile,
  tileBlocked: (tile: Tile) => boolean,
): boolean {
  const tiles = homesteadMarkerPlacementTiles(anchor.tileX, anchor.tileY);
  if (tiles.some(tileBlocked) || homesteadBlocksPortal(snapshot.portals, tiles, anchor.tileX, anchor.tileY)) return true;
  for (const home of snapshot.homesteads) {
    if (Math.abs(home.overworldTileX - anchor.tileX) <= 4
      && Math.abs(home.overworldTileY - anchor.tileY) <= 4) return true;
  }
  return false;
}
