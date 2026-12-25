import { mapPrivateRegionAt, tilesWithoutWayOut, type MapDocumentV3, type MapPoint, type MapRegion } from '@orchard/sim';
import { createIslandWalker } from './island-walker.js';

/**
 * The tiles of a private area of the land that somebody can stand on and never leave, neither on foot nor by climbing down. Nobody may be caught where they should not be, so an area
 * with one of them is no good. It walks by the rules of the game, in a window around the area; what is one tile outside of it counts as out.
 */
export function privateLandWithoutWayOut(document: MapDocumentV3, region: Pick<MapRegion, 'id' | 'rows' | 'deck'>): readonly MapPoint[] {
  // How one climbs on a deck belongs to the deck, not to the land below it.
  if (region.deck === true || region.rows.length === 0) return [];
  const left = Math.max(0, Math.min(...region.rows.map(row => row[1]!)) - 1), right = Math.min(document.width - 1, Math.max(...region.rows.map(row => row.at(-1)!)) + 1);
  const top = Math.max(0, Math.min(...region.rows.map(row => row[0]!)) - 1), bottom = Math.min(document.height - 1, Math.max(...region.rows.map(row => row[0]!)) + 1);
  const width = right - left + 1, height = bottom - top + 1, { walk, climb } = createIslandWalker(document), regions = document.regions ?? [];
  const at = (tile: number): MapPoint => ({ tileX: left + tile % width, tileY: top + Math.floor(tile / width) }), stands = (tile: number): boolean => { const { tileX, tileY } = at(tile); return walk(tileX, tileY, 0, 0); };
  const within = (tileX: number, tileY: number): boolean => mapPrivateRegionAt(regions, tileX, tileY, false)?.id === region.id;
  // Whoever can climb down to a tile with a way out has one too, so it looks again until nothing changes.
  const ways = new Set<number>(); let caught: readonly number[];
  for (let found = true; found;) {
    caught = tilesWithoutWayOut({ width, height }, (from, to) => { const a = at(from), b = at(to); return walk(a.tileX, a.tileY, b.tileX - a.tileX, b.tileY - a.tileY); },
      tile => { const { tileX, tileY } = at(tile); return within(tileX, tileY); }, stands, tile => ways.has(tile));
    const shut = new Set(caught); found = false;
    for (const tile of caught) for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      const { tileX, tileY } = at(tile), landing = climb(tileX, tileY, dx, dy); if (landing === null || shut.has((landing[1] - top) * width + landing[0] - left)) continue;
      ways.add(tile); found = true; break;
    }
  }
  return caught!.map(at);
}
