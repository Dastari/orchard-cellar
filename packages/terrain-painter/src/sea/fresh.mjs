/**
 * Lakes, rivers and ponds in the hand of the sea, for one map square of 16 x 16 tiles: 512 x 512 px, RGBA. Calm water, green to brown, darker with the way from the bank, long quiet strokes along the current, hardly any foam.
 * The bank itself with its earth, stones and reeds belongs to the ground's picture; here only what is water there is painted, so it lies over that picture.
 * Where a river meets the sea, one runs out into the other. The same bits in every browser and in Node.
 */
import { ground, MAT } from '../ground/ground.mjs';
import { noise2, wob, hash, clamp, mix, T } from '../ground/fields.mjs';
import { hypot } from '../ground/exact.mjs';
import { SEA, SHOAL } from '../ground/ramps.mjs'; import { P as R } from '../ground/grounds.mjs';
import { EDGE, NAMES, NEAR, SIDE } from './square.mjs';
import { DRY, FINE, MOUTH } from './ways.mjs';
/** Raise this with every change that alters a px of fresh water. It belongs into the key of a stored picture. */
export const FRESH_VERSION = 1;
const hex = s => s.split(' ').map(c => [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16)));
/** c: eight steps from the bank to the deepest place. to: at how many tiles from the bank each step ends. weed: what grows on the bed, the more the lower `weeds` is. glint: colour the strokes are drawn towards. */
export const WATERS = {
  temperate: { c: hex('8f9a62 6f9a70 57957e 478c88 3b8089 337487 2c6881 275e78'), to: [.13, .4, .85, 1.55, 2.6, 4.2, 6.6], weed: hex('2f5a48')[0], glint: hex('a9cdb9')[0], weeds: .66 },
  cold: { c: hex('8b9a94 6f8b8f 577b87 466c7d 395f73 305368 28485d 223e53'), to: [.14, .36, .75, 1.35, 2.3, 3.8, 6], weed: hex('33525c')[0], glint: hex('cfe2e6')[0], weeds: .72 },
  warm: { c: hex('a9a56a 8aae80 63a68a 469a8e 36898a 2c7883 256879 205a6e'), to: [.24, .6, 1.2, 2, 3.2, 4.8, 7], weed: hex('3a7a5e')[0], glint: hex('d8f0cf')[0], weeds: .66 },
  volcanic: { c: hex('5d574c 4f5552 434f52 39484e 304047 293840 23313a 1e2b34'), to: [.14, .36, .75, 1.35, 2.3, 3.8, 6], weed: hex('262f33')[0], glint: hex('94a5a4')[0], weeds: .7 },
  swamp: { c: hex('6d6a3c 5f6a40 4f6242 435843 3a4e42 33453e 2d3d39 283634'), to: [.3, .75, 1.4, 2.3, 3.6, 5.4, 8], weed: hex('55692f')[0], glint: hex('a3ab78')[0], weeds: .54 },
};
const smooth = q => { q = clamp(q, 0, 1); return q * q * (3 - 2 * q); }, S = SIDE * T, N = SIDE + NEAR * 2, W = N * T, BACK = NEAR * T, DARK = [22, 40, 44];
const blended = new Map();
/** Colours of a place where climates meet. parts: how many of all parts each has, in the order of NAMES. */
function climate(parts) { const name = parts.join(); let r = blended.get(name); if (r) return r; const all = parts.reduce((a, b) => a + b, 0) || 1, used = NAMES.map((n, i) => [WATERS[n], parts[i] / all]).filter(([, k]) => k > 0); if (!used.length) used.push([WATERS.temperate, 1]); const sum = f => used.reduce((a, [C, k]) => a + f(C) * k, 0), colour = f => [0, 1, 2].map(q => Math.round(sum(C => f(C)[q])));
  r = { c: Array.from({ length: 8 }, (_, i) => colour(C => C.c[i])), to: Array.from({ length: 7 }, (_, i) => sum(C => C.to[i])), weed: colour(C => C.weed), glint: colour(C => C.glint), weeds: sum(C => C.weeds), ice: parts[NAMES.indexOf('cold')] / all, duck: parts[NAMES.indexOf('swamp')] / all }; blended.set(name, r); return r; }
/** What the painters of the ground draw as water. 1: open. 2: a little shade, as below a high bank. 3: deep shade. */
const key = c => Math.round(c[0]) << 16 | Math.round(c[1]) << 8 | Math.round(c[2]), LOOK = new Map([...SEA.rgb, ...SHOAL.rgb, mix(SEA.rgb[4], SHOAL.rgb[3], .35), mix(SEA.rgb[3], SEA.rgb[2], .4)].map(c => [key(c), 1])); LOOK.set(key(SEA.rgb[0]), 3); LOOK.set(key(SEA.rgb[1]), 3); LOOK.set(key(SEA.rgb[2]), 2);
const DARKS = new Set([0, 1, 2].map(n => key(SEA.rgb[n]))), BESIDE = [2, 5, 9].flatMap(n => [[n, 0], [-n, 0], [0, n], [0, -n], [n, n], [-n, n], [n, -n], [-n, -n]]);
/** Way in px to the nearest px where is(o) holds, exact, two passes of parabolas. */
function reach(w, h, is) { const FAR = 1e8, D = new Float64Array(w * h); for (let i = 0; i < D.length; i++) D[i] = is[i] ? 0 : FAR; const most = Math.max(w, h), f = new Float64Array(most), v = new Int32Array(most), z = new Float64Array(most + 1);
  const pass = (n, from, step) => { for (let q = 0; q < n; q++) f[q] = D[from + q * step]; let k = 0; v[0] = 0; z[0] = -1e12; z[1] = 1e12; for (let q = 1; q < n; q++) { let s; do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = 1e12; } k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; D[from + q * step] = (q - v[k]) * (q - v[k]) + f[v[k]]; } };
  for (let x = 0; x < w; x++) pass(h, x, w); for (let y = 0; y < h; y++) pass(w, y * w, 1); return Float32Array.from(D, Math.sqrt); }
/**
 * Paints into `data`, where `sea` has the square painted as if the river were sea too, or null without sea. kind, quiet: map tiles, as the ground painter takes them. depth, climate: numbers of a tile, from fields.mjs, for all water.
 * flow, mouth: numbers of a tile, from ways.mjs. under(x, y): a bridge or planks; its shade is no bank. shown: the ground's picture of this square, where another painter than ground.mjs made it.
 * Returns water: for each px 0 land, 1 fresh water, 2 the sea, 3 fresh water below things that the ground's picture has there: its bank, reeds and stones.
 */
export function freshSquare({ x0, y0, kind, quiet, depth, climate: climateAt, flow: flowAt, mouth: mouthAt, under = () => false, shown = null, sea = null }, data) {
  const X0 = x0 * T, Y0 = y0 * T, KX = x0 - NEAR, KY = y0 - NEAR, O = shown ? null : { width: W, height: W, data: new Uint8ClampedArray(W * W * 4) };
  const G = ground(O, { x0: KX, y0: KY, w: N, h: N, kind: (x, y) => kind(x + KX, y + KY), level: () => 0, keep: [BACK, BACK, BACK + S, BACK + S], ...(quiet ? { quiet: (x, y) => quiet(x + KX, y + KY) } : {}) }, { game: true, shape: !!shown });
  // Way to the bank, from the foot of its wall. Below a bridge the water runs on.
  const back = (i, j) => (j + BACK) * W + i + BACK, dry = new Uint8Array(W * W), bridge = new Uint8Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (under(x + KX, y + KY)) { bridge[y * N + x] = 1; if (y < N - 1 && kind(x + KX, y + KY + 1) === 'fresh') bridge[(y + 1) * N + x] = 1; }
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const o = j * W + i; if (!(G.mat[o] === MAT.sea || G.mat[o] === MAT.fresh && G.up[o] >= 100 || bridge[Math.floor(j / T) * N + Math.floor(i / T)])) dry[o] = 1; }
  const px = reach(W, W, dry), wide = SIDE + EDGE * 2;
  const field = (f, fine = 1) => { const A = new Float32Array(wide * wide * fine * fine); for (let y = 0; y < wide * fine; y++) for (let x = 0; x < wide * fine; x++) A[y * wide * fine + x] = f(x + (x0 - EDGE) * fine, y + (y0 - EDGE) * fine); return A; };
  const at = (A, i, j, fine = 1) => { const c = T / fine, w = wide * fine, u = (i + .5) / c + EDGE * fine - .5, v = (j + .5) / c + EDGE * fine - .5, a = clamp(Math.floor(u), 0, w - 2), b = clamp(Math.floor(v), 0, w - 2), p = clamp(u - a, 0, 1), q = clamp(v - b, 0, 1), o = b * w + a, t = A[o] + (A[o + 1] - A[o]) * p, d = A[o + w] + (A[o + w + 1] - A[o + w]) * p; return t + (d - t) * q; };
  const D = field(depth), U = field((x, y) => flowAt(x, y)[0], FINE), V = field((x, y) => flowAt(x, y)[1], FINE), M = field(mouthAt), runs = U.some(v => v !== 0) || V.some(v => v !== 0), meets = M.some(v => v !== DRY && Math.abs(v) < MOUTH), K = NAMES.map((_, n) => field((x, y) => climateAt(x, y)[n] ?? 0)), one = K.map(A => A.every(v => v === A[0]) ? A[0] : -1), steady = one.every(v => v >= 0) ? climate(one) : null;
  const look = (i, j) => { if (steady) return steady; const x = i + X0, y = j + Y0, a = i + wob(x, y, 60, 991) * 26, b = j + wob(x, y, 60, 993) * 26; return climate(K.map(A => Math.round(at(A, a, b)))); };
  /** Tiles to the bank: near it counted from the px, in wide water from the map. */
  const far = (i, j) => { const d = px[back(clamp(i, -BACK, S + BACK - 1), clamp(j, -BACK, S + BACK - 1))] / T; if (d <= 2) return d; const k = smooth(d - 2); return d * (1 - k) + Math.max(2, at(D, i, j)) * k; };
  /** The current: direction and strength. Wide water is slow, even where much runs through it. */
  const flow = (i, j, d = far(Math.round(i), Math.round(j))) => { if (!runs) return [0, 0, 0]; const u = at(U, i, j, FINE), v = at(V, i, j, FINE), l = hypot(u, v); return l < .02 ? [0, 0, 0] : [u / l, v / l, Math.min(1, l * 1.15) * smooth(2.1 - d / 2.4)]; };
  /** Tiles through the water to the mouth: river below zero, sea above. */
  const way = (i, j, salt) => { if (!meets) return salt ? MOUTH : -MOUTH; const u = (i + .5) / T + EDGE - .5, v = (j + .5) / T + EDGE - .5, a = clamp(Math.floor(u), 0, wide - 2), b = clamp(Math.floor(v), 0, wide - 2), p = clamp(u - a, 0, 1), q = clamp(v - b, 0, 1); let s = 0, k = 0; for (const [x, y, g] of [[a, b, (1 - p) * (1 - q)], [a + 1, b, p * (1 - q)], [a, b + 1, (1 - p) * q], [a + 1, b + 1, p * q]]) { const m = M[y * wide + x]; if (m === DRY) continue; s += m * g; k += g; } return k > .001 ? s / k : salt ? MOUTH : -MOUTH; };
  /** 0 the river's own colours, 1 those of the sea, in steps. */
  const salty = (i, j, w) => { if (w <= -MOUTH) return 0; const x = i + X0, y = j + Y0; return clamp(Math.round(smooth((w + 3.4 + wob(x, y, 74, 1431) * 2.6 + wob(x, y, 23, 1433) * .9) / 11.5) * 7) / 7, 0, 1); };
  const colour = (i, j, C, d, w, F) => { const x = i + X0, y = j + Y0; let q = d * (1 - .5 * smooth(1 - Math.abs(w - 2) / 6));
    // the bed is drawn out along the current: look a way up and down the stream
    let l = 0; if (F[2] > .05) { let n = 0; for (const to of [-1, 1]) { let a = i, b = j; for (let k = 0; k < 7; k++) { const [u, v] = flow(a, b, 0); if (!u && !v) break; a += u * 11 * to; b += v * 11 * to; l += noise2(a + X0, b + Y0, 21, 1402); n++; } } l = n ? (l / n - .5) * F[2] : 0; }
    q = q * (1 + wob(x, y, 88, 1403) * .3 + wob(x, y, 27, 1405) * .13 + l * 2.1) + wob(x, y, 11, 1407) * .05 * clamp(q * 2, 0, 1) + (noise2(x, y, 52, 1408) - .45) * .34 * clamp(1 - q, 0, 1); let n = 0; while (n < 7 && q > C.to[n]) n++;
    let c = C.c[n]; const lo = n ? C.to[n - 1] : 0, hi = C.to[n] ?? 12, part = (q - lo) / (hi - lo);
    if (n < 7 && part > .74 && noise2(x, y, 21, 1409) > .47) c = mix(c, C.c[n + 1], .45); else if (n > 0 && part < .12 && noise2(x, y, 15, 1411) > .52) c = mix(c, C.c[n - 1], .32);
    // weed and leaves on the bed, in the shallow half; low light places over the deep
    if (n >= 1 && n <= 4) { const g = noise2(x, y, 38, 1413) * .7 + noise2(x, y, 11, 1415) * .3; if (g > C.weeds) c = mix(c, C.weed, g > C.weeds + .05 ? .34 : .18); }
    if (n >= 4) { const o = noise2(x + y * .4, y * 1.5, 74, 1417); if (o > .66) c = mix(c, C.c[n - 1], .3); else if (o < .28) c = mix(c, C.c[Math.min(7, n + 1)], .4); }
    return c; };
  const water = new Uint8Array(S * S);
  // The ground's picture lets a few dark dots of its water run over the edge; they belong to the river too.
  const spilt = (i, j, a, b) => { const D = shown ?? O.data, q = shown ? a : b * 4; if (D[q + 3] === 0 || !DARKS.has(D[q] << 16 | D[q + 1] << 8 | D[q + 2])) return false; for (const [u, v] of BESIDE) if (i + u >= 0 && j + v >= 0 && i + u < S && j + v < S && G.mat[back(i + u, j + v)] === MAT.fresh) return true; return false; };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const b = back(i, j), o = j * S + i, a = o * 4; let m = G.mat[b]; if (m > MAT.fresh) { if (!spilt(i, j, a, b)) continue; m = MAT.fresh; } const salt = m === MAT.sea; let shade = 0;
    if (salt) water[o] = 2; else { const D = shown ?? O.data, q = shown ? a : b * 4, v = D[q + 3] === 0 ? 1 : LOOK.get(D[q] << 16 | D[q + 1] << 8 | D[q + 2]); if (!v) { water[o] = 3; continue; } water[o] = 1; shade = v - 1; }
    const w = way(i, j, salt), s = sea && sea[a + 3] ? salty(i, j, w) : 0; if (s >= 1) { if (!salt) for (let q = 0; q < 4; q++) data[a + q] = sea[a + q]; continue; } if (salt && !sea) continue;
    const d = far(i, j), C = look(i, j), F = flow(i, j, d), x = i + X0, y = j + Y0; let c = colour(i, j, C, d, w, F);
    if (shade) c = mix(c, DARK, shade === 2 ? .5 : .26);
    if (C.ice >= .5 && !salt) { const e = d * T, r = (5 + noise2(x, y, 46, 1451) * 15 + (noise2(x, y, 9, 1452) - .5) * 4 - F[2] * 7) * (C.ice * 2 - 1); if (e < r) c = r - e < 1.6 ? R.ICE[1] : r - e < 3 ? R.ICE[5] : Math.abs(noise2(x, y, 27, 1453) - .5) < .012 ? R.ICE[2] : mix(R.ICE[4], R.ICE[3], noise2(x, y, 22, 1454) > .5 ? .25 : .6); }
    if (C.duck >= .5 && !salt) { const q = noise2(x, y, 60, 1711) * .6 + noise2(x, y, 13, 1712) * .4, lim = .55 + F[2] * .2 + s * .5 + clamp(d * T / 420, 0, .2) + (1 - C.duck) * .4; if (q > lim) { const t = hash(x >> 1, y >> 1, 1713); c = R.DUCKPOND[q < lim + .012 ? 2 : t > .93 ? 5 : t < .12 ? 3 : 4]; } }
    if (s > 0) c = mix(c, [sea[a], sea[a + 1], sea[a + 2]], s); data[a] = c[0]; data[a + 1] = c[1]; data[a + 2] = c[2]; data[a + 3] = 255; }
  // Strokes: long where the water runs, short and few and level where it stands. Those that begin next door run on into this square.
  const wet = (i, j) => G.mat[back(i, j)] <= MAT.fresh && !dry[back(i, j)], put = (i, j, c, k) => { if (i < 0 || j < 0 || i >= S || j >= S || water[j * S + i] % 3 === 0) return; const w = way(i, j, water[j * S + i] === 2); k *= 1 - (sea ? salty(i, j, w) : water[j * S + i] === 2 ? 1 : 0) * .8; if (water[j * S + i] === 2 && (!sea || w >= MOUTH)) return; const a = (j * S + i) * 4; for (let q = 0; q < 3; q++) data[a + q] = Math.round(data[a + q] + (c[q] - data[a + q]) * k); };
  const Z = 23, E = EDGE * T - 2; for (let b = Math.floor((Y0 - E) / Z) - 1; b <= (Y0 + S + E) / Z; b++) for (let a = Math.floor((X0 - E) / Z) - 1; a <= (X0 + S + E) / Z; a++) { const i = Math.round((a + .1 + hash(a, b, 1421) * .8) * Z - X0), j = Math.round((b + .1 + hash(a, b, 1422) * .8) * Z - Y0); if (i < -E || j < -E || i >= S + E || j >= S + E || !wet(i, j)) continue; const d = px[back(i, j)]; if (d < 9) continue; const [, , s] = flow(i, j), h = hash(a, b, 1423), C = look(i, j);
    if (s < .16) { if (h > .085 || d < 26) continue; const l = 7 + Math.floor(hash(a, b, 1424) * 12); for (let k = 0; k < l; k++) put(i + k, j + (k > l * .3 && k < l * .72 ? -1 : 0), C.glint, .2); if (h < .03) for (let k = 3; k < l - 1; k++) put(i + k - 2, j + 3, C.glint, .12); continue; }
    if (h > .12 + s * .33) continue; const l = Math.round(10 + s * 40 * (.35 + hash(a, b, 1425))), strong = hash(a, b, 1426) > .72; let x = i, y = j; for (let k = 0; k < l; k++) { const [u, v] = flow(x, y, 0); if (!u && !v) break; const e = Math.min(k, l - k) / l, X = Math.round(x), Y = Math.round(y); if (X < -E || Y < -E || X >= S + E || Y >= S + E || !wet(X, Y) || px[back(X, Y)] < 5) break; put(X, Y, C.glint, e < .14 ? .12 : strong ? .36 : .22); if (strong && e > .3) { const up = Math.abs(v) > Math.abs(u) ? 1 : 0; put(X + up, Y + 1 - up, C.c[7], .22); } x += u + wob(x + X0, y + Y0, 24, 1427) * .5 * Math.abs(v); y += v + wob(x + X0, y + Y0, 24, 1428) * .3 * Math.abs(u); } }
  return { data, water };
}
