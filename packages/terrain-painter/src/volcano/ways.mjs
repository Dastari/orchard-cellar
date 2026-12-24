/**
 * Ways of the volcanic land, made from its own rock and ash. They lie on any of its grounds and on the bank of the lava, and their colour stays within a step or two of the ash.
 * ashway: packed ash and grit, stones pushed to its sides, worn by feet. oldroad: a broken road of basalt, sawn from the columns of the cliffs: most slabs are gone or sunk, ash lies in the gaps. court: the same slabs, nearly all there.
 * Beside each other they run into one another: the slabs thin out over two or three tiles. A way over lava is a bridge of the same stone.
 * ways(O, V): V = { w, h, x0, y0, way(x, y), fire(x, y) } in tiles of the picture; keep: [x0, y0, x1, y1] in px; embers: rings of stones with fire in them beside the way, where the land burns anyway. Reads three tiles round a px.
 */
import { share, dist, noise2, fbm, wob, hash, mix, clamp, T } from '../ground/fields.mjs'; import { SIDE } from '../ground/square.mjs'; import { land } from '../ground/layers.mjs'; import { ASHES, BASALT } from './colours.mjs'; import { cos, hypot, sin } from '../ground/exact.mjs';
const A = ASHES.rgb, B = BASALT.rgb;
export const WAYS = ['ashway', 'oldroad', 'court'];
/** Tiles a square is painted beyond its rim. */
const MARGIN = 5;
/** How many of its slabs are still there. */
const STONE = { ashway: 0, oldroad: .8, court: 1 };
const SX = 27, SY = 22, FACE = mix(B[3], A[3], .42), EARTH = [mix(A[2], A[1], .15), mix(A[3], A[2], .4), mix(A[3], A[2], .06), mix(A[3], A[4], .3), mix(A[3], A[4], .62)];
/** Some slabs are as long as two: 1, the other half lies to the right, -1 to the left. */
const joined = (i, j) => { const starts = q => hash(q, j, 1503) > .64; return starts(i) && !(starts(i - 1) && !starts(i - 2)) ? 1 : starts(i - 1) && !(starts(i - 2) && !starts(i - 3)) ? -1 : 0; };
const [LOW, RED, HOT, PALE, CORE] = [[90, 18, 32], [166, 42, 28], [224, 86, 28], [255, 154, 44], [255, 189, 82]];
/** The slab at a place: tops of six-sided columns, cut flat. gap: px to its edge; nx, ny: which way that edge looks. */
function slab(x, y) {
  const r = Math.floor(y / SY), c = Math.floor(x / SX), P = []; let best = 0;
  for (let j = r - 1; j <= r + 1; j++) for (let i = c - 1; i <= c + 1; i++) { const p = (i + .25 + (j & 1) * .5 + (hash(i, j, 1501) - .5) * .5) * SX, q = (j + .5 + (hash(i, j, 1502) - .5) * .5) * SY, d = (p - x) * (p - x) + (q - y) * (q - y); if (P.length && d < P[best].d) best = P.length; P.push({ i, j, p, q, d }); }
  const o = P[best], pair = joined(o.i, o.j); let gap = 99, nx = 0, ny = 0; for (const e of P) { if (e === o || pair !== 0 && e.j === o.j && e.i === o.i + pair) continue; const l = Math.sqrt((e.p - o.p) * (e.p - o.p) + (e.q - o.q) * (e.q - o.q)), g = (e.d - o.d) / (2 * l); if (g < gap) { gap = g; nx = (e.p - o.p) / l; ny = (e.q - o.q) / l; } }
  const m = pair === 0 ? null : P.find(e => e.j === o.j && e.i === o.i + pair), cx = m ? (o.p + m.p) / 2 : o.p, cy = m ? (o.q + m.q) / 2 : o.q, own = pair < 0 ? o.i - 1 : o.i; return { cx, cy, a: x - cx, b: y - cy, gap, nx, ny, t: n => hash(own, o.j, 1510 + n) };
}
export function ways(O, V) {
  const { w, h, x0, y0 } = V, W = w * T, H = h * T, X0 = x0 * T, Y0 = y0 * T, [KX, KY, KW, KH] = V.keep ?? [0, 0, W, H], near = 48, ax = Math.max(0, KX - near), ay = Math.max(0, KY - near), bx = Math.min(W, KW + near), by = Math.min(H, KH + near);
  const is = (x, y) => V.way(x, y) !== null, F = share(w, h, is), D = new Float32Array(W * H).fill(-33), S = new Float32Array(W * H), stone = new Uint8Array(W * H), at = (i, j) => clamp(j, 0, H - 1) * W + clamp(i, 0, W - 1);
  const put = (i, j, c, k = 1) => { if (i < 0 || j < 0 || i >= W || j >= H) return; const q = (j * W + i) * 4, P = O.data; for (let z = 0; z < 3; z++) P[q + z] += (c[z] - P[q + z]) * k; P[q + 3] = 255; }, mul = (i, j, k) => { if (i < 0 || j < 0 || i >= W || j >= H) return; const q = (j * W + i) * 4, P = O.data; P[q] *= k; P[q + 1] *= k; P[q + 2] *= k + (1 - k) * .25; };
  // how much of the old road is left round a tile
  const whole = new Map(), left = (x, y) => { const k = x * 512 + y; let v = whole.get(k); if (v === undefined) { let n = 0, s = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = V.way(x + a, y + b); if (q === null) continue; const f = a && b ? 1 : a || b ? 2 : 4; n += f; s += STONE[q] * f; } whole.set(k, v = n ? s / n : 0); } return v; };
  const leftAt = (i, j) => { const u = i / T - .5, v = j / T - .5, a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b, m = [[a, b, (1 - p) * (1 - q)], [a + 1, b, p * (1 - q)], [a, b + 1, (1 - p) * q], [a + 1, b + 1, p * q]]; let n = 0, s = 0; for (const [x, y, k] of m) if (is(x, y)) { n += k; s += left(x, y) * k; } return n ? s / n : 0; };
  const bridge = (x, y) => is(x, y) && V.fire(x, y);
  let any = false;
  for (let j = ay; j < by; j++) for (let i = ax; i < bx; i++) { const o = j * W + i; if (F[o] <= 0) continue; const x = i + X0, y = j + Y0, s = S[o] = leftAt(i, j); any = true;
    D[o] = dist(F[o]) - 3.5 + (wob(x, y, 74, 1401) * 16 + wob(x, y, 21, 1402) * 8) * (1 - s * .35) + wob(x, y, 6, 1403) * 2.2; if (V.fire(i >> 5, j >> 5) && is(i >> 5, j >> 5)) D[o] = Math.max(D[o], 12); }
  if (!any) return O;
  const on = (i, j) => D[at(i, j)] > 0;
  // stones that feet and carts have pushed aside
  const pebble = (i, j, r, t) => { for (let b = -r; b <= r; b++) for (let a = -r - 1; a <= r + 1; a++) { const e = (a * a) / ((r + .9) * (r + .9)) + (b * b) / ((r + .2) * (r + .2)); if (e > 1) continue; const l = a + b * 1.4; put(i + a, j + b, l < -r * .7 ? mix(B[4], A[4], .3) : l < r * .5 ? mix(B[3], A[3], t) : mix(B[2], A[1], .3)); } for (let a = -r; a <= r + 1; a++) mul(i + a, j + r + 1, .66); };
  for (let b = Math.floor((ay + Y0) / 8); b * 8 < by + Y0; b++) for (let a = Math.floor((ax + X0) / 8); a * 8 < bx + X0; a++) { const x = Math.floor((a + hash(a, b, 1411)) * 8), y = Math.floor((b + hash(a, b, 1412)) * 8), i = x - X0, j = y - Y0; if (i < 4 || j < 4 || i >= W - 4 || j >= H - 4) continue; const e = -D[j * W + i]; if (e < 0 || e > 13 || V.fire(i >> 5, j >> 5)) continue; const k = noise2(x, y, 34, 1413) * .8 + .2 - e * .028; if (hash(a, b, 1414) > k * .85) continue; const g = hash(a, b, 1415); pebble(i, j, g > .93 ? 4 : g > .7 ? 3 : g > .32 ? 2 : 1, hash(a, b, 1416) * .6); }
  // the packed ash
  const earth = (x, y, e) => { const k = fbm(x, y, 40, 1421), q = noise2(x, y * 1.6, 4.6, 1423); return q > .9 ? EARTH[4] : q < .085 ? EARTH[0] : e < 3 ? EARTH[1] : k > .57 ? EARTH[3] : k < .41 ? EARTH[1] : EARTH[2]; };
  for (let j = ay; j < by; j++) for (let i = ax; i < bx; i++) { const e = D[j * W + i]; if (e <= 0) continue; const x = i + X0, y = j + Y0; let c = earth(x, y, e);
    if (!on(i, j - 1) || !on(i - 1, j)) c = mix(A[1], A[2], .3); else if (!on(i, j - 3) || !on(i - 2, j)) c = mix(EARTH[1], A[1], .35); else if (!on(i, j + 1) || !on(i + 1, j)) c = EARTH[3];
    // two lines where most feet go
    const f = dist(F[j * W + i]) - 17 - wob(x, y, 66, 1431) * 7; if (S[j * W + i] < .55 && Math.abs(f) < 4 && noise2(x, y, 44, 1432) > .42) c = mix(c, Math.abs(f) < 2.6 + wob(x, y, 7, 1433) ? EARTH[1] : EARTH[3], .55);
    put(i, j, c); }
  // footprints, along the way
  const runs = (x, y) => { let s = 0, u = 0; for (let n = 1; n < 4; n++) { s += (is(x + n, y) ? 1 : 0) + (is(x - n, y) ? 1 : 0); u += (is(x, y + n) ? 1 : 0) + (is(x, y - n) ? 1 : 0); } return s >= u; };
  for (let b = Math.floor((ay + Y0) / 13); b * 13 < by + Y0; b++) for (let a = Math.floor((ax + X0) / 13); a * 13 < bx + X0; a++) { const x = Math.floor((a + hash(a, b, 1441) * .8) * 13), y = Math.floor((b + hash(a, b, 1442) * .8) * 13), i = x - X0, j = y - Y0; if (i < 4 || j < 4 || i >= W - 6 || j >= H - 6 || D[j * W + i] < 9 || S[j * W + i] > .6 || hash(a, b, 1443) > .46) continue; const side = runs(i >> 5, j >> 5), [p, q] = side ? [4, 2] : [2, 4]; for (let v = 0; v < q; v++) for (let u = 0; u < p; u++) put(i + u, j + v, mix(A[2], A[1], .2), .8); for (let u = 0; u < p; u++) put(i + u, j + q, EARTH[4], .5); }
  // the slabs
  for (let j = ay; j < by; j++) for (let i = ax; i < bx; i++) { const o = j * W + i; if (D[o] < -5 || S[o] <= .02 && !bridge(i >> 5, j >> 5)) continue; const x = i + X0, y = j + Y0, p = slab(x, y), m = at(Math.round(p.cx) - X0, Math.round(p.cy) - Y0), over = bridge(clamp(Math.round(p.cx) - X0, 0, W - 1) >> 5, clamp(Math.round(p.cy) - Y0, 0, H - 1) >> 5), s = over ? 1 : S[m], d = D[m]; if (d < (s > .9 ? 1 : 4) + p.t(1) * 5) continue;
    // whole groups are gone, others hold together
    const holds = noise2(p.cx, p.cy, 62, 1451) * .72 + p.t(2) * .28, need = s > .9 ? .12 + (d < 14 ? .12 : 0) : 1.02 - s * .82 + (d < 13 ? .07 : 0); if (!over && holds < need) continue;
    const loose = s > .9 ? .8 : 1 + p.t(3) * 1.4; if (p.gap < loose) continue; const low = p.t(4) > .8, g = p.gap - loose, lit = -(p.nx * .6 + p.ny * .8), tilt = (p.a * (p.t(5) - .5) + p.b * (p.t(6) - .5)) / 11, worn = clamp((d - 14) / 20, 0, 1);
    let c = mix(FACE, p.t(7) > .5 ? B[4] : B[2], (Math.abs(p.t(7) - .5) * .3 + (low ? .16 : 0)) * (s > .9 ? .6 : 1)); c = mix(c, tilt > 0 ? B[4] : B[2], Math.min(.2, Math.abs(tilt) * .22)); if (noise2(x, y, 4.4, 1452) > .86) c = mix(c, B[2], .4); else if (noise2(x, y, 26, 1453) > .6) c = mix(c, A[4], .1);
    if (p.t(8) > .62) { const t = p.t(9) * 3.14, k = p.a * cos(t) + p.b * sin(t) + wob(x, y, 9, 1454) * 3; if (Math.abs(k) < .75) c = mix(B[1], B[2], .45); else if (k > 0 && k < 1.8) c = mix(c, B[4], .22); }
    if (g < 1.15) c = low ? (lit > .25 ? B[1] : lit < -.25 ? mix(FACE, B[4], .3) : mix(FACE, B[2], .5)) : lit > .25 ? mix(FACE, B[4], .55 - worn * .2) : lit < -.25 ? mix(B[2], B[1], .35) : mix(FACE, B[2], .45); else if (g < 2.2 && lit < -.25 && !low) c = mix(FACE, B[2], .6);
    // ash blown over it, from one side
    const ash = noise2(x, y, 30, 1461) * .62 + noise2(x, y, 9, 1462) * .3 + clamp(tilt, -1, 1) * .07 + (d < 9 ? .07 : 0) + (low ? .04 : 0), much = over ? .67 : s > .9 ? .64 : .53; if (ash > much) { if (ash > much + .035) continue; c = mix(c, EARTH[2], .55); }
    put(i, j, c); stone[o] = 1; }
  spans(V, is, W, H, X0, Y0, put, mul);
  // now and then a ring of stones with an ember in it, just beside the way: they show it at night
  const rim = (x, y) => is(x, y) && !bridge(x, y) && V.way(x, y) !== 'court' && [[0, -1], [0, 1], [-1, 0], [1, 0]].some(([a, b]) => !is(x + a, y + b));
  if (V.embers !== false) for (let v = Math.floor((ay / T + y0) / 3); v * 3 < by / T + y0; v++) for (let u = Math.floor((ax / T + x0) / 3); u * 3 < bx / T + x0; u++) { if (hash(u, v, 1491) > .3) continue; const n0 = Math.floor(hash(u, v, 1492) * 9), found = [0, 1, 2, 3].map(k => (n0 + k * 2) % 9).map(k => [u * 3 + k % 3 - x0, v * 3 + Math.floor(k / 3) - y0]).find(([x, y]) => rim(x, y)); if (!found) continue; const [x, y] = found;
    const side = [[0, -1], [0, 1], [-1, 0], [1, 0]].find(([a, b]) => !is(x + a, y + b)); let i = x * T + 16, j = y * T + 16, n = 0; while (n < 60 && D[at(i, j)] > -4) { i += side[0]; j += side[1]; n++; } let near = false; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (V.fire((i >> 5) + a, (j >> 5) + b)) near = true; if (near || n === 60) continue;
    for (const [a, b, r] of [[-9, -3, 2], [-4, -6, 2], [3, -6, 1], [8, -4, 3]]) pebble(i + a, j + b, r, .2);
    for (let b = -4; b <= 5; b++) for (let a = -7; a <= 7; a++) { const e = hypot(a / 7, (b - .4) / 4.6) + (hash(i + a + X0, j + b + Y0, 1493) - .5) * .5; if (e > 1) continue; const c = e > .84 ? LOW : e > .62 ? RED : e > .4 ? HOT : e > .2 ? PALE : CORE; put(i + a, j + b, hash(i + a + X0, j + b + Y0, 1494) > .84 && e > .25 ? mix(B[0], LOW, .4) : c); }
    for (const [a, b, r] of [[-9, 3, 1], [-4, 7, 2], [3, 7, 3], [9, 3, 2]]) pebble(i + a, j + b, r, .2); }
  for (let j = ay; j < by; j++) for (let i = ax; i < bx; i++) { if (stone[j * W + i] || D[j * W + i] < -6) continue; if (stone[at(i, j - 1)]) mul(i, j, .68); else if (stone[at(i - 1, j)] || stone[at(i, j - 2)]) mul(i, j, .82); }
  return O;
}
/** The ways of one square, laid over its finished ground: 512 x 512 px, RGBA. wayAt(x, y): a name of WAYS or null, asked MARGIN tiles round the square. */
export function overWays(data, x0, y0, wayAt) {
  const N = SIDE + MARGIN * 2, W = N * T, a = MARGIN * T, b = a + SIDE * T, line = SIDE * T * 4, O = { width: W, height: W, data: new Uint8ClampedArray(W * W * 4) }, from = y => ((y + a) * W + a) * 4;
  for (let y = 0; y < SIDE * T; y++) O.data.set(data.subarray(y * line, (y + 1) * line), from(y));
  ways(O, { w: N, h: N, x0: x0 - MARGIN, y0: y0 - MARGIN, keep: [a, a, b, b], way: (x, y) => wayAt(x + x0 - MARGIN, y + y0 - MARGIN), fire: () => false, embers: false });
  for (let y = 0; y < SIDE * T; y++) data.set(O.data.subarray(from(y), from(y) + line), y * line);
  return data;
}
/** A small piece of a way on ash, for the picture of a brush: w x h tiles, the way two tiles wide from side to side. */
export function waySample(name, w, h) {
  const N = w + MARGIN * 2, M = h + MARGIN * 2, a = MARGIN * T, line = w * T * 4, O = { width: N * T, height: M * T, data: new Uint8ClampedArray(N * M * T * T * 4) }, keep = [a, a, a + w * T, a + h * T], mid = MARGIN + (h >> 1);
  land(O, { w: N, h: M, x0: 0, y0: 0, keep, ground: () => 'ash' }); ways(O, { w: N, h: M, x0: 0, y0: 0, keep, way: (x, y) => y === mid || y === mid - 1 ? name : null, fire: () => false, embers: false });
  const data = new Uint8ClampedArray(h * T * line); for (let y = 0; y < h * T; y++) { const o = ((y + a) * N * T + a) * 4; data.set(O.data.subarray(o, o + line), y * line); } return { width: w * T, height: h * T, data };
}
/** Bridges from bank to bank, level ones: a row of kerb stones on both sides, a face of columns below the near one, its shade on the lava. */
function spans(V, is, W, H, X0, Y0, put, mul) {
  const { w, h } = V, over = (x, y) => is(x, y) && V.fire(x, y);
  /** The deck reaches one tile onto the land on both sides. */
  const deck = (x, y) => over(x, y) || is(x, y) && (over(x - 1, y) || over(x + 1, y));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (!deck(x, y)) continue;
    const top = !deck(x, y - 1), low = !deck(x, y + 1), i0 = x * T, j0 = y * T, last = !deck(x + 1, y), first = !deck(x - 1, y);
    if (low) { for (let i = 0; i < T; i++) { const X = i0 + i + X0, n = Math.floor((X + 3) / 9), u = X + 3 - n * 9, len = 13 + Math.floor(hash(n, y + Y0, 1481) * 6), hot = V.fire(x, y + 1); if (!hot) { mul(i0 + i, j0 + T, .6); mul(i0 + i, j0 + T + 1, .7); mul(i0 + i, j0 + T + 2, .85); continue; } for (let j = 0; j < len; j++) put(i0 + i, j0 + T + j, j > len - 3 ? (j === len - 1 ? [166, 42, 28] : mix(B[1], [166, 42, 28], .45)) : u < 1 ? B[0] : u < 3 ? B[3] : u < 6 ? B[2] : B[1]); for (let j = len; j < len + 7; j++) mul(i0 + i, j0 + T + j, .62); } }
    for (const [is0, from] of [[top, 0], [low, T - 9]]) { if (!is0) continue; for (let j = 0; j < 9; j++) for (let i = 0; i < T; i++) { const X = i0 + i + X0, n = Math.floor(X / 17), u = X - n * 17, t = hash(n, y + Y0 + from, 1482), gone = t > .88 && !first && !last; if (gone) { if (j === 0 || j === 8) mul(i0 + i, j0 + from + j, .8); continue; } const c = u < 1 ? B[1] : j === 0 ? mix(B[4], B[3], .3) : j < 5 ? mix(FACE, t > .5 ? B[4] : B[2], t * .22) : j === 5 ? mix(B[3], B[2], .4) : j < 8 ? B[2] : B[0]; put(i0 + i, j0 + from + j, u === 1 && j < 5 ? mix(c, B[4], .4) : c); } if (from === 0) for (let i = 0; i < T; i++) mul(i0 + i, j0 + 9, .72); }
  }
  // a short pillar of rock at each corner
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (!deck(x, y)) continue; for (const [end, i] of [[!deck(x - 1, y), 1], [!deck(x + 1, y), T - 13]]) { if (!end) continue; for (const [is0, j] of [[!deck(x, y - 1), 8], [!deck(x, y + 1), T + 1]]) if (is0) post(x * T + i, y * T + j, put, mul, x + X0, y); } }
}
function post(i, j, put, mul) { for (let b = -21; b <= 0; b++) for (let a = 0; a < 12; a++) { if ((a === 0 || a === 11) && (b === -21 || b === 0)) continue; const top = b < -15; put(i + a, j + b, a === 0 || a === 11 || b === 0 ? B[0] : top ? (b === -21 || b === -20 ? B[4] : b === -16 ? B[1] : mix(FACE, B[4], .3)) : a < 4 ? B[4] : a < 8 ? B[3] : B[1]); } for (let a = 1; a < 15; a++) { mul(i + a, j + 1, .6); mul(i + a, j + 2, .78); } }
