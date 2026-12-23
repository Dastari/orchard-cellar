import { NEAR, SIDE } from './ground/square.mjs';
import type { PainterCell } from './pack.js';

/** Steps to the tiles round one, the nearest first. */
export const ROUND: readonly (readonly [number, number])[] = Array.from({ length: (NEAR * 2 + 1) ** 2 }, (_, i) =>
  [i % (NEAR * 2 + 1) - NEAR, Math.floor(i / (NEAR * 2 + 1)) - NEAR] as const)
  .sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1] || a[1] - b[1] || a[0] - b[0]);

/** Asks for each tile once, so that name and picture cannot see two different maps. */
export function once<V>(ask: (x: number, y: number) => V): (x: number, y: number) => V {
  const known = new Map<string, V>();
  return (x, y) => {
    const name = `${x},${y}`;
    if (!known.has(name)) known.set(name, ask(x, y));
    return known.get(name)!;
  };
}

/** Tiles of the picture that show anything at all. */
export function shown(data: Uint8ClampedArray): PainterCell[] {
  const cells: PainterCell[] = [], side = SIDE * 32;
  for (let at = 0; at < SIDE * SIDE; at++) {
    const x = at % SIDE, y = Math.floor(at / SIDE);
    let any = false;
    for (let j = 0; j < 32 && !any; j++) for (let i = 0; i < 32 && !any; i++) any = data[((y * 32 + j) * side + x * 32 + i) * 4 + 3]! > 0;
    if (any) cells.push({ x, y, layer: 'ground', level: 0, at });
  }
  return cells;
}

/** Copies the tiles that belong to painting `which` into the first one. */
export function takeTiles(data: Uint8ClampedArray, other: Uint8ClampedArray, from: readonly number[], which: number): void {
  const row = SIDE * 32 * 4;
  from.forEach((used, at) => {
    if (used !== which) return;
    const start = Math.floor(at / SIDE) * 32 * row + at % SIDE * 128;
    for (let j = 0; j < 32; j++) data.set(other.subarray(start + j * row, start + j * row + 128), start + j * row);
  });
}
