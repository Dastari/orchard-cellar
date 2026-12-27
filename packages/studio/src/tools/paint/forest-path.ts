import { mapCellKey, resolvedMapBiomeAt, type MapDocumentV3, type MapPoint } from '@orchard/sim';
import { coveredForest, neighbours } from '@orchard/sim/forest-path';
import type { PaintFaultPlace } from './session.js';

const cache = new WeakMap<MapDocumentV3, readonly MapPoint[]>();
export function forestTiles(document: MapDocumentV3): readonly MapPoint[] {
  const known = cache.get(document);
  if (known) return known;
  const tiles: MapPoint[] = [];
  for (const [key, cell] of Object.entries(document.cells)) if (coveredForest(cell.parts)) {
    const [tileX, tileY] = key.split(',').map(Number) as [number, number];
    tiles.push({ tileX, tileY });
  }
  cache.set(document, tiles);
  return tiles;
}

/** A bend counts as wide wherever a two by two brush fits. Short links may be single file. */
export function forestWarnings(document: MapDocumentV3, fresh: boolean): PaintFaultPlace[] {
  const tiles = forestTiles(document), warnings: PaintFaultPlace[] = [];
  const points = new Map(tiles.map(p => [mapCellKey(p.tileX, p.tileY), p]));
  const has = (x: number, y: number) => points.has(mapCellKey(x, y));
  const entrance = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= document.width || y >= document.height) return false;
    const cell = document.cells[mapCellKey(x, y)];
    return cell?.collision !== 'force_block' && !cell?.parts?.some(p => p.slot === 'forest' && p.family !== 'under')
      && !/water|lava/u.test(resolvedMapBiomeAt(document, x, y));
  };
  const groups = (list: readonly MapPoint[], kind: string, words: string, warn: (group: MapPoint[]) => boolean) => {
    const left = new Set(list);
    for (const first of left) {
      const group = [first]; left.delete(first);
      for (const tile of group) for (const [dx, dy] of neighbours) {
        const next = points.get(mapCellKey(tile.tileX + dx, tile.tileY + dy));
        if (next && left.delete(next)) group.push(next);
      }
      if (warn(group)) warnings.push({ kind, words, fresh, at: first, tiles: group, fault: null });
    }
  };
  groups(tiles, 'forest_closed', 'This hidden forest path has no way in.', group =>
    !group.some(({ tileX, tileY }) => neighbours.some(([dx, dy]) => entrance(tileX + dx, tileY + dy))));
  const narrow = tiles.filter(({ tileX: x, tileY: y }) =>
    ![-1, 1].some(a => [-1, 1].some(b => has(x + a, y) && has(x, y + b) && has(x + a, y + b))));
  groups(narrow, 'forest_narrow', 'Widen this stretch of hidden forest path to two tiles.', group => group.length >= 3);
  return warnings;
}
