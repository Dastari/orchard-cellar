/** Chance that is the same everywhere and every time: whole-number hashing only, no engine-dependent maths. */
export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const ease = (t: number): number => t * t * (3 - 2 * t);
/** Soft hills between 0 and 1, one to a unit. */
export function valueNoise(x: number, y: number, seed: number): number {
  const a = Math.floor(x), b = Math.floor(y), u = ease(x - a), v = ease(y - b);
  return (hash2(a, b, seed) * (1 - u) + hash2(a + 1, b, seed) * u) * (1 - v) + (hash2(a, b + 1, seed) * (1 - u) + hash2(a + 1, b + 1, seed) * u) * v;
}
