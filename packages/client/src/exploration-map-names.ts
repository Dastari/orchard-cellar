import { mapRegionTileCount, type MapRegion } from '@orchard/sim';

/** So much of a region one must have seen before its name stands on the map. */
const SEEN_SHARE = .04, SEEN_TILES = 120, PLACE_SEEN = .3;
export interface ChartName { readonly text: string; readonly x: number; readonly y: number; readonly kind: 'region' | 'place'; readonly tiles: number }

/** The names of the land somebody has seen, each in the middle of the part they know. Land one has not seen keeps its secret. */
export function chartNames(regions: readonly MapRegion[], cells: Uint8Array, width: number): ChartName[] {
  const names: ChartName[] = [];
  for (const region of regions) {
    if (region.kind === 'island' || region.kind === 'private' || region.name === '') continue; let seen = 0, sumX = 0, sumY = 0; const runs: [number, number, number][] = [];
    for (const row of region.rows) for (let at = 1, y = row[0]!; at < row.length; at += 2) for (let x = row[at]!, from = -1; x <= row[at + 1]! + 1; x += 1) {
      const known = x <= row[at + 1]! && (cells[y * width + x] ?? 0) !== 0;
      if (known) { seen += 1; sumX += x; sumY += y; if (from < 0) from = x; } else if (from >= 0) { runs.push([y, from, x - 1]); from = -1; }
    }
    const all = mapRegionTileCount(region); if (seen === 0 || seen < (region.kind === 'place' ? all * PLACE_SEEN : Math.min(SEEN_TILES, all * SEEN_SHARE))) continue;
    // The middle of a bay is water, so the name moves to the nearest ground one knows.
    const x = sumX / seen, y = sumY / seen; let best = { x, y }, far = Infinity;
    for (const [row, from, to] of runs) { const near = Math.max(from, Math.min(to, x)), away = (near - x) ** 2 + (row - y) ** 2; if (away < far) { far = away; best = { x: near, y: row }; } }
    names.push({ text: region.name, x: best.x + .5, y: best.y + .5, kind: region.kind, tiles: all });
  }
  return names.sort((a, b) => b.tiles - a.tiles);
}
