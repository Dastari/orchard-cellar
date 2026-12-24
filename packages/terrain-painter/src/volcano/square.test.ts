import { describe, expect, it } from 'vitest';
import { emberSquare, glowing } from './square.mjs';
import { emberSoil } from '../index.js';

/** A river of lava, five tiles wide, that bends at row 20 and opens into a pool. */
const fire = (x: number, y: number): boolean => y < 20 ? x >= 20 && x < 25 : y < 26 ? x >= 20 && x < 40 : x >= 28 && x < 44 && y < 42;
const kindAt = (x: number, y: number): string => {
  if (fire(x, y)) return x > 31 && x < 40 && y > 30 && y < 38 ? 'lavalake' : 'lava';
  let least = 99;
  for (let b = -4; b <= 4; b += 1) for (let a = -4; a <= 4; a += 1) if (fire(x + a, y + b)) least = Math.min(least, Math.sqrt(a * a + b * b));
  return emberSoil(x, y, least);
};
const SIZE = 512, HALF = 256;

describe('ground of ash and fire', () => {
  it('is the same picture from whichever square it is painted, so no seam shows', () => {
    const first = emberSquare(kindAt, 16, 14, () => false), second = emberSquare(kindAt, 24, 22, () => false);
    let differ = 0;
    for (let y = 0; y < HALF; y += 1) for (let x = 0; x < HALF; x += 1) {
      const a = ((y + HALF) * SIZE + x + HALF) * 4, b = (y * SIZE + x) * 4;
      if (first[a] !== second[b] || first[a + 1] !== second[b + 1] || first[a + 2] !== second[b + 2] || first[a + 3] !== second[b + 3]) differ += 1;
    }
    expect(differ).toBe(0);
    // Its light is lava only; plain ash has none.
    const light = glowing(first)!, lit = Array.from({ length: SIZE * SIZE }, (_, i) => light[i * 4 + 3]! > 0);
    expect(lit.some(Boolean)).toBe(true);
    expect(glowing(emberSquare(() => 'ash', 0, 0, () => false))).toBeNull();
  });
});
