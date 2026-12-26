/**
 * All the arithmetic of the wall painter. Only + - * / and square root, which are exact by the standard, so every browser and node paint the same bits.
 * Math.sin, cos, atan2, hypot, pow and ** may differ in the last digit; they are not allowed in any file that square.mjs reaches (golden.mjs checks it).
 */
const TAU = 6.283185307179586, HALF = 1.5707963267948966, PI = 3.141592653589793;
export const sin = a => { let x = a / TAU; x = (x - Math.floor(x + .5)) * TAU; if (x > HALF) x = PI - x; else if (x < -HALF) x = -PI - x; const q = x * x; return x * (1 + q * (-1 / 6 + q * (1 / 120 + q * (-1 / 5040 + q * (1 / 362880 - q / 39916800))))); };
export const cos = a => sin(a + HALF);
export const hypot = (a, b) => Math.sqrt(a * a + b * b);
/** Angle of (x, y), -pi..pi, within 0.0001. */
export const angle = (y, x) => { const a = Math.abs(x), b = Math.abs(y); if (a === 0 && b === 0) return 0; const m = a > b ? b / a : a / b, q = m * m; let r = m * (.999866 + q * (-.3302995 + q * (.180141 + q * (-.085133 + q * .0208351)))); if (b > a) r = HALF - r; if (x < 0) r = PI - r; return y < 0 ? -r : r; };
export const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
export const mod = (a, n) => ((a % n) + n) % n;
/** Repeatable random number 0..1 for a place. The same function as in the engine. */
export const hash = (x, y = 0, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export const rnd = seed => { let n = 0; return (a = 0, b = 1) => a + (b - a) * hash(n++, seed * 7 + 3, 911); };
/** Smooth noise 0..1, closing on itself after `per` cells sideways. The four corners share their halves of `hash`, bit for bit; nearly all places ask for 4096 cells, where the remainder is a mask. */
const end = h => { h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export const pnoise = (x, y, per, s) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, fu = u * u * (3 - 2 * u), fv = v * v * (3 - 2 * v), x0 = Math.imul(per === 4096 ? i & 4095 : mod(i, per), 374761393), x1 = Math.imul(per === 4096 ? (i + 1) & 4095 : mod(i + 1, per), 374761393), z = Math.imul(s | 0, 1442695041), y0 = Math.imul(j | 0, 668265263) ^ z, y1 = Math.imul((j + 1) | 0, 668265263) ^ z, a0 = end(x0 ^ y0), b0 = end(x0 ^ y1), a = a0 + (end(x1 ^ y0) - a0) * fu, b = b0 + (end(x1 ^ y1) - b0) * fu; return a + (b - a) * fv; };
/** Colour ramp from 'hex hex hex', dark to light. */
export const ramp = text => { const c = text.split(' '), rgb = c.map(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16))); return { ramp: c.map(h => '#' + h), rgb, outline: '#' + c[0], orgb: rgb[0] }; };
