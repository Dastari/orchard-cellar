import type { ChunkWindowMapRecords, TopsideMapRecords } from '@orchard/engine/chunk-map-records';
import { createTerrainCutawayMask, drawWithTerrainCutaway, terrainCutawayOverlapsRect, TERRAIN_CUTAWAY_FOOT_OFFSET_Y, type TerrainCutawayFocus, type TerrainCutawayMask } from '@orchard/engine/terrain-cutaway';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { FARM_PLOT, farmPlotOver, type FarmPlotPlace } from '@orchard/sim/farm-land-plots';
import { farmFeetTile, farmPlotOfMarker, farmPlotTiles } from '@orchard/sim/farm-site';
import { FARM_SPACE_FIRST_TILE, homesteadPortalName, isFarmLand } from '@orchard/sim/spaces';
import type { Vec2Fixed } from '@orchard/sim';

/**
 * Farms on the land of the island as one sees them out there (wiki: Roadmap/Farms From the Land): a plot of 5 x 5 tiles that everybody walks and sails over.
 * What stands on the farm is drawn small and lies under everybody's feet, and one goes in with E.
 */
export interface FarmPlotHome { readonly spaceId: number; readonly sizeTier: number; readonly overworldTileX: number; readonly overworldTileY: number; readonly homeTileX: number; readonly homeTileY: number }
export interface FarmPlotTarget {
  readonly spaceId: number;
  readonly plot: FarmPlotPlace;
  /** The door of the house on the land of the farm, in farm tiles. */
  readonly house: { readonly x: number; readonly y: number };
}
export function farmPlotTargets(homes: Iterable<FarmPlotHome>): readonly FarmPlotTarget[] {
  return [...homes].filter(isFarmLand).map(home => ({
    spaceId: home.spaceId, plot: farmPlotOfMarker(home), house: { x: home.homeTileX - FARM_SPACE_FIRST_TILE, y: home.homeTileY - FARM_SPACE_FIRST_TILE },
  }));
}

/** `tileX:tileY` of all tiles that lie under a plot. */
export function farmPlotGround(plots: readonly FarmPlotPlace[], ground: ReadonlySet<string>): ReadonlySet<string> {
  return plots.length === 0 ? ground : new Set([...ground, ...plots.flatMap(farmPlotTiles).map(({ tileX, tileY }) => `${tileX}:${tileY}`)]);
}

const cleared = new WeakMap<TopsideMapRecords, { readonly key: string; readonly records: TopsideMapRecords }>();
/** The map without what stands on a plot: it is on the farm now, and small. Kept for as long as the map and the plots stay the same. */
export function clearFarmPlots(records: TopsideMapRecords | null, plots: readonly FarmPlotPlace[]): TopsideMapRecords | null {
  if (records === null || plots.length === 0) return records;
  const key = plots.map(({ tileX, tileY }) => `${tileX},${tileY}`).join(';'), known = cleared.get(records);
  if (known?.key === key) return known.records;
  const keep = <T extends { readonly tileX: number; readonly tileY: number }>(list: readonly T[]): readonly T[] => { const left = list.filter(({ tileX, tileY }) => farmPlotOver(plots, tileX, tileY) === null); return left.length === list.length ? list : left; };
  const { decorations } = records as Partial<ChunkWindowMapRecords>;
  const next = { ...records, objects: keep(records.objects), landmarks: keep(records.landmarks), ...(decorations === undefined ? {} : { decorations: keep(decorations) }) };
  cleared.set(records, { key, records: next });
  return next;
}

/** The farm under somebody's feet. */
export const farmUnder = (homes: Iterable<FarmPlotHome>, position: Vec2Fixed): FarmPlotTarget | null => {
  const { tileX, tileY } = farmFeetTile(position);
  return farmPlotTargets(homes).find(({ plot }) => farmPlotOver([plot], tileX, tileY) !== null) ?? null;
};

/** The two doors that the world keeps for a farm on the land. Only its own creatures use them: people press E on the plot and walk out over the line. */
export function farmLandDoor(portal: { readonly kind: string; readonly fromSpace: number; readonly toSpace: number }, homes: { get(spaceId: number): { readonly sizeTier: number } | undefined }): boolean {
  const space = homesteadPortalName(portal.kind) !== null ? portal.toSpace : portal.kind.startsWith('homestead_exit:') ? portal.fromSpace : null, home = space === null ? undefined : homes.get(space);
  return home !== undefined && isFarmLand(home);
}

const TILE = 16;
/**
 * A tree that stands in front of a plot would hide the small farm behind it, so its crown gets the see-through dots there, as it does for a player who walks
 * behind it. Changes the sorted queue in place, before it is drawn; `player` is where the player stands, whose own opening goes first.
 */
export function openFarmPlotCover(items: readonly WorldDepthItem[], plots: readonly FarmPlotPlace[], projectionAt: (worldX: number, worldY: number) => number,
  player: { readonly x: number; readonly y: number }, { context, cameraX, cameraY, scale }: { readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number }): number {
  let opened = 0;
  for (const plot of plots) {
    const left = plot.tileX * TILE, right = left + FARM_PLOT * TILE;
    let top = Infinity, bottom = -Infinity;
    for (const { tileX, tileY } of farmPlotTiles(plot)) {
      const lift = projectionAt(tileX * TILE + 8, (tileY + 1) * TILE - .001);
      top = Math.min(top, tileY * TILE - lift); bottom = Math.max(bottom, (tileY + 1) * TILE - lift);
    }
    if ((right - cameraX) * scale < 0 || (bottom - cameraY) * scale < 0 || (left - cameraX) * scale > context.canvas.width || (top - cameraY) * scale > context.canvas.height) continue;
    const radiusX = (right - left) * .6, radiusY = (bottom - top) * .6, middleY = (top + bottom) / 2;
    const focus: TerrainCutawayFocus = { worldX: (left + right) / 2, projectedFootY: middleY + TERRAIN_CUTAWAY_FOOT_OFFSET_Y, radiusX, radiusY, depth: { footY: bottom, tie: 'farm-plot' } };
    const inside = terrainCutawayOverlapsRect(focus, { left: player.x, right: player.x, top: player.y, bottom: player.y });
    let mask: TerrainCutawayMask | undefined;
    for (const item of items) {
      if (item.cover === undefined || item.place === undefined || item.footY <= top || item.place.x < left - 3 * TILE || item.place.x > right + 3 * TILE) continue;
      const cover = item.cover();
      if (cover === undefined) continue;
      // A finished picture of many trees says its place as it is drawn, and opens only the pieces that touch the plot.
      const painted = 'opaque' in cover ? cover : null;
      const over = 'opaque' in cover ? cover : { left: cover.left, top: cover.top - item.place.projection, right: cover.left + cover.frame.width * cover.scale, bottom: cover.top - item.place.projection + cover.frame.height * cover.scale };
      // Only what reaches over the plot itself, not what merely stands beside it.
      if (over.right <= left || over.left >= right || over.bottom <= top || over.top >= bottom) continue;
      const { draw } = item;
      opened += 1;
      const masked = (part: () => void): void => { drawWithTerrainCutaway(context, mask ??= createTerrainCutawayMask(context, focus, cameraX, cameraY, scale), part); };
      const through = (): void => { if (painted?.open === undefined) masked(draw); else painted.open(rect => terrainCutawayOverlapsRect(focus, rect), masked); };
      // Two openings cannot lie in one drawing: beside the plot the player's own is the one that counts.
      (item as { draw: () => void }).draw = item.opened === true && !inside ? draw : through;
    }
  }
  return opened;
}
