/** What every painted wall and floor is made of: colours, tones and numbers that look like chance but always come out the same. */
export type Colour = number;
export type Ramp = readonly Colour[];
export const ramp = (text: string): Ramp => text.split(' ').map(hex => Number.parseInt(hex, 16));

export const clamp = (v: number, low = 0, high = 1): number => v < low ? low : v > high ? high : v;
export const mod = (a: number, n: number): number => ((a % n) + n) % n;
/** Repeatable random number 0..1 for a cell. */
export function hash(x: number, y = 0, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function noise(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash(xi, yi, seed), hash(xi + 1, yi, seed), u), lerp(hash(xi, yi + 1, seed), hash(xi + 1, yi + 1, seed), u), v);
}
/** Colour of a ramp at tone 0..1. */
export const tone = (colours: Ramp, t: number): Colour => colours[clamp(Math.floor(clamp(t, 0, .9999) * colours.length), 0, colours.length - 1)]!;


/** A point of a wall: `u` runs along it, `v` is the height above the floor, `n` turns it to (+) or from (-) the light. */
export interface WallPoint { readonly u: number; readonly v: number; readonly n: number; readonly height: number }
export type WallPattern = (at: WallPoint) => Colour;
/** `foot` is the distance to the wall behind, for its shadow; 9 is far away. */
export type FloorPattern = (x: number, y: number, foot: number) => Colour;
export type InlayPattern = (x: number, y: number) => Colour | null;
