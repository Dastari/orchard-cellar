import { expect, it } from 'vitest';
import { forestBit, forestSquare, forestTile, marked, openForest } from './forest-path.js';
import { parseCellParts } from './map-cell-parts.js';

it('counts four-way steps around a bend, never across a gap or diagonally', () => {
  const path = (x: number, y: number) => x >= 1 && x <= 4 && y >= 1 && y <= 3 && (x === 4 || y !== 2);
  expect(parseCellParts([{ slot: 'forest', family: 'covered' }])).toHaveLength(1);
  expect(openForest(1, 2, path, () => true, 9, false).size).toBe(0);
  const walk = (steps: number, dark = false) => openForest(1, 1, path, () => false, steps, dark);
  expect(walk(3)).toEqual(new Set([1, 2, 3, 4].map(x => forestTile(x, 1))));
  expect(walk(3, true).size).toBe(3);
  expect(walk(9, true).size).toBe(7);
  expect(walk(9).size).toBe(9);
  expect(walk(3).has(forestTile(1, 3))).toBe(false);
  expect(openForest(1, 1, path, () => true, 3, true).size).toBe(6);
  expect(openForest(1, 1, path, (x, y) => y === 3, 3, false).size).toBe(4);
});

it('addresses every bit exactly once in each 16 by 16 square', () => {
  const bits = new Uint8Array(32);
  for (let i = 0; i < 256; i++) {
    const x = 32 + i % 16, y = 16 + (i >> 4), bit = forestBit(x, y);
    expect(forestSquare(x, y)).toBe(forestSquare(32, 16));
    expect(marked(bits, bit)).toBe(false);
    bits[bit >> 3] = bits[bit >> 3]! | (1 << (bit % 8));
    expect(marked(bits, bit)).toBe(true);
  }
  expect(forestSquare(47, 31)).not.toBe(forestSquare(48, 31));
});
