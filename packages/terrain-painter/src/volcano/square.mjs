/** The one door for a map square with ash, cooled lava or fire in it: the layered grounds, with lava over them. 512 x 512 px, RGBA bytes, open water clear. */
import { land } from '../ground/layers.mjs'; import { T } from '../ground/fields.mjs'; import { NEAR, SIDE } from '../ground/square.mjs'; import { lava } from './lava.mjs'; import { ways } from './ways.mjs';
/** Names of this door. lava: a river of fire. lavalake: a wide pool that lies still. Both lie on cooled lava. */
export const KINDS = ['ash', 'cinder', 'lavarock', 'sulphur', 'blacksand', 'blackbeach', 'lava', 'lavalake'];
const FIRE = new Set(['lava', 'lavalake']), WET = new Set(['sea', 'fresh']), OTHER = { sand: 'beach', dsand: 'desert', path: 'dirt', field: 'dirt' };
/** kindAt(x, y): a name of KINDS, or of square.mjs. Reads NEAR tiles round the square. */
export function emberSquare(kindAt, x0, y0, quietAt, wayAt) {
  const N = SIDE + NEAR * 2, X = x0 - NEAR, Y = y0 - NEAR, W = N * T, a = NEAR * T, b = (NEAR + SIDE) * T, O = { width: W, height: W, data: new Uint8ClampedArray(W * W * 4) }, at = (x, y) => kindAt(x + X, y + Y); let fire = false; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (FIRE.has(at(x, y))) fire = true;
  land(O, { w: N, h: N, x0: X, y0: Y, clear: true, keep: [a, a, b, b], ground: (x, y) => { const k = at(x, y); return FIRE.has(k) ? 'lavarock' : OTHER[k] ?? k; }, water: (x, y) => { const k = at(x, y); return WET.has(k) ? k : null; }, ...(quietAt ? { quiet: (x, y) => quietAt(x + X, y + Y) } : {}) });
  if (fire) lava(O, { w: N, h: N, x0: X, y0: Y, lava: (x, y) => FIRE.has(at(x, y)), lake: (x, y) => at(x, y) === 'lavalake' });
  if (wayAt) ways(O, { w: N, h: N, x0: X, y0: Y, keep: [a, a, b, b], way: (x, y) => wayAt(x + X, y + Y), fire: (x, y) => FIRE.has(at(x, y)) });
  const R = new Uint8ClampedArray(SIDE * SIDE * T * T * 4); for (let y = 0; y < SIDE * T; y++) { const o = ((y + a) * W + a) * 4; R.set(O.data.subarray(o, o + SIDE * T * 4), y * SIDE * T * 4); } return R;
}
/** Px that shine by themselves, everything else clear: lies over the picture at night. null: nothing shines. */
import { SHINES } from './colours.mjs';
const OWN = new Set(SHINES.map(h => parseInt(h, 16)));
export function glowing(D, veiled = false) { let R = null; for (let q = 0; q < D.length; q += 4) if (D[q + 3] === 255 && (OWN.has(D[q] << 16 | D[q + 1] << 8 | D[q + 2]) || (veiled && D[q] > 120 && D[q] - D[q + 2] > 50 && D[q + 1] * 100 < D[q] * 72))) { R ??= new Uint8ClampedArray(D.length); R[q] = D[q]; R[q + 1] = D[q + 1]; R[q + 2] = D[q + 2]; R[q + 3] = 255; } return R; }
