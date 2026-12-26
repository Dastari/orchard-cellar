/** Soft edges from map cells. Each px looks at its own cell and the eight round it, so a picture for one tile is decided by 3 x 3 cells. */
import { sin, cos, hypot } from './exact.mjs';
/** Place -> 0..1, the same as in engine/geom.mjs. */
export const hash = (x, y = 0, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v, mod = (a, n) => ((a % n) + n) % n;
/** Smooth noise 0..1, closing on itself after \`per\` cells sideways. The same as in cliffs/facade.mjs. */
export const pnoise = (x, y, per, s) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, f = q => q * q * (3 - 2 * q), h = (a, b) => hash(mod(a, per), b, s), a = h(i, j) + (h(i + 1, j) - h(i, j)) * f(u), b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * f(u); return a + (b - a) * f(v); };
export const T = 32, P = 4096;
const CDF = t => t <= -33 ? 0 : t >= 33 ? 1 : .5 + t / 66 + sin(Math.PI * t / 33) / (2 * Math.PI);
/** Weight of the cell before, the own cell and the cell after, for px i of a tile. */
const W3 = Array.from({ length: T }, (_, i) => { const p = i + .5, a = 1 - CDF(p), c = CDF(p - T); return [a, 1 - a - c, c]; });
const INV = (() => { const a = new Float32Array(1025); let t = -33; for (let q = 0; q <= 1024; q++) { while (t < 33 && CDF(t) < q / 1024) t += .05; a[q] = t; } return a; })();
/** Share 0..1 -> distance in px to a straight edge, > 0 inside, at most 33. */
export const dist = s => INV[Math.round(clamp(s, 0, 1) * 1024)];
/** Share of cells where is(x, y), as a field of w x h tiles. */
export function share(w, h, is) {
  const W = w * T, F = new Float32Array(W * h * T), on = new Uint8Array((w + 2) * (h + 2)); for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) on[(y + 1) * (w + 2) + x + 1] = is(x, y) ? 1 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = []; let n = 0; for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) { const v = on[(y + b) * (w + 2) + x + a]; c.push(v); n += v; } if (!n) continue;
    for (let j = 0; j < T; j++) { const [p, q, r] = W3[j], A = p * c[0] + q * c[3] + r * c[6], B = p * c[1] + q * c[4] + r * c[7], C = p * c[2] + q * c[5] + r * c[8]; let o = (y * T + j) * W + x * T; for (let i = 0; i < T; i++, o++) F[o] = n === 9 ? 1 : A * W3[i][0] + B * W3[i][1] + C * W3[i][2]; } }
  return F;
}
/** pnoise with P cells sideways, bit for bit, written out because nearly all the time goes here. */
const end = h => { h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** cos and sin of the turn of each seed. A list, because this is asked for every px. */
const TURNS = 4096, turnOf = s => (s * 2.399) % 6.283, COS = Float64Array.from({ length: TURNS }, (_, s) => cos(turnOf(s))), SIN = Float64Array.from({ length: TURNS }, (_, s) => sin(turnOf(s)));
function wide(x, y, s) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, f = u * u * (3 - 2 * u), x0 = Math.imul(i & 4095, 374761393), x1 = Math.imul((i + 1) & 4095, 374761393), z = Math.imul(s | 0, 1442695041), y0 = Math.imul(j | 0, 668265263) ^ z, y1 = Math.imul((j + 1) | 0, 668265263) ^ z, h0 = end(x0 ^ y0), h1 = end(x0 ^ y1), a = h0 + (end(x1 ^ y0) - h0) * f, b = h1 + (end(x1 ^ y1) - h1) * f; return a + (b - a) * (v * v * (3 - 2 * v)); }
/** Smooth noise 0..1. The grid is turned and bent, so no upright or level edges show. */
export const noise2 = (x, y, size, s) => { const c = COS[s] ?? cos(turnOf(s)), d = SIN[s] ?? sin(turnOf(s)), u = (x * c - y * d) / size, v = (x * d + y * c) / size, w = wide(u * .7 + 9, v * .7 - 4, s + 500) - .5; return wide(u + w * 1.1, v - w * .9, s); };
/** One-way noise along an edge. */
export const line = (x, size, s) => wide(x / size, s * 3.7, s);
/** Two sizes of noise, 0..1. */
export const fbm = (x, y, size, s) => noise2(x, y, size, s) * .62 + noise2(x, y, size * .43, s + 1) * .38;
/** Wavy offset -1..1. */
export const wob = (x, y, size, s) => (noise2(x, y, size, s) - .5) * 2;
export const mix = (a, b, k) => [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * k));

/** Rounded distance to the nearest cell where is() holds, in px, up to `far` tiles. For the slow change from shore to deep water. */
export function depth(w, h, is, far = 4) { const W = w * T, A = new Float32Array((w + 3) * (h + 3)); for (let y = -1; y < h + 2; y++) for (let x = -1; x < w + 2; x++) { let b = far; for (let j = -far; j <= far; j++) for (let i = -far; i <= far; i++) { const d = hypot(i, j); if (d < b && is(x + i, y + j)) b = d; } A[(y + 1) * (w + 3) + x + 1] = b * T; } const F = new Float32Array(W * h * T), s = q => q * q * (3 - 2 * q); for (let y = 0; y < h * T; y++) for (let x = 0; x < W; x++) { const u = (x + .5) / T + .5, v = (y + .5) / T + .5, i = Math.floor(u), j = Math.floor(v), a = s(u - i), b = s(v - j), o = j * (w + 3) + i; F[y * W + x] = (A[o] * (1 - a) + A[o + 1] * a) * (1 - b) + (A[o + w + 3] * (1 - a) + A[o + w + 4] * a) * b; } return F; }

/** Signed distance in px to the true cell edge of is(): > 0 inside, at most 33. This is the line where feet stop. */
export function square(w, h, is) { const W = w * T, F = new Float32Array(W * h * T), on = new Uint8Array((w + 2) * (h + 2)); for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) on[(y + 1) * (w + 2) + x + 1] = is(x, y) ? 1 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const me = on[(y + 1) * (w + 2) + x + 1], far = []; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) if (on[(y + 1 + b) * (w + 2) + x + 1 + a] !== me) far.push([a, b]);
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { let d = 33; for (const [a, b] of far) { const p = a < 0 ? i + .5 : a > 0 ? T - i - .5 : 0, q = b < 0 ? j + .5 : b > 0 ? T - j - .5 : 0, e = hypot(p, q); if (e < d) d = e; } F[(y * T + j) * W + x * T + i] = me ? d : -d; } }
  return F; }
/** The most a drawn edge may leave the line where feet stop, in art px (2 = 1 game px). */
export const LEASH = 5.5;
/** Hold a drawn distance d within LEASH of the true one s. */
export const leash = (d, s, k = LEASH) => d > s + k ? s + k : d < s - k ? s - k : d;
/**
 * Cells with water on one side only (or none), and land cells with land on one side only: left to the soft edge they would shrink to a point.
 * Gives the least (water, > 0) or the most (land, < 0) signed distance a px there may have, so the end is a full round one; 0 = no say.
 */
export function round(w, h, is, r = 12) { const W = w * T, F = new Float32Array(W * h * T), on = (x, y) => !!is(x, y), D = [[0, -1], [1, 0], [0, 1], [-1, 0]], smooth = q => q * q * (3 - 2 * q);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const me = on(x, y), same = D.map(([a, b]) => on(x + a, y + b) === me), n = same.filter(Boolean).length; if (n > 1) continue; const m = same.indexOf(true);
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const e = [j + .5, T - i - .5, T - j - .5, i + .5], u = m < 0 ? 1 : smooth(clamp(e[m] / 20, 0, 1)), cut = same.map((s, k) => s ? 99 : e[k]), p = Math.min(cut[1], cut[3]), q = Math.min(cut[0], cut[2]);
      const s = (p < r && q < r ? r - hypot(r - p, r - q) : Math.min(p, q)) - (LEASH - (LEASH - 1.6) * u); F[(y * T + j) * W + x * T + i] = me ? Math.max(s, -32) : Math.min(-s, 32); } }
  return F; }
