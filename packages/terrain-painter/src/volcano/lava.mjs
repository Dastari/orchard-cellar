/**
 * Lava as a water of its own: bank, pool outline, river, and the fall. Lies over the grounds of families/ground.
 * lava(O, V): V = { w, h, x0, y0, lava(x, y), lake?(x, y) } in tiles of the picture. The edge follows the cells through the same soft field as every water, and stays within the leash, so feet stop where the bank is.
 */
import { share, dist, square, round, leash, noise2, wob, hash, mix, T } from '../ground/fields.mjs'; import { cell } from '../ground/grounds.mjs'; import { pnoise, clamp } from '../cliffs/core.mjs'; import { BASALT, EMBER, SKIN } from './colours.mjs';
const B = BASALT.rgb, E = EMBER.rgb, S = SKIN.rgb, HOT = [E[0], E[1], [195, 64, 28], E[2], [240, 120, 31], E[3], [255, 189, 82], E[4]];
/** Molten stone at a place: big slow shapes, bright veins. calm: a lake, its swirls lie flat; otherwise they run down the river. */
const melt = (x, y, k) => k <= 0 ? flow(x, y, false) : k >= 1 ? flow(x, y, true) : Math.round(flow(x, y, false) * (1 - k) + flow(x, y, true) * k);
const flow = (x, y, calm) => { const u = calm ? x * .62 : x * 1.15, v = calm ? y * 1.25 : y * .5, a = noise2(u, v, 30, 911), b = noise2(u, v, 12, 912), r = Math.abs(noise2(u, v, 24, 913) - .5), q = a * .7 + b * .3, s = noise2(u, v, 58, 914), open = r < .045 * (s - .42) * 5; return s > .42 && open ? (r < .02 * (s - .42) * 5 ? 7 : 6) : s > .42 && r < .075 * (s - .42) * 5 ? 5 : q > .64 ? 4 : q > .42 ? 3 : q > .31 ? 2 : 1; };
export function lava(O, V) {
  const { w, h, x0, y0 } = V, W = w * T, H = h * T, is = (x, y) => !!V.lava(x, y), F = share(w, h, is), Q = square(w, h, is), N = round(w, h, is), D = new Float32Array(W * H).fill(-99), put = (o, c, k = 1) => { const q = o * 4, A = O.data; for (let z = 0; z < 3; z++) A[q + z] += (c[z] - A[q + z]) * k; A[q + 3] = 255; };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const o = j * W + i, f = F[o]; let d = f <= 0 ? -33 : f >= 1 ? 33 : dist(f); if (d > -32 && d < 32) d = leash(d + wob(i + x0 * T, j + y0 * T, 27, 921) * 3.4 + wob(i + x0 * T, j + y0 * T, 8, 922) * 1.4, Q[o]); const n = N[o]; if (n) d = Q[o] > 0 ? Math.max(d, n) : Math.min(d, n); D[o] = d; }
  // how far the middle of a wide pool is from its bank, tile by tile
  const FAR = (tx, ty) => { let m = 4; for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) if (!is(tx + a, ty + b)) m = Math.min(m, Math.sqrt(a * a + b * b)); return m; }, far = new Float32Array((w + 1) * (h + 1)); for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) far[y * (w + 1) + x] = FAR(x, y);
  const soft = f => { const w1 = w + 1; return (i, j) => { const u = clamp(i / T - .5, 0, w - 1), v = clamp(j / T - .5, 0, h - 1), a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b, o = b * w1 + a; return (f[o] * (1 - p) + f[o + 1] * p) * (1 - q) + (f[o + w1] * (1 - p) + f[o + w1 + 1] * p) * q; }; };
  const flat = new Float32Array((w + 1) * (h + 1)); if (V.lake) for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) { let n = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (V.lake(x + a, y + b)) n++; flat[y * (w + 1) + x] = clamp(n / 25 * 1.5 - .25, 0, 1); } const calmAt = soft(flat);
  const mid = (i, j) => { const u = clamp(i / T - .5, 0, w - 1), v = clamp(j / T - .5, 0, h - 1), a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b, o = b * (w + 1) + a; return ((far[o] * (1 - p) + far[o + 1] * p) * (1 - q) + (far[o + w + 1] * (1 - p) + far[o + w + 2] * p) * q) * T; };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const o = j * W + i, d = D[o], x = i + x0 * T, y = j + y0 * T; if (d < -32) continue; const still = d > 0 && V.lake ? calmAt(i, j) : 0, calm = still > .5;
    if (d <= 0) { // the bank: a levee of broken crust, red where the heat comes through, then ash that glows a little
      const e = -d, wide = 8 + noise2(x, y, 22, 931) * 9, k = cell(x, y, 9, 932, .85), t = hash(k.a, k.b, 933);
      if (e < wide) { let c; if (e < 1.3) c = E[1]; else if (e < 2.4) c = E[0]; else if (k.gap < 1) c = e < wide * .75 && t > .35 ? E[e < 6 ? 1 : 0] : B[0]; else { const l = (x - k.cx) + (y - k.cy); c = l < -4 ? B[4] : l < -1 ? B[3] : t > .55 ? B[2] : B[1]; } put(o, c); }
      else if (e < wide + 1.2) put(o, B[0], .75); else if (e < 21 + wob(x, y, 14, 934) * 4) put(o, E[0], .24); else if (e < 30 + wob(x, y, 14, 934) * 4) put(o, E[0], .1);
      continue; }
    // the far bank throws a dark edge on the lava, the near one a bright line
    let n = 0; for (let q = 1; q <= 5; q++) if (j >= q && D[o - q * W] <= 0) { n = q; break; } if (n) { put(o, n < 3 ? E[0] : n < 5 ? E[1] : HOT[2]); continue; }
    let c = HOT[melt(x, y, still)]; if (d < 2.4) c = E[4]; else if (d < 4.6 && noise2(x, y, 8, 935) > .4) c = E[3];
    // cooled skin: plates that hang together at the bank and drift apart further out
    const u = calm ? x * .8 : x, v = calm ? y * 1.15 : y * .72, m = Math.max(d, d > 14 ? mid(i, j) : 0), p = cell(u, v, 21, 941, .8), t = hash(p.a, p.b, 942), patch = noise2(x, y, 74, 943), likely = clamp(1.02 - m / 62 + (patch - .5) * 2.1, 0, .96); if (t < likely * Math.min(1, Math.abs(still * 2 - 1) * 2.5) && d > 3) { const g = p.gap - (m > 26 ? 2.4 : .6) - noise2(x, y, 7, 944) * 1.6;
      if (g > 0) { const l = (u - p.cx) + (v - p.cy), rope = ((l * .8 + wob(x, y, 13, 945) * 4) % 7 + 7) % 7; c = g < 1 ? E[1] : g < 2.2 ? E[0] : l < -7 && g < 5 ? S[4] : rope < 1.3 ? S[1] : t > likely * .55 ? S[2] : S[3]; } }
    put(o, c); }
  return { D, W, H };
}
/** Lava over a wall, from the lip y0 to the foot y1, between x0 and x1 (px of the picture; ox, oy: its place on the map). sea: it ends in the water, with steam. */
export function lavafall(O, x0, x1, y0, y1, { ox = 0, oy = 0, seed = 1, sea = false } = {}) {
  const W = O.width, H = O.height, put = (x, y, c, k = 1) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return; const q = (y * W + x) * 4, A = O.data; for (let z = 0; z < 3; z++) A[q + z] += (c[z] - A[q + z]) * k; A[q + 3] = 255; }, N = (x, y, s) => pnoise(x, y, 4096, seed + s), w = x1 - x0;
  // three or four streams with a rib of rock between them, all bound together again at the foot
  const ribs = Array.from({ length: Math.round(w / 66) }, (_, k, n = Math.round(w / 66)) => ({ x: x0 + (k + 1) * w / (n + 1) + (hash(k, seed, 1) - .5) * 26, w: 10 + hash(k, seed, 2) * 9, a: .1 + hash(k, seed, 3) * .22, b: .62 + hash(k, seed, 4) * .16 }));
  for (let y = y0 - 12; y < y1 + 2; y++) for (let x = x0 - 6; x < x1 + 6; x++) { const X = x + ox, Y = y + oy, v = (y - y0) / (y1 - y0), l = x0 + N(Y / 12, 1, 1) * 8 - 3, r = x1 - N(Y / 12, 5, 2) * 8 + 3; if (x < l || x > r) continue; const e = Math.min(x - l, r - x);
    const sway = N(X / 15, Y / 60, 3) * 9, a = N((X + sway) / 5, Y / 46 + N(X / 9, 0, 4) * 4, 5), b = N(X / 11, Y / 17, 6); let t = a > .74 ? 7 : a > .62 ? 5 : a > .44 ? 4 : a > .3 ? 3 : a > .17 ? 2 : 1; if (b > .74) t = Math.max(0, t - 2); let c = HOT[t];
    const lip = y - y0 + (N(X / 13, 2, 7) - .5) * 13; if (lip < -3) c = HOT[Math.min(5, t)]; else if (lip < 1 + N(X / 5, 4, 7) * 4) c = HOT[N(X / 9, 3, 7) > .4 ? 7 : 6];
    // scabs of cooled crust that ride down
    if (v > .05) { const s = N((X + sway) / 13, Y / 26, 8); if (s > .72) c = s > .745 ? (N(X / 5, Y / 4, 9) > .6 ? S[3] : S[2]) : E[0]; }
    for (const q of ribs) { const i = x - q.x, n = Math.floor((i + q.w) / 9), top = q.a + hash(n, seed + Math.round(q.x), 13) * .3, end = q.b + hash(n, seed + Math.round(q.x), 14) * .2; if (n < 0 || n > q.w * 2 / 9 || v < top || v > end) continue; const f = i + q.w - n * 9; c = f < 1 ? B[0] : v < top + .06 ? B[5] : f < 3.4 ? B[4] : f < 6.6 ? B[3] : B[1]; if (v > end - .035) c = E[1]; }
    if (e < 1.4) c = B[0]; else if (e < 3) c = E[0]; else if (e < 5) c = E[1]; put(x, y, c); }
  // foot: a boiling heap, spatter, crust pushed outwards. In the sea: pillows of black stone, foam and steam
  const cx = (x0 + x1) / 2, foot = sea ? 22 : 26; for (let y = -9; y < foot; y++) for (let x = -w * .6; x < w * .6; x++) { const X = cx + x + ox, Y = y1 + y + oy, dd = (x / (w * .56)) * (x / (w * .56)) + (y / foot) * (y / foot), d = Math.sqrt(dd) + (N(X / 10, Y / 6, 11) - .5) * .4; if (d > 1) continue; const q = N(X / 7, Y / 4, 12), k = cell(X, Y * 1.3, 13, 951, .8), t = hash(k.a, k.b, 952);
    if (sea) { if (d > .93) put(cx + x, y1 + y, [242, 253, 255]); else if (d > .84) put(cx + x, y1 + y, q > .5 ? [180, 234, 251] : [242, 253, 255]); else if (k.gap < 1.6) put(cx + x, y1 + y, HOT[d < .5 ? 6 : d < .7 ? 4 : 2]); else { const l = (X - k.cx) + (Y * 1.3 - k.cy); put(cx + x, y1 + y, l < -5 ? B[4] : l < -1 ? B[3] : l < 5 ? B[2] : B[1]); } }
    else { const z = d + (N(X / 5, Y / 5, 13) - .5) * .5; if (z < .45) put(cx + x, y1 + y, HOT[q > .4 ? 7 : 6]); else if (z < .66) put(cx + x, y1 + y, HOT[q > .45 ? 6 : 5]); else if (z < .84) put(cx + x, y1 + y, HOT[q > .5 ? 5 : 4]); else if (q > .5) put(cx + x, y1 + y, HOT[4]); } }
  for (let k = 0; k < w / 7; k++) { const x = x0 + hash(k, seed, 21) * w, y = y1 - 4 - hash(k, seed, 22) * 22; put(x, y, HOT[7]); put(x + 1, y, HOT[5]); put(x, y + 1, HOT[4]); }
}
/** Steam over the sea where lava comes in: soft round puffs in three flat tones. Drawn last. */
export function steam(O, x0, x1, y, { seed = 1, n = 16 } = {}) { const P = [[92, 88, 112], [138, 134, 156], [184, 182, 198]], W = O.width; for (let k = 0; k < n; k++) { const v = k / n, r = 9 + hash(k, seed, 31) * 11 + v * 9, cx = x0 + hash(k, seed, 32) * (x1 - x0) + v * 30, cy = y + 6 - v * 54 - hash(k, seed, 33) * 12, a = .5 * (1 - v * .75); for (let j = Math.floor(-r); j <= r; j++) for (let i = Math.floor(-r); i <= r; i++) { const d = Math.sqrt(i * i + j * j) + (pnoise((cx + i) / 6, (cy + j) / 6, 4096, seed) - .5) * 7; if (d > r) continue; const X = Math.round(cx + i), Y = Math.round(cy + j); if (X < 0 || Y < 0 || X >= W || Y >= O.height) continue; const c = P[i + j < -r * .5 ? 2 : i + j < r * .5 ? 1 : 0], q = (Y * W + X) * 4; for (let z = 0; z < 3; z++) O.data[q + z] += (c[z] - O.data[q + z]) * a; } } }
