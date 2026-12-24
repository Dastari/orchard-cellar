/**
 * Fixed test squares of lakes and rivers on one made-up map: a lake on a hill that falls into a river, a bridge, the mouth in the sea, and a pond. The hashes in
 * fresh-golden.json are over the raw px, so any change of the painter shows. Written anew by FRESH_GOLDEN=write npx vitest run packages/terrain-painter/src/fresh.test.ts
 */
export const SIZE = 64;
const LAKE = [[0, 0], [1, 0], [0, 1], [1, 1]];
/** Ground of a tile. */
export const kind = (x, y) => { if (y >= 52 + (x % 7 === 0 ? 1 : 0)) return 'sea'; if ((x - 24) * (x - 24) + (y - 12) * (y - 12) * 1.6 < 42) return 'fresh'; const mid = 24 + (y < 30 ? 0 : Math.floor((y - 30) / 5)); if (y > 12 && x >= mid - 1 && x <= mid + 1 && y !== 36) return 'fresh'; if (LAKE.some(([a, b]) => (x - 44 - a) * (x - 44 - a) + (y - 40 - b) * (y - 40 - b) < 9)) return 'fresh'; return y > 49 ? 'sand' : 'grass'; };
/** The lake and the first of its river lie one step up. */
export const level = (x, y) => y < 22 ? 1 : 0;
export const fall = (x, y) => y === 21 && kind(x, y) === 'fresh';
export const under = (x, y) => y === 36 && x >= 24 && x <= 26;
export const SQUARES = [
  { name: 'lake on a hill', x0: 16, y0: 0 }, { name: 'fall into the river', x0: 16, y0: 16 }, { name: 'bridge', x0: 16, y0: 32 }, { name: 'mouth', x0: 16, y0: 48 }, { name: 'pond in a swamp', x0: 32, y0: 32, climate: 'swamp' }, { name: 'pond in the snow', x0: 32, y0: 32, climate: 'cold' },
];
export const hash = d => { let a = 0x811c9dc5, b = 0x1000193; for (let i = 0; i < d.length; i++) { a = Math.imul(a ^ d[i], 0x01000193); b = Math.imul(b ^ (d[i] + i), 0x85ebca6b); } return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0'); };
