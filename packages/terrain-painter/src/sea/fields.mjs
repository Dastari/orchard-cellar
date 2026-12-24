/**
 * What a whole map says about its sea, in numbers for each tile: how far from land, how sandy the shore, which climate. Made once for a map; the painter of a square reads its own tiles from it.
 * All numbers are rounded to steps, so that a square whose numbers did not change keeps its picture.
 */
import { DEEPEST, NAMES, PARTS } from './square.mjs';
const STEP = 16;
/** Squared distance to the nearest marked tile, exact, two passes of parabolas. */
export function reach(w, h, is) { const FAR = 1e6, D = new Float64Array(w * h); for (let i = 0; i < D.length; i++) D[i] = is(i) ? 0 : FAR; const most = Math.max(w, h), f = new Float64Array(most), v = new Int32Array(most), z = new Float64Array(most + 1);
  const pass = (n, from, step) => { for (let q = 0; q < n; q++) f[q] = D[from + q * step]; let k = 0; v[0] = 0; z[0] = -FAR; z[1] = FAR; for (let q = 1; q < n; q++) { let s; do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = FAR; } k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; D[from + q * step] = (q - v[k]) * (q - v[k]) + f[v[k]]; } };
  for (let x = 0; x < w; x++) pass(h, x, w); for (let y = 0; y < h; y++) pass(w, y * w, 1); return Float32Array.from(D, Math.sqrt); }
function blur(A, w, h, r) { let B = A; for (const across of [true, false]) { const C = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const a = across ? Math.min(w - 1, Math.max(0, x + k)) : x, b = across ? y : Math.min(h - 1, Math.max(0, y + k)), g = r + 1 - Math.abs(k); s += B[b * w + a] * g; n += g; } C[y * w + x] = s / n; } B = C; } return B; }
/**
 * wet(i): the sea lies on tile i (y * w + x). sand(i): land one can walk into the water from. climate(i): name of the climate this land gives the sea, or null for the usual one.
 * Returns depth(x, y), sand(x, y) and climate(x, y); outside the map all is open sea.
 */
export function seaFields({ w, h, wet, sand, climate }) {
  const n = w * h, raw = reach(w, h, i => !wet(i)).map(d => Math.max(0, d - .5)), far = blur(raw.map(d => Math.min(d, DEEPEST * 2)), w, h, 2), depth = far.map(d => Math.min(DEEPEST, Math.round(d * STEP) / STEP));
  const soft = new Float32Array(n).fill(.5); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (raw[y * w + x] > 9) continue; let s = 0, all = 0; for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) { const p = x + a, q = y + b; if (p < 0 || q < 0 || p >= w || q >= h || wet(q * w + p)) continue; const g = 1 / (1 + a * a + b * b); all += g; if (sand(q * w + p)) s += g; } if (all) soft[y * w + x] = s / all; }
  const beach = blur(soft, w, h, 1).map(v => Math.round(v * STEP) / STEP), names = NAMES.filter(k => { if (k === 'temperate') return false; for (let i = 0; i < n; i++) if (!wet(i) && climate(i) === k) return true; return false; });
  // A climate reaches as far as its land is not much further away than any other, and is gone where the sea is deep.
  const parts = new Map(), usual = NAMES.map(k => k === 'temperate' ? PARTS : 0), away = names.map(k => reach(w, h, i => !wet(i) && climate(i) === k)); if (names.length) { const other = reach(w, h, i => !wet(i) && !names.includes(climate(i))); for (let i = 0; i < n; i++) { const least = Math.min(other[i], ...away.map(A => A[i])), hold = Math.min(1, Math.max(0, (34 - least) / 18)); let left = PARTS; const p = NAMES.map(() => 0), near = away.map(A => Math.max(0, 1 - (A[i] - least) / 9)), all = near.reduce((a, b) => a + b, 0) + Math.max(0, 1 - (other[i] - least) / 9); names.forEach((k, q) => { const v = Math.min(left, Math.round(near[q] / all * hold * PARTS)); p[NAMES.indexOf(k)] = v; left -= v; }); if (left === PARTS) continue; p[NAMES.indexOf('temperate')] = left; parts.set(i, p); } }
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  return { depth: (x, y) => inside(x, y) ? depth[y * w + x] : DEEPEST, sand: (x, y) => inside(x, y) ? beach[y * w + x] : .5, climate: (x, y) => inside(x, y) ? parts.get(y * w + x) ?? usual : usual };
}
