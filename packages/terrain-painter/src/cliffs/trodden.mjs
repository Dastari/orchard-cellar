/**
 * A trodden way over any ground, from marks on the map: trail.mjs, tile by tile. Feet darken the ground; where many go, the earth below shows in patches; grass, stones and snow come back in from both sides.
 * A marked tile joins the marked tiles beside it (also at a corner where nothing else joins them) into one soft line, 1 to 1.6 tiles wide. So whoever paints a way only says where it goes. Every colour comes from the ground it lies on.
 * trodden(D, { x0, y0, on, ground, level }): lays the ways on D, a painted ground square of 16 x 16 tiles (512 x 512 px). on(x, y): is there a way on this map tile? ground(x, y): its ground. level(x, y): its height; ways join over one step, for ramps and slopes, never over more, and nothing runs over a rim beside them.
 * All of it is asked up to REACH tiles round the square. VERSION goes up with every change of a px. Same place, same way, in every square.
 */
import { clamp, hash, hypot, pnoise } from './core.mjs'; import { TRODDEN } from './trodden-ramps.mjs';
export const REACH = 4, VERSION = 1;
const N = 16, SIZE = 512, EDGE = 8, SEED = 13, colours = new Map(), ramp = t => t.split(' ').map(h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)));
/** Grounds of the plain painter that have another name in the layered one. */
const SAME = { sand: 'beach', dsand: 'desert', path: 'dirt', field: 'dirt' };
const look = g => { const n = SAME[g] ?? g; let c = colours.get(n); if (!c) { const [share, bare, stone, cold] = TRODDEN[n] ?? TRODDEN.grass; colours.set(n, c = { share, bare: ramp(bare), stone: ramp(stone), cold: cold === 1 }); } return c; };
const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]], CORNERS = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
/** The way through one tile: pieces of line from its edges, in map px. [[from, bend, to, thin]]; thin: it ends there. */
function pieces(x, y, joined, marked) {
  const cx = x * 32 + 16, cy = y * 32 + 16, mid = [cx, cy], to = SIDES.filter(([a, b]) => joined(x, y, x + a, y + b)).map(([a, b]) => [cx + a * 16, cy + b * 16]);
  for (const [a, b] of CORNERS) if (joined(x, y, x + a, y + b) && !marked(x + a, y) && !marked(x, y + b)) to.push([cx + a * 16, cy + b * 16]);
  if (to.length === 0) return [[[cx - 7, cy], mid, [cx + 7, cy], 1]];
  if (to.length === 1) return [[to[0], mid, mid, 1]];
  if (to.length === 2) return [[to[0], mid, to[1], 0]];
  return to.map(e => [e, mid, mid, 0]);
}
/** The line wanders a little to both sides, by its place on the map. */
const bent = (X, Y) => [X + (pnoise(X / 61, Y / 61, 4096, SEED + 1) - .5) * 26, Y + (pnoise(X / 61, Y / 61, 4096, SEED + 2) - .5) * 22];
const along = ([A, B, C], t) => { const u = 1 - t; return bent(A[0] * u * u + 2 * B[0] * u * t + C[0] * t * t, A[1] * u * u + 2 * B[1] * u * t + C[1] * t * t); };
const wide = (X, Y) => (17 + pnoise(X / 83, Y / 83, 4096, SEED + 3) * 10) * (.6 + pnoise(X / 41, Y / 41, 4096, SEED + 5) * .62);
export function trodden(D, { x0, y0, on, ground, level = () => 0 }) {
  const M = N + REACH * 2, known = new Int16Array(M * M).fill(-99), at = (x, y) => { const i = x - x0 + REACH, j = y - y0 + REACH; if (i < 0 || j < 0 || i >= M || j >= M) return -99; const o = j * M + i; if (known[o] === -99) known[o] = on(x, y) ? level(x, y) + 32 : -98; return known[o]; }, marked = (x, y) => at(x, y) > -90, joined = (x, y, a, b) => marked(a, b) && marked(x, y) && Math.abs(at(x, y) - at(a, b)) < 2;
  const ways = []; for (let y = y0 - 3; y < y0 + N + 3; y++) for (let x = x0 - 3; x < x0 + N + 3; x++) if (marked(x, y)) { const L = pieces(x, y, joined, marked); ways.push({ x, y, L }); }
  if (!ways.length) return D;
  // how near is the middle of the way: 0 there, 1 at its usual edge
  const W = SIZE + EDGE * 2, X0 = x0 * 32 - EDGE, Y0 = y0 * 32 - EDGE, R = new Float32Array(W * W).fill(9), high = new Map(), heightOf = (x, y) => { const k = (y - y0) * 64 + x - x0; let h = high.get(k); if (h === undefined) high.set(k, h = level(x, y) + 32); return h; };
  const spot = (X, Y, z, x, y) => { const r = z * 1.75, own = at(x, y), t0 = Math.max(0, Math.ceil(Y - Y0 - r)), t1 = Math.min(W - 1, Math.floor(Y - Y0 + r)), l0 = Math.max(0, Math.ceil(X - X0 - r)), l1 = Math.min(W - 1, Math.floor(X - X0 + r)); for (let j = t0; j <= t1; j++) for (let i = l0; i <= l1; i++) { const d = hypot(i + X0 - X, j + Y0 - Y) / z, o = j * W + i; if (d >= R[o]) continue; const tx = i + X0 >> 5, ty = j + Y0 >> 5; if ((tx !== x || ty !== y) && !joined(x, y, tx, ty) && heightOf(tx, ty) !== own) continue; R[o] = d; } };
  for (const { x, y, L } of ways) {
    for (const p of L) for (let i = 0; i <= 12; i++) { const t = i / 12, [X, Y] = along(p, t); spot(X, Y, wide(X, Y) * (p[3] && p[1] === p[2] ? 1 - t * .45 : 1), x, y); }
    // four marked tiles in a square: the place between them is trodden too
    if (joined(x, y, x + 1, y) && joined(x, y, x, y + 1) && joined(x, y, x + 1, y + 1)) { const [X, Y] = bent(x * 32 + 32, y * 32 + 32); spot(X, Y, 25, x, y); }
  }
  /** Beside a step from one height to the next the way is always plain to see. */
  const climbs = new Map(), climb = (x, y) => { const k = (y - y0) * 64 + x - x0; let c = climbs.get(k); if (c === undefined) { const own = heightOf(x, y); c = 0; for (const [a, b] of SIDES) for (let n = 1; n < 3; n++) if (marked(x + a * n, y + b * n) && at(x + a * n, y + b * n) !== own) c = 1; climbs.set(k, c); } return c; };
  const inside = (X, Y) => { const i = X - X0, j = Y - Y0; if (i < 0 || j < 0 || i >= W || j >= W) return -1; const r = R[j * W + i]; if (r > 1.75) return -1; const u = X / 32 - .5, v = Y / 32 - .5, a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b, near = (climb(a, b) * (1 - p) + climb(a + 1, b) * p) * (1 - q) + (climb(a, b + 1) * (1 - p) + climb(a + 1, b + 1) * p) * q, t = near >= 1 ? 0 : clamp((pnoise(X / 118, Y / 118, 4096, SEED + 7) - .47) * 4.4) * .85 * (1 - near), n = pnoise(X / 11, Y / 9, 4096, SEED + 11) * .62 + pnoise(X / 3.6, Y / 3.1, 4096, SEED + 12) * .38; return 1 - r + (n - .5) * 1.25 - t * (.2 + pnoise(X / 17, Y / 13, 4096, SEED + 13) * .9); };
  // where two grounds meet, the earth of one runs into the other in patches
  const looks = new Map(), lookAt = (X, Y) => { const x = Math.floor(X / 32 + (pnoise(X / 12.3, Y / 12.3, 4096, 51) - .5) * 1.9), y = Math.floor(Y / 32 + (pnoise(X / 12.3, Y / 12.3, 4096, 52) - .5) * 1.9), k = (y - y0) * 64 + x - x0; let c = looks.get(k); if (!c) looks.set(k, c = look(ground(x, y))); return c; };
  const place = (X, Y) => { const i = X - x0 * 32, j = Y - y0 * 32; if (i < 0 || j < 0 || i >= SIZE || j >= SIZE) return -1; const q = (j * SIZE + i) * 4; return D[q + 3] < 255 ? -1 : q; }, put = (X, Y, c, k = 1) => { const q = place(X, Y); if (q >= 0) for (let m = 0; m < 3; m++) D[q + m] += (c[m] - D[q + m]) * k; }, mul = (X, Y, k) => { const q = place(X, Y); if (q >= 0) for (let m = 0; m < 3; m++) D[q + m] *= k[m]; };
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) { const X = x0 * 32 + i, Y = y0 * 32 + j, v = inside(X, Y); if (v < .06) continue;
    const { share: B, bare: C, cold } = lookAt(X, Y), n = pnoise(X / 13, Y / 8, 4096, SEED + 21) * .7 + pnoise(X / 4, Y / 3, 4096, SEED + 22) * .3;
    if (v + (n - .5) * .5 > .92 - B * .86) { const g = pnoise(X / 9, Y / 5, 4096, SEED + 23), up = inside(X, Y - 2), t = up < .06 + (.86 - B * .86) * .5 ? 2 : v > .62 && g > .52 ? 5 : g < .24 ? 3 : 4, q = hash(X >> 1, Y >> 1, SEED + 24); put(X, Y, C[q > .985 ? Y & 1 ? 1 : 5 : t]); }
    else mul(X, Y, v > .3 ? (cold ? [.84, .87, .91] : [.89, .83, .76]) : cold ? [.92, .94, .96] : [.95, .92, .88]); }
  for (const { x, y, L: [p] } of ways) {
    const h = n => hash(x, y, SEED + 30 + n), [Xm, Ym] = along(p, .5), { share, stone } = lookAt(Math.round(Xm), Math.round(Ym));
    // footprints where the ground hardly wears: left, right, left
    if (share < .45) for (let i = 0; i < 3; i++) { const t = (i + .5) / 3, [X, Y] = along(p, t), [Xn, Yn] = along(p, t + .1), l = hypot(Xn - X, Yn - Y) || 1, dx = (Xn - X) / l, dy = (Yn - Y) / l, v = (i + (x + y) * 3 & 1 ? 3.4 : -3.4) + (pnoise(X / 90, Y / 90, 4096, SEED + 9) - .5) * 12, a = Math.round(X - dy * v), b = Math.round(Y + dx * v), ahead = Math.abs(dx) > Math.abs(dy); if (inside(a, b) >= .1) for (let q = 0; q < (ahead ? 3 : 4); q++) for (let o = 0; o < (ahead ? 4 : 3); o++) mul(a + o, b + q, q ? [.84, .87, .93] : [.72, .77, .87]); }
    // now and then a flat stone, sunk into the ground, so that only its lower edge throws a line of shade
    if (h(1) > .3) continue; const [X, Y] = along(p, .2 + h(2) * .6), a0 = Math.round(X + (h(3) - .5) * 24), b0 = Math.round(Y + (h(4) - .5) * 18), rx = 6 + h(5) * 6, ry = 3.6 + h(6) * 2, top = clamp(Math.round(stone.length * .58) - (h(7) > .6 ? 1 : 0), 2, stone.length - 2), a = (h(8) - .5) * .5, b = (h(9) - .5) * .4, cut = .3 + h(10) * .3, on = (i, j) => { const u = Math.abs((i + j * a) / rx), v = Math.abs((j + i * b) / ry); return u < 1 && v < 1 && u + v < 2 - cut; };
    if (inside(clamp(a0, X0, X0 + W - 1), clamp(b0, Y0, Y0 + W - 1)) < .1) continue;
    for (let j = -9; j <= 10; j++) for (let i = -15; i <= 15; i++) { if (on(i, j)) { const t = !on(i, j + 1) ? 0 : !on(i, j + 2) ? 1 : !on(i, j - 1) || !on(i - 1, j) ? top + 1 : pnoise((a0 + i) / 4, (b0 + j) / 2.5, 4096, x * 7 + y) > .7 ? top - 1 : top; put(a0 + i, b0 + j, stone[Math.min(t, stone.length - 1)], t < 2 ? 1 : .9); } else if (on(i, j - 1) || on(i - 1, j - 1)) mul(a0 + i, b0 + j, [.74, .77, .82]); }
  }
  return D;
}
