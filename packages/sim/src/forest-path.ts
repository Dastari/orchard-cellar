import type { CellPart } from './map-cell-parts.js';

export const coveredForest = (parts: readonly CellPart[] | undefined): boolean =>
  parts?.some(part => part.slot === 'forest' && part.family === 'covered') === true;

export const forestTile = (x: number, y: number): number => y * 65536 + x;
export const forestSquare = (x: number, y: number): number => forestTile(x >> 4, y >> 4);
export const forestBit = (x: number, y: number): number => (y & 15) * 16 + (x & 15);
export const marked = (bits: ArrayLike<number> | undefined, bit: number): boolean =>
  ((bits?.[bit >> 3] ?? 0) & (1 << (bit & 7))) !== 0;

export interface ForestMemory {
  readonly steps: number;
  readonly squares: readonly { readonly square: number; readonly bits: ArrayLike<number> }[];
}
export type ForestTest = (x: number, y: number) => boolean;
export const neighbours = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

/** Beyond ordinary sight, only a continuous stretch of remembered ground can open. */
export function openForest(x: number, y: number, covered: ForestTest, known: ForestTest, steps: number, dark: boolean, distances?: Map<number, number>): Set<number> {
  const open = new Set<number>();
  if (!covered(x, y)) return open;
  const reach = dark ? Math.floor(steps * 2 / 3) : steps;
  const queue = [{ x, y, distance: 0 }];
  open.add(forestTile(x, y));
  distances?.set(forestTile(x, y), 0);
  for (const cell of queue) {
    if (cell.distance >= Math.max(reach, 5)) break;
    for (const [dx, dy] of neighbours) {
      const x = cell.x + dx, y = cell.y + dy, key = forestTile(x, y);
      if (open.has(key) || !covered(x, y) || (cell.distance >= reach && !known(x, y))) continue;
      open.add(key);
      distances?.set(key, cell.distance + 1);
      queue.push({ x, y, distance: cell.distance + 1 });
    }
  }
  return open;
}
