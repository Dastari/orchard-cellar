/**
 * What a whole map says about its lakes and rivers, in numbers for each tile: where the current runs and how strong, and how far it is through the water to the place where river and sea meet.
 * Made once for a map; the painter of a square reads its own tiles from it. All numbers are rounded to steps, so that a square whose numbers did not change keeps its picture.
 */
import { hypot } from '../ground/exact.mjs';
/** Tiles from a mouth at which nothing of it shows any more. */
export const MOUTH = 14;
/** Said of land. */
export const DRY = 99;
/** Cells of the current along a tile. */
export const FINE = 2;
const STEP = 16, OUT = 7, SPRING = 4, FALL = 400, FULL = 240, smooth = q => { q = q < 0 ? 0 : q > 1 ? 1 : q; return q * q * (3 - 2 * q); };
/** How high the water stands in each cell so that all springs run out at the ends. Solved on cells twice as wide first, so that a long river is quick too. */
function height(w, h, wet, end, S) {
  const n = w * h, A = new Float64Array(n), open = i => wet[i] || end[i];
  if (n > 260) { const a = Math.ceil(w / 2), b = Math.ceil(h / 2), W = new Uint8Array(a * b), E = new Uint8Array(a * b), Q = new Float64Array(a * b); for (let i = 0; i < n; i++) { const o = (Math.floor(i / w) >> 1) * a + (i % w >> 1); if (end[i]) E[o] = 1; if (open(i)) W[o] = 1; if (wet[i] && !end[i]) Q[o] += S[i]; } const B = height(a, b, W, E, Q); for (let i = 0; i < n; i++) if (wet[i] && !end[i]) A[i] = B[(Math.floor(i / w) >> 1) * a + (i % w >> 1)]; }
  const L = [[], []]; for (let i = 0; i < n; i++) if (wet[i] && !end[i]) L[(i % w + Math.floor(i / w)) & 1].push(i);
  for (let t = 0; t < 200; t++) for (const half of L) for (const i of half) { const x = i % w; let s = 0, k = 0; if (x > 0 && open(i - 1)) { s += A[i - 1]; k++; } if (x < w - 1 && open(i + 1)) { s += A[i + 1]; k++; } if (i >= w && open(i - w)) { s += A[i - w]; k++; } if (i + w < n && open(i + w)) { s += A[i + w]; k++; } if (k) A[i] += ((s + S[i]) / k - A[i]) * 1.9; }
  return A;
}
/**
 * wet(i): fresh water lies on tile i (y * w + x). sea(i), fall(i): the sea, water that falls down a cliff. under(i): a bridge or planks, below which the water runs on. level(i): height of the tile.
 * Every bit of water gives the same small spring, and all of it runs out at the ends: the sea, a fall, the edge of the map. So a river is quick, a lake is still, and the outflow of a lake wakes up by itself.
 * A pond without an end stands still; a river that just stops on the map runs off there.
 */
export function freshWays({ w, h, wet, sea, fall = () => false, under = () => false, level = () => 0 }) {
  const n = w * h, kind = new Uint8Array(n); let any = false; for (let i = 0; i < n; i++) { kind[i] = sea(i) ? 2 : fall(i) ? 3 : wet(i) || under(i) ? 1 : 0; if (kind[i] === 1 || kind[i] === 3) any = true; }
  const still = { flow: () => [0, 0], mouth: () => MOUTH, any: false }; if (!any) return still;
  // the way to the mouth through the water: river below zero, sea above
  const way = new Float32Array(n).fill(MOUTH), next = new Map(), push = (i, d) => { if (d < way[i] && d < MOUTH) { way[i] = d; const at = Math.round(d * 4); (next.get(at) ?? next.set(at, []).get(at)).push(i); } };
  for (let i = 0; i < n; i++) if (kind[i] === 1) { const x = i % w; for (const q of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (q >= 0 && q < n && kind[q] === 2) { push(i, .5); push(q, .5); } }
  for (let at = 0; at < MOUTH * 4; at++) { const all = next.get(at); if (all) for (let k = 0; k < all.length; k++) { const i = all[k], x = i % w, d = way[i]; if (Math.round(d * 4) !== at) continue; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const q = i + b * w + a; if (!a && !b || x + a < 0 || x + a >= w || q < 0 || q >= n || kind[q] !== kind[i]) continue; if (a && b && (kind[i + a] === 0 || kind[i + b * w] === 0)) continue; push(q, d + (a && b ? 1.4142 : 1)); } } }
  const mouth = new Float32Array(n).fill(DRY); for (let i = 0; i < n; i++) if (kind[i]) mouth[i] = kind[i] === 2 ? way[i] : -way[i];
  /** The water of tile i falls down to q. */
  const drops = (i, q) => kind[i] === 1 && (kind[q] === 3 || kind[q] === 1 && level(q) < level(i));
  /** Where a water without an end runs off: the far end of a long arm, counted from its widest place. Null for a pond. */
  const runsOff = (body, own) => { const steps = (from, on) => { const D = new Map(from.map(i => [i, 0])), Q = [...from]; for (let k = 0; k < Q.length; k++) { const i = Q[k], x = i % w; for (const q of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (on.has(q) && !D.has(q)) { D.set(q, D.get(i) + 1); Q.push(q); } } return [D, Q[Q.length - 1]]; }, bank = body.filter(i => { const x = i % w; return x === 0 || x === w - 1 || [i - 1, i + 1, i - w, i + w].some(q => !own.has(q)); }), [deep, middle] = steps(bank, own), [away, last] = steps([middle], own), long = away.get(last), wide = deep.get(middle) + 1; if (long < 14 || long < wide * 4) return null; const lx = last % w, ly = Math.floor(last / w); return new Set(body.filter(i => away.get(i) >= long - 1 && Math.abs(i % w - lx) <= 3 && Math.abs(Math.floor(i / w) - ly) <= 3)); };
  // the current of each water by itself
  const U = new Float32Array(n * FINE * FINE), V = new Float32Array(n * FINE * FINE), seen = new Uint8Array(n), run = i => kind[i] === 1 || kind[i] === 2 && way[i] < OUT + 1;
  for (let first = 0; first < n; first++) { if (kind[first] !== 1 || seen[first]) continue; const body = [first]; seen[first] = 1; let ends = false, x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let k = 0; k < body.length; k++) { const i = body[k], x = i % w, y = (i - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); if (kind[i] === 1 && (x === 0 || y === 0 || x === w - 1 || y === h - 1) || kind[i] === 2 && way[i] >= OUT) ends = true; for (const q of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) { if (q < 0 || q >= n) continue; if (q !== i - w && drops(i, q)) ends = true; if (!seen[q] && run(q) && level(q) === level(i)) { seen[q] = 1; body.push(q); } } }
    const own = new Set(body), off = ends ? null : runsOff(body, own); if (!ends && !off) continue;
    const bw = (x1 - x0 + 3) * FINE, bh = (y1 - y0 + 3) * FINE, W = new Uint8Array(bw * bh), E = new Uint8Array(bw * bh), S = new Float64Array(bw * bh), cells = [], cell = (x, y) => ((y - y0 + 1) * bw + (x - x0 + 1)) * FINE;
    for (const i of body) { const x = i % w, y = (i - x) / w, c = cell(x, y), end = off?.has(i) || kind[i] === 2 && way[i] >= OUT || kind[i] === 1 && (x === 0 || y === 0 || x === w - 1 || y === h - 1), below = i >= w && kind[i] === 1 && (kind[i - w] === 3 || kind[i - w] === 1 && level(i - w) > level(i)); for (let b = 0; b < FINE; b++) for (let a = 0; a < FINE; a++) { const o = c + b * bw + a; W[o] = 1; if (end) E[o] = 1; else { cells.push(o); S[o] = kind[i] === 1 ? SPRING + (below && b === 0 ? FALL : 0) : 0; } } for (const [q, x2, y2] of [[x > 0 ? i - 1 : -1, x - 1, y], [x < w - 1 ? i + 1 : -1, x + 1, y], [i + w, x, y + 1]]) if (q >= 0 && q < n && drops(i, q) && !own.has(q) && x2 >= x0 - 1 && y2 <= y1 + 1) { const f = cell(x2, y2); for (let b = 0; b < FINE; b++) for (let a = 0; a < FINE; a++) W[f + b * bw + a] = E[f + b * bw + a] = 1; } }
    const A = height(bw, bh, W, E, S), open = i => W[i] || E[i]; let u = new Float32Array(bw * bh), v = new Float32Array(bw * bh);
    for (const i of cells) { const a = open(i - 1) ? A[i - 1] : A[i], b = open(i + 1) ? A[i + 1] : A[i], c = open(i - bw) ? A[i - bw] : A[i], d = open(i + bw) ? A[i + bw] : A[i]; u[i] = (a - b) / 2; v[i] = (c - d) / 2; }
    // round the corners: the current is wide and slow to turn
    for (let t = 0; t < 4; t++) { const u2 = u.slice(), v2 = v.slice(); for (const i of cells) { let su = u[i] * 2, sv = v[i] * 2, k = 2; for (const q of [i - 1, i + 1, i - bw, i + bw]) if (W[q] && !E[q]) { su += u[q]; sv += v[q]; k++; } u2[i] = su / k; v2[i] = sv / k; } u = u2; v = v2; }
    for (const i of cells) { const l = hypot(u[i], v[i]); if (l < 1e-6) continue; const s = Math.round(smooth(l / FULL) * STEP) / STEP / l, x = i % bw + (x0 - 1) * FINE, y = Math.floor(i / bw) + (y0 - 1) * FINE, o = y * w * FINE + x; U[o] = Math.round(u[i] * s * STEP) / STEP; V[o] = Math.round(v[i] * s * STEP) / STEP; } }
  const inside = (x, y, k) => x >= 0 && y >= 0 && x < w * k && y < h * k;
  return { any: true, flow: (x, y) => inside(x, y, FINE) ? [U[y * w * FINE + x], V[y * w * FINE + x]] : [0, 0], mouth: (x, y) => inside(x, y, 1) ? Math.round(mouth[y * w + x] * 8) / 8 : MOUTH };
}
