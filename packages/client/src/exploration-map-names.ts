import { mapRegionTileCount, type MapRegion } from '@orchard/sim';

/** So much of a region one must have seen before its name stands on the map. */
const SEEN_SHARE = .04, SEEN_TILES = 120, PLACE_SEEN = .3;
export interface ChartName { readonly text: string; readonly x: number; readonly y: number; readonly kind: 'region' | 'place'; readonly tiles: number }

/** The names of the land somebody has seen, each in the middle of the part they know. Land one has not seen keeps its secret. */
export function chartNames(regions: readonly MapRegion[], cells: Uint8Array, width: number): ChartName[] {
  const names: ChartName[] = [];
  for (const region of regions) {
    if (region.kind === 'island' || region.name === '') continue; let seen = 0, sumX = 0, sumY = 0; const runs: [number, number, number][] = [];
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

/** So far from the middle of the player's dot a name keeps away. */
const DOT_CLEAR = 9;
/** Writes them on the chart. Large regions come first, and a name that would lie on another one waits until one looks closer. A name on the player's own dot steps above or below it. */
export function drawChartNames(context: CanvasRenderingContext2D, names: readonly ChartName[], left: number, top: number, scale: number, player?: { readonly x: number; readonly y: number }): void {
  const taken: { x: number; y: number; w: number; h: number }[] = []; context.save(); context.textAlign = 'center'; context.textBaseline = 'middle'; context.lineJoin = 'round';
  for (const { text, x, y, kind } of names) {
    if (kind === 'place' && scale < 4) continue; const size = kind === 'place' ? 12 : 15; context.font = `${kind === 'place' ? 600 : 700} ${size}px monospace`;
    const w = context.measureText(text).width + 8, half = size * .7, middle = left + x * scale; let line = top + y * scale;
    if (player !== undefined) { const dotX = left + player.x * scale, dotY = top + player.y * scale, clear = half + DOT_CLEAR; if (Math.abs(middle - dotX) < w / 2 + DOT_CLEAR && Math.abs(line - dotY) < clear) line = line > dotY ? dotY + clear : dotY - clear; }
    const box = { x: middle - w / 2, y: line - half, w, h: half * 2 };
    if (taken.some(other => box.x < other.x + other.w && other.x < box.x + box.w && box.y < other.y + other.h && other.y < box.y + box.h)) continue; taken.push(box);
    context.lineWidth = 4; context.strokeStyle = '#f8e3b4'; context.strokeText(text, middle, line); context.fillStyle = kind === 'place' ? '#6d3a33' : '#412437'; context.fillText(text, middle, line);
  }
  context.restore();
}
