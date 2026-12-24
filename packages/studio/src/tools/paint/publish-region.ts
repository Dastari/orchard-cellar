import { mapRegionAt, type MapPoint, type MapRegion } from '@orchard/sim';

/** The most specific authored name at the edit, using the map that will be published. */
export function publishRegion(regions: readonly MapRegion[] | undefined, at: MapPoint): string {
  const name = regions && mapRegionAt(regions, at.tileX, at.tileY)?.name;
  return name ? `, ${name}` : '';
}
