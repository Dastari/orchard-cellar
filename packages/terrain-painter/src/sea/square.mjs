/**
 * The still sea of one map square for the game: 16 x 16 tiles, 512 x 512 px, RGBA. Open water is painted, land stays clear, so it lies over the ground's own picture.
 * How deep, how sandy and which climate comes as numbers for each tile (fields.mjs of this folder makes them for a whole map). The same bits in every browser and in Node.
 * Far out all numbers are the same, and there the picture repeats after 4 x 4 squares: sixteen pictures serve the whole open sea.
 */
import { ground } from '../ground/ground.mjs';
import { noise2, wob, hash, clamp, mix, share, square, T } from '../ground/fields.mjs';
/** Raise this with every change that alters a px. It belongs into the key of a stored picture. */
export const VERSION = 1, SIDE = 16, NEAR = 5, REPEAT = 4;
/** Tiles from a sandy shore at which nothing changes any more. */
export const DEEPEST = 42;
/** Parts a climate share is counted in. */
export const PARTS = 6;
const hex = s => s.split(' ').map(c => [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16)));
/** c: eight steps from the beach to the dark deep. to: at how many tiles from a sandy shore each step ends. rock: what shows under the first water. The last step is one for all, so that every coast ends in the same sea. */
const DEEP = '144c7d';
export const CLIMATES = {
  temperate: { c: hex('b9dcc0 86cbc6 55b1c8 3296c2 237fb4 1b6aa3 175a90 ' + DEEP), to: [.42, 1.15, 2.3, 4.4, 8, 14, 24], rock: hex('2c5a6c') },
  cold: { c: hex('b4d0d4 88b4c2 5f97ae 437e9a 2f6a8c 225673 1a4560 14364d'), to: [.3, .8, 1.7, 3.2, 6, 10.5, 17], rock: hex('223c50') },
  warm: { c: hex('d8efd2 a6e4d2 6cd4cc 3fc0c4 28a6b6 1e87a4 1b6a90 175279'), to: [.7, 2.2, 4.6, 7.4, 10.5, 15.5, 23], rock: hex('2d7f86') },
  volcanic: { c: hex('7c8890 60747f 4a6272 395264 2e4459 26394e 203145 1b2a3d'), to: [.25, .7, 1.5, 3, 5.5, 9.5, 16], rock: hex('17202e'), plain: 1 },
  swamp: { c: hex('8f9668 75865c 5a7656 476a5a 3a625f 2c5868 1f4e6c 174163'), to: [.6, 1.7, 3.6, 6, 9, 13.5, 20], rock: hex('2a3a30'), plain: 1 },
};
export const NAMES = Object.keys(CLIMATES);
/** The river's flat blue, as the game draws it. The sea comes to it at a mouth. */
const RIVER = [26, 150, 226];
const smooth = q => { q = clamp(q, 0, 1); return q * q * (3 - 2 * q); }, frac = v => v - Math.floor(v), TURN = SIDE * REPEAT * T;
/** Noise that closes on itself after the repeat, both ways. nu, nv: cells along each slanting axis. */
const ring = (u, v, nu, nv, s) => { const a = u / TURN * nu, b = v / TURN * nv, i = Math.floor(a), j = Math.floor(b), p = smooth(a - i), q = smooth(b - j), h = (x, y) => hash(((x % nu) + nu) % nu, ((y % nv) + nv) % nv, s), t = h(i, j) + (h(i + 1, j) - h(i, j)) * p, w = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * p; return t + (w - t) * q; };
/** Wide light and dark places of the open sea, 0..1. */
export const swell = (x, y) => { const u = x + y, v = y - x, a = (ring(u, v, 12, 12, 1101) - .5) * 210, b = (ring(u, v, 12, 12, 1102) - .5) * 210; return ring(u + a, v + b, 20, 10, 1103); };
const blended = new Map();
/** Colours of a place where climates meet. parts: how many sixths each has, in the order of NAMES. */
function climate(parts) { const name = parts.join(); let r = blended.get(name); if (r) return r; const all = parts.reduce((a, b) => a + b, 0) || 1, used = NAMES.map((n, i) => [CLIMATES[n], parts[i] / all]).filter(([, k]) => k > 0); if (!used.length) used.push([CLIMATES.temperate, 1]); const sum = f => used.reduce((a, [C, k]) => a + f(C) * k, 0);
  r = { c: Array.from({ length: 8 }, (_, i) => [0, 1, 2].map(q => Math.round(sum(C => C.c[i][q])))), to: Array.from({ length: 7 }, (_, i) => sum(C => C.to[i])), rock: [0, 1, 2].map(q => Math.round(sum(C => C.rock[0][q]))), plain: sum(C => C.plain ?? 0) > .5, most: parts.indexOf(Math.max(...parts)) }; blended.set(name, r); return r; }
/** Way in px to tiles that hide the water, with round corners, as cliffs are drawn: each tile gives way at its open sides, and the way is counted from there. */
const GIVE = 22, BITE = 3;
function round(is, give = GIVE, bite = BITE) { const cores = Array.from({ length: SIDE + 4 }, (_, b) => Array.from({ length: SIDE + 4 }, (_, a) => { const x = a - 2, y = b - 2; return is(x, y) ? [x * T + (is(x - 1, y) ? 0 : give), y * T + (is(x, y - 1) ? 0 : give), (x + 1) * T - (is(x + 1, y) ? 0 : give), (y + 1) * T - (is(x, y + 1) ? 0 : give)].map((v, q, R) => q < 2 ? Math.min(v, (R[q] + R[q + 2]) / 2) : Math.max(v, (R[q] + R[q - 2]) / 2)) : null; }));
  return (i, j) => { const a = Math.floor(i / T), b = Math.floor(j / T); let least = 9e9; for (let y = b; y < b + 5; y++) for (let x = a; x < a + 5; x++) { const R = cores[y]?.[x]; if (!R) continue; const u = Math.max(0, R[0] - i - .5, i + .5 - R[2]), v = Math.max(0, R[1] - j - .5, j + .5 - R[3]); least = Math.min(least, u * u + v * v); } return least > 9000 ? 33 : Math.sqrt(least) - give + bite; }; }
/** Where the numbers of a square lie: tiles -EDGE .. SIDE + EDGE - 1. */
export const EDGE = 2;
/**
 * kindAt(x, y): kind of a map tile, as the ground painter takes it. depthAt, sandAt, climateAt(x, y): numbers of a tile. ownAt(x, y): land with a look of its own, whose shore other art covers: the sea ends there at the tile. wallAt(x, y): a cliff or high ground hides this tile; the water goes on below it, and breaks along its edge.
 * Returns { data, shore, foam }: shore holds for each px its distance to land, 1..33 (0 = land or further out), and with 64 added where the shore is sand; foam the climate there, by its place in NAMES.
 */
export function seaSquare({ x0, y0, kind: kindAt, quiet: quietAt, depth: depthAt, sand: sandAt, climate: climateAt, own: ownAt = () => false, wall: wallAt = () => false }) {
  const S = SIDE * T, X0 = x0 * T, Y0 = y0 * T, data = new Uint8ClampedArray(S * S * 4), shore = new Uint8Array(S * S), foam = new Uint8Array(S * S), wide = SIDE + EDGE * 2;
  const field = f => { const A = new Float32Array(wide * wide); for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) A[y * wide + x] = f(x + x0 - EDGE, y + y0 - EDGE); return A; }, at = (A, i, j) => { const u = (i + .5) / T + EDGE - .5, v = (j + .5) / T + EDGE - .5, a = clamp(Math.floor(u), 0, wide - 2), b = clamp(Math.floor(v), 0, wide - 2), p = u - a, q = v - b, o = b * wide + a, t = A[o] + (A[o + 1] - A[o]) * p, w = A[o + wide] + (A[o + wide + 1] - A[o + wide]) * p; return t + (w - t) * q; };
  const D = field(depthAt), G = field(sandAt), K = NAMES.map((_, n) => field((x, y) => climateAt(x, y)[n] ?? 0)), one = K.map(A => A.every(v => v === A[0]) ? A[0] : -1), steady = one.every(v => v >= 0) ? climate(one) : null;
  // the edge of the land, from the ground's own painter, or straight along the tiles
  const N = SIDE + NEAR * 2, KX = x0 - NEAR, KY = y0 - NEAR, sea = (x, y) => kindAt(x + KX, y + KY) === 'sea'; let open = true, rivers = false, own = false, walls = false; for (let y = -1; y <= N; y++) for (let x = -1; x <= N; x++) { if (x < NEAR - 1 || y < NEAR - 1 || x > NEAR + SIDE || y > NEAR + SIDE) continue; if (!sea(x, y)) open = false; if (kindAt(x + KX, y + KY) === 'fresh') rivers = true; if (ownAt(x + KX, y + KY)) own = true; if (wallAt(x + KX, y + KY)) walls = true; }
  let wet = () => true, far = () => 33, mouth = () => 0; if (!open) { const back = (i, j) => (j + NEAR * T) * N * T + i + NEAR * T;
    if (own) { const Q = square(N, N, sea); wet = (i, j) => Q[back(i, j)] > 0; far = (i, j) => Q[back(i, j)]; }
    else { const O = { width: N * T, height: N * T, data: new Uint8ClampedArray(N * N * T * T * 4) }, P = ground(O, { x0: KX, y0: KY, w: N, h: N, kind: (x, y) => kindAt(x + KX, y + KY), level: () => 0, ...(quietAt ? { quiet: (x, y) => quietAt(x + KX, y + KY) } : {}) }, { game: true }); wet = (i, j) => P.mat[back(i, j)] === 0; far = (i, j) => P.dw[back(i, j)]; }
    if (rivers) { const FS = share(N, N, sea), FW = share(N, N, (x, y) => { const k = kindAt(x + KX, y + KY); return k === 'sea' || k === 'fresh'; }); mouth = (i, j) => { const o = back(i, j); return clamp((FW[o] - FS[o]) * 2.1, 0, 1); }; } }
  let front = () => 33; if (walls) front = round((x, y) => wallAt(x + x0, y + y0), ...(own ? [5, 1] : []));
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { if (!wet(i, j)) continue; const o = j * S + i, x = i + X0, y = j + Y0, f = front(i, j), e = far(i, j), d = Math.min(e, Math.max(7, f)), s = at(G, i, j), w = Math.min(e, f); if (w < 32.5 && w > 0) shore[o] = clamp(Math.round(w), 1, 33) + (s > .42 && e <= f ? 64 : 0);
    let C = steady; if (!C) { const a = i + wob(x, y, 60, 991) * 26, b = j + wob(x, y, 60, 993) * 26; C = climate(K.map(A => Math.round(at(A, a, b)))); }
    if (shore[o]) foam[o] = C.most;
    let q = at(D, i, j); const deep = q >= DEEPEST - .01; let n = 7;
    if (!deep) { q = q * (.8 + .5 * noise2(x, y, 420, 902)) + (1 - s) * 1.25 * smooth(q / 1.2 + .25); if (d < 32.5) { const e = Math.max(0, d) / T, k = smooth(e); q = e * (1 + (1 - s) * 2.4) * (1 - k) + q * k; }
      q = q * (1 + wob(x, y, 96, 913) * .2 + wob(x, y, 30, 915) * .07) + wob(x, y, 11, 917) * .05; n = 0; while (n < 7 && q > C.to[n]) n++; }
    let c = C.c[n];
    if (n < 7 && n > 0) { const lo = C.to[n - 1], part = (q - lo) / (C.to[n] - lo); if (part > .72 && noise2(x, y, 23, 919) > .45) c = mix(c, C.c[n + 1], .42); else if (part < .1 && n < 6 && noise2(x, y, 17, 921) > .52) c = mix(c, C.c[n - 1], .3);
      if (n <= 3 && s > .3 && !C.plain) { const r = frac((y + wob(x, y, 46, 930) * 13 + wob(x, y, 15, 932) * 2.6) / 15); if (r < .13 && noise2(x, y, 64, 934) > .56) c = mix(c, C.c[n - 1], n < 3 ? .5 : .28); }
      if (n <= 4 && s <= .55) { const g = noise2(x, y, 44, 936) * .7 + noise2(x, y, 13, 938) * .3; if (g > .7) c = mix(c, C.rock, n < 3 ? .3 : .16); else if (g > .66) c = mix(c, C.rock, n < 3 ? .14 : .08); } }
    if (n >= 4) { const g = swell(x, y); if (g > .64) c = mix(c, C.c[n - 1], .2); else if (g < .3) c = mix(c, C.c[Math.min(7, n + 1)], .24); }
    const m = mouth(i, j); if (m > 0) c = mix(c, RIVER, clamp(Math.floor((m + (noise2(x, y, 21, 940) - .5) * .34) * 5 + .5) / 5, 0, 1));
    const a = o * 4; data[a] = c[0]; data[a + 1] = c[1]; data[a + 2] = c[2]; data[a + 3] = 255; }
  return { data, shore, foam };
}
