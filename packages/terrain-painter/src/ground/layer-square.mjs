/**
 * The door for layered maps: any ground beside any other, waters, paths, one map square of 16 x 16 tiles as 512 x 512 px, RGBA bytes. No canvas, no files.
 * A map uses either this door or square.mjs, never both: the two draw a shore in their own way, and side by side the seam would show.
 */
import { land } from './layers.mjs'; import { T } from './fields.mjs'; import { NAMES } from './grounds.mjs'; import { WATERS } from './waters.mjs'; import { LOOKS, KINDS } from './paths.mjs';
/** Raise this with every change that alters a px. */
export const VERSION = 1, SIDE = 16, NEAR = 5;
/** Paving looks further than the rest: whether a stone lies calm depends on how wide the paved surface is there. */
export const PATH_NEAR = 10;
export const GROUND_NAMES = NAMES, WATER_NAMES = Object.keys(WATERS.kinds).filter(k => k !== 'thin'), PATH_NAMES = Object.keys(LOOKS).flatMap(l => KINDS.map(k => l + '.' + k));
/** Waters that stay see-through away from the shore: the game moves them itself. */
export const CLEAR = ['sea', 'fresh'];
/**
 * V: places are map tiles. ground(x, y): a name of GROUND_NAMES. over(x, y): 1 = above all neighbours, -1 = below them, 0 = the usual order. water(x, y), path(x, y): a name or null.
 * quiet(x, y): one flat colour, because something is laid on top. Asked NEAR tiles round the square, path PATH_NEAR tiles.
 */
export function layerSquare(V, x0, y0) {
  const N = SIDE + NEAR * 2, X = x0 - NEAR, Y = y0 - NEAR, O = { width: N * T, height: N * T, data: new Uint8ClampedArray(N * N * T * T * 4) }, f = k => V[k] && ((x, y) => V[k](x + X, y + Y));
  land(O, { w: N, h: N, x0: X, y0: Y, clear: true, keep: [NEAR * T, NEAR * T, (NEAR + SIDE) * T, (NEAR + SIDE) * T], ground: f('ground'), over: f('over'), water: f('water'), path: f('path'), quiet: f('quiet') });
  const R = new Uint8ClampedArray(SIDE * SIDE * T * T * 4); for (let y = 0; y < SIDE * T; y++) { const o = ((y + NEAR * T) * O.width + NEAR * T) * 4; R.set(O.data.subarray(o, o + SIDE * T * 4), y * SIDE * T * 4); } return R;
}
