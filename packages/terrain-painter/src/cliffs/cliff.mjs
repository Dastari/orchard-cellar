/**
 * Raised ground from a level map: turf, lip, rock face, sides, back, foot and shadow, all on the tiles the game uses today.
 * The lip follows the cells through a soft field that looks one tile round each cell (so 8 neighbours decide it), steps in a row become a slope, corners get round.
 * Measures in art px (32 a tile). One level: the rim lies in the tile of the raised cell, the wall covers the tile under it, as today. Level l is drawn l - 1 tiles higher.
 */
import { hash, clamp, mod, cos } from './core.mjs';
import { FW, pnoise } from './facade.mjs';
import { mixer, mainOf } from './mix.mjs'; import { TALL, form, tallRock, jag } from './massif.mjs'; import { cutSides, wayPx } from './ways.mjs';
const FOAM = [[100, 196, 244], [180, 234, 251], [242, 253, 255]];
const T = 32, SOFT = 32, WALL = T, BLACK = [0, 0, 0];
export const IN = { s: 14, n: 16, side: 15, rock: 14 };                                    // turf edge inside the cell, and the width of the rock band at sides and back
const LEASH = 3, FOOT = 2, BARE = -LEASH - 2 - .01;                                                 // how far the edge may wave, and how much the wall ends before the tile does: picture and feet then agree within 3 native px (feet.mjs)
// cosine kernel over one tile each way, summed for the three cells it can touch, and its inverse: share of raised ground -> distance to a straight edge
const KER = (() => { const k = Array.from({ length: SOFT * 2 + 1 }, (_, i) => 1 + cos((i - SOFT) / (SOFT + 1) * 3.141592653589793)); const s = k.reduce((a, b) => a + b); return k.map(v => v / s); })();
const W3 = (() => { const w = new Float64Array(T * 3); for (let i = 0; i < T; i++) for (let k = -SOFT; k <= SOFT; k++) w[i * 3 + 1 + Math.floor((i + k) / T)] += KER[k + SOFT]; return w; })();
const DIST = (() => { const D = new Float32Array(1025), cum = []; let s = 0; for (let i = 0; i < KER.length; i++) { cum.push([s + KER[i] / 2, i - SOFT]); s += KER[i]; } for (let q = 0; q <= 1024; q++) { const c = q / 1024; let i = 0; while (i < cum.length - 1 && cum[i + 1][0] < c) i++; const [a, x] = cum[i], [b, z] = cum[Math.min(cum.length - 1, i + 1)]; D[q] = c <= cum[0][0] ? -SOFT : c >= cum.at(-1)[0] ? SOFT : x + (c - a) / Math.max(1e-6, b - a) * (z - x); } return D; })();
/** Shadow falls down and to the right: how far to the left the px lies that is k px higher up. */
const CAST = Int32Array.from({ length: 32 }, (_, k) => Math.round(k * .75));
/** Wavy offset of an edge, from the place on the map. */
const wob = (x, y, s, size = 26) => (pnoise(x / size, y / size, 4096, s) - .5) * 2;
// The loops over all px stand in functions of their own. As parts of one long function they ran for a good part uncompiled, for every square anew.
/** Share of raised ground: whole tiles are 0 or 1 (full), tiles at an edge (E) are a weighted mean of nine cells. */
function softField(C, E, full, c, w, h) { for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) { const q = ty * (w + 2) + tx, a = C[q], b = C[q + 1], d = C[q + 2], e = C[q + w + 2], f = C[q + w + 3], g = C[q + w + 4], k = C[q + 2 * w + 4], m = C[q + 2 * w + 5], n = C[q + 2 * w + 6], s = a + b + d + e + f + g + k + m + n; if (s === 0) continue; const W = w * T, o0 = (ty * W + tx) * T; if (s === 9) { full[ty * w + tx] = 1; for (let j = 0; j < T; j++) { const o = o0 + j * W; c.fill(1, o, o + T); } } else { E[ty * w + tx] = 1; softTile(c, o0, W, a, b, d, e, f, g, k, m, n); } } }
function softTile(c, o0, W, a, b, d, e, f, g, k, m, n) { for (let j = 0; j < T; j++) { const u = W3[j * 3], v = W3[j * 3 + 1], z = W3[j * 3 + 2], L = u * a + v * e + z * k, M = u * b + v * f + z * m, R = u * d + v * g + z * n, o = o0 + j * W; for (let i = 0; i < T; i++) c[o + i] = L * W3[i * 3] + M * W3[i * 3 + 1] + R * W3[i * 3 + 2]; } }
/** One tile at an edge: how far every px lies inside the waving edge of the turf (G), and which are ground or rim (solid). */
function rimTile(x0, y0, W, H, ox, oy, c, G, solid, wave, waveAt, s) { for (let y = y0; y < y0 + T; y++) for (let x = x0; x < x0 + T; x++) { const o = y * W + x, q = c[o]; if (q <= .002) continue; const d = q >= .998 ? 40 : DIST[Math.round(q * 1024)]; if (d >= 30) { G[o] = 40; solid[o] = 1; continue; } if (d < BARE) continue;
  const gx = c[y * W + Math.min(W - 1, x + 3)] - c[y * W + Math.max(0, x - 3)], gy = c[Math.min(H - 1, y + 3) * W + x] - c[Math.max(0, y - 3) * W + x], m = Math.sqrt(gx * gx + gy * gy) || 1, nx = -gx / m, ny = -gy / m, p = Math.max(0, ny), S = p * Math.sqrt(p), N = Math.max(0, -ny), D = Math.abs(nx), t = S + N + D;
  const inset = (S * IN.s + N * IN.n + D * IN.side) / t, g = d - inset; if (g < -LEASH - IN.rock - 2) continue; if (g > 11) { G[o] = g; solid[o] = 1; continue; } const X = x + ox, Y = y + oy, wv = clamp(wob(X, Y, 40 + s, 34) * (waveAt ? waveAt(x, y) : wave) + wob(X, Y, 70 + s, 9) * 1.1, -LEASH, LEASH), k = S / t; G[o] = g + wv; if (G[o] > 0 || g + wv + wob(X, Y, 90 + s, 7) * 1.8 + IN.rock * clamp((.5 - k) * 4, 0, 1) > 0) solid[o] = 1; } }
/** Down the columns of one tile: raised ground (k = 0), then as much wall as hangs under it (deep). -> is there wall? */
function wallTile(x0, y0, W, l, drop, k, deep, { own, lvl, gap }, G, solid) { let any = 0; for (let y = y0; y < y0 + T; y++) for (let x = x0, o = y * W + x0; x < x0 + T; x++, o++) { if (solid[o]) { if (k[x]) deep[x] = drop; k[x] = 0; own[o] = G[o] > 0 ? 1 : 3; lvl[o] = l; gap[o] = G[o]; } else if (++k[x] <= deep[x]) { own[o] = 2; lvl[o] = l; gap[o] = 99; any = 1; } } return any; }
/** Depth under the lip, and the level of the lip, for the px of one tile with wall in it; then height above the foot, and the level of the ground there. */
function lipTile(x0, y0, W, v, { own, lvl, V, TOP }) { for (let y = y0; y < y0 + T; y++) for (let x = x0, o = y * W + x0; x < x0 + T; x++, o++) if (own[o] === 2) { V[o] = ++v[x]; TOP[o] = v[x] === 1 ? lvl[o] : TOP[o - W]; } else v[x] = 0; }
function footTile(x0, y0, W, u, b, { own, lvl, U, BASE }) { for (let y = y0 + T - 1; y >= y0; y--) for (let x = x0, o = y * W + x0; x < x0 + T; x++, o++) if (own[o] === 2) { U[o] = u[x] = Math.min(998, u[x] + 1); BASE[o] = b[x]; } else { u[x] = 0; b[x] = own[o] ? lvl[o] + 1 : 0; } }
/** Where a px goes: cap = lies on the raised ground, face = the wall, foot = lies on the ground below, stair = steps, stand = a stone or bush people can be in front of and behind. */
export const LAYERS = ['foot', 'cap', 'face', 'stair', 'stand', 'canopy'], FOOTING = 0, CAP = 1, FACE = 2, STAIR = 3, STAND = 4, CANOPY = 5;
/**
 * land: { w, h, level(x, y), kind(x, y) -> style name, or shares of several (mix.mjs) }. styles: name -> { rock: facade, turf: ramp, side: ramp, ... }.
 * Paints into O and returns { own, lvl, V, U, ... } so that things can be stood on it. O is a picture ({ width, height, data }), or anything with put(layer, level, x, y, colour, strength).
 * origin: place of the window's top left corner on the map, in art px. With it, every window of the map shows the same rock at the same place.
 * only: [x0, y0, x1, y1] in tiles: work out the whole window, but paint no more than this part.
 * style.rows: rows of wall for one level where the ground itself rises only one row (Cinderwake: 2).
 */
export function cliffs(O, land, styles, { max = 3, ground = null, skip = null, origin = [0, 0], only = null, lift = 0, ways = null, soil = null, wet = null } = {}) {
  /** What BASE says where a wall stands in the sea: level 0 of the map. lift: by how much the whole map was raised, so that a hollow lies above 0 too; nothing drawn may depend on it. */
  const SEA = lift ? lift + 1 : 0, sea = (x, y) => !wet || wet(x + origin[0] >> 5, y + origin[1] >> 5) === 1;
  const [ox, oy] = origin, { w, h, level } = land, W = w * T, H = h * T, n = W * H, own = new Uint8Array(n), lvl = new Uint8Array(n), gap = new Float32Array(n).fill(99), V = new Int16Array(n), U = new Int16Array(n).fill(999), TOP = new Uint8Array(n), BASE = new Uint8Array(n), ALL = { own, lvl, gap, V, U, TOP, BASE };
  const st0 = Object.values(styles)[0], CW = w + 2, kindOf = new Array(w * h), said = new Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = land.kind(x, y); said[y * w + x] = k; kindOf[y * w + x] = styles[mainOf(k)] ?? st0; } const MX = mixer(said, w, h, origin, land.rise ? Int16Array.from(said, (_, i) => land.rise(i % w, Math.floor(i / w))) : null, land.map ?? null, land.up ?? 0, land.high ? Int16Array.from(said, (_, i) => land.high(i % w, Math.floor(i / w))) : null), S_ = MX?.names.map(k => styles[k] ?? st0), waveAt = MX && S_.some(s => s.wave !== S_[0].wave) ? (x, y) => { const q = MX.shares(x + ox, y + oy); let a = 0; for (let i = 0; i < S_.length; i++) a += q[i] * (S_[i].wave ?? 4.4); return a; } : null;
  const at = (x, y) => kindOf[(y < 0 ? 0 : y >= H ? h - 1 : y >> 5) * w + (x < 0 ? 0 : x >= W ? w - 1 : x >> 5)], cells = [], edge = [], c = new Float32Array(n), G = new Float32Array(n), solid = new Uint8Array(n), wall = new Uint8Array(w * h), busy = new Uint8Array(w * h);
  for (let l = 1; l <= max; l++) {
    const C = new Uint8Array(CW * (h + 2)), E = new Uint8Array(w * h); let any = 0; for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) if (level(x, y + l - 1) >= l) { C[(y + 1) * CW + x + 1] = 1; any++; } cells[l] = C; edge[l] = E; if (!any) continue;
    c.fill(0); G.fill(-99); solid.fill(0); const full = new Uint8Array(w * h), k = new Int32Array(W).fill(999), deep = new Int32Array(W);
    softField(C, E, full, c, w, h);
    for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) if (E[ty * w + tx]) rimTile(tx * T, ty * T, W, H, ox, oy, c, G, solid, kindOf[ty * w + tx].wave ?? 4.4, waveAt, l - lift);
    // down every column: raised ground, then as much wall as hangs under it
    for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) { const t = ty * w + tx, x0 = tx * T, x1 = x0 + T, drop = WALL * (kindOf[t].rows ?? 1) + T - IN.s - FOOT;
      if (full[t]) { for (let j = 0; j < T; j++) { const o = (ty * T + j) * W; own.fill(1, o + x0, o + x1); lvl.fill(l, o + x0, o + x1); gap.fill(40, o + x0, o + x1); } wall[t] = 0; k.fill(0, x0, x1); deep.fill(drop, x0, x1); continue; }
      if (!E[t]) { let on = 0; for (let x = x0; x < x1 && !on; x++) if (k[x] < deep[x]) on = 1; if (!on) continue; }
      if (wallTile(x0, ty * T, W, l, drop, k, deep, ALL, G, solid)) wall[t] = 1; }
  }
  const WAY = ways?.length ? new Uint8Array(n) : null; if (WAY) cutSides(ways, { own, lvl, gap, WAY, W, H, ox, oy, wall, open: ways.map(q => X => level(clamp((X - ox) >> 5, 0, w - 1), q.y + 1 - (oy >> 5)) >= q.level) });
  // depth under the lip and height above the foot, through all levels of one wall
  { const v = new Int32Array(W), u = new Int32Array(W), b = new Uint8Array(W);
    for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) { const t = ty * w + tx, x0 = tx * T, x1 = x0 + T; if (!wall[t]) { v.fill(0, x0, x1); if (edge.some(e => e?.[t])) for (let y = ty * T; y < ty * T + T && !busy[t]; y++) for (let o = y * W + x0, e = o + T; o < e; o++) if (own[o] === 3) { busy[t] = 1; break; } continue; } busy[t] = 1; lipTile(x0, ty * T, W, v, ALL); }
    u.fill(999); for (let ty = h - 1; ty >= 0; ty--) for (let tx = 0; tx < w; tx++) { const x0 = tx * T, x1 = x0 + T; if (!wall[ty * w + tx]) { u.fill(0, x0, x1); for (let x = x0, o = ty * T * W + x0; x < x1; x++, o++) b[x] = own[o] ? lvl[o] + 1 : 0; continue; } footTile(x0, ty * T, W, u, b, ALL); } }
  // which layer a px of contour l belongs to, tile by tile: raised cell -> cap, the tiles under it -> face, anything further -> foot
  const LAY = Array.from({ length: max + 2 }, (_, l) => { const A = new Uint8Array(w * h).fill(FOOTING), C = cells[l]; if (C) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y + 1) * CW + x + 1, r = kindOf[y * w + x].rows ?? 1; A[y * w + x] = C[q] ? CAP : C[q - CW] || (r > 1 && y > 0 && C[q - 2 * CW]) ? FACE : FOOTING; } return A; });
  /** The contour a px of wall belongs to: the highest whose rim or wall lies in this tile. */
  const faceOf = (o, t) => { let L = lvl[o]; const low = BASE[o] === SEA ? lift + 1 : BASE[o] + 1; while (L > low && LAY[L][t] === FOOTING) L--; return L; };
  const P = !O.data ? O : { put(_, __, x, y, c, k = 1) { const p = (y * O.width + x) * 4, D = O.data; if (k >= 1) { D[p] = c[0]; D[p + 1] = c[1]; D[p + 2] = c[2]; } else { D[p] = D[p] * (1 - k) + c[0] * k; D[p + 1] = D[p + 1] * (1 - k) + c[1] * k; D[p + 2] = D[p + 2] * (1 - k) + c[2] * k; } D[p + 3] = 255; } };
  const pick = (r, t) => r.rgb[clamp(t, 0, r.rgb.length - 1)], tuft = (x, s, a, b, q = 3) => { const c = pnoise(x / 11, 0, 4096, s), f = hash(Math.floor(x / q), 3, s); return a + (b - a) * clamp(c * 1.5 - .3, 0, 1) * (.45 + .55 * f); };
  const lipAt = (x, y, o) => y - V[o], res = { SEA, own, lvl, V, U, gap, BASE, W, H, lipAt, edge, LAY, faceOf, styleAt: (X, Y) => MX ? S_[MX.at(X, Y, 'patch').i] : kindOf[(Y - oy >> 5) * w + (X - ox >> 5)] };
  /** How steeply the lip runs here, from the wall r px to both sides (less where the wall ends sooner). */
  const tilt = (x, y, r) => { for (; r >= 5; r -= 3) { const ol = y * W + Math.max(0, x - r), or = y * W + Math.min(W - 1, x + r); if (own[ol] === 2 && own[or] === 2) return (V[ol] - V[or]) / (r * 2); } return 0; };
  // what depends on the column alone
  const hangs = new Map(), hangOf = (s, x) => { let a = hangs.get(s); if (!a) hangs.set(s, a = { h: new Float32Array(W).fill(-1), c: new Float32Array(W), e: new Float32Array(W) }); if (a.h[x] < 0) { a.h[x] = s.soft ? 3 + pnoise((x + ox) / 17, 0, 4096, 5) * ((s.hang ?? 9) - 3) + pnoise((x + ox) / 6, 0, 4096, 6) * 2 : tuft(x + ox, 5, 2, s.hang ?? 9); a.c[x] = s.soft ? Math.max(0, pnoise((x + ox) / 23, 0, 4096, 8) * 22 - 7) : tuft(x + ox, 8, 0, 8, 2); a.e[x] = s.earth ? s.earth.d + pnoise((x + ox) / 13, 1, 4096, 12) * s.earth.d * .9 : 0; } return a; };
  /** How many steps the wall of this px has, from the lip to the ground before it. */
  const BIG = {}, steps = o => TOP[o] - (BASE[o] ? BASE[o] - 1 : 0);
  /** The px of the same row whose wall decides here: up to 13 px to the side, in jags. */
  const crackAt = (o, x, X, v) => { const j = Math.round(jag(v, 26, 7, 241) * 20 + jag(v, 8, 3, 242) * 5), q = x + j; return q > 0 && q < W && own[o + j] === 2 && own[o + j - 1] === 2 ? o + j : o; };
  const memo = () => { const y0 = new Int32Array(W).fill(-9999), l0 = new Int16Array(W), s = new Array(W); return (x, y, l) => { if (y0[x] !== y || l0[x] !== l) { y0[x] = y; l0[x] = l; s[x] = S_[MX.at(x + ox, y + oy, 'patch', l).i]; } return s[x]; }; }, lipOf = memo(), footOf = memo();
  const [px0, py0, px1, py1] = only ?? [0, 0, w, h], src = (x, y) => x >= 0 && y >= 0 && busy[y * w + x];
  const paintTile = (tx, ty) => { let near = 0; const cast = src(tx, ty) || src(tx - 1, ty) || src(tx, ty - 1) || src(tx - 1, ty - 1); for (let j = -1; j <= 1 && !near; j++) for (let i = -1; i <= 1; i++) if (busy[(ty + j) * w + tx + i] && tx + i >= 0 && tx + i < w) { near = 1; break; } if (!near && !ground) return; const st0_ = kindOf[ty * w + tx], mixed = MX && MX.one[ty * w + tx] < 0;
    for (let y = ty * T; y < ty * T + T; y++) for (let x = tx * T; x < tx * T + T; x++) {
      const o = y * W + x; if (skip?.(x, y)) continue; const mine = own[o], X0 = x + ox, Y0 = y + oy; let st = st0_, TF = st.turf;
      if (mine <= 1) {                                                                        // ground: shadow of the walls round it, lit blades on the lip
        const L = lvl[o], lay = mine ? LAY[L][ty * w + tx] : FOOTING; ground?.(O, x, y, L, o, mine); const way = WAY && WAY[o] ? ways[WAY[o] - 1] : null; const on = way ? wayAt(way, o, x, y, tx, ty, st) : null; if (!near) continue;
        let s = 0; if (cast) for (let k = 1; k <= 31 && !s; k++) { const a = x - CAST[k], b = y - k; if (a >= 0 && b >= 0) { const q = b * W + a; if (own[q] >= 2 && lvl[q] > L && k <= 13 + 5 * ((own[q] === 2 ? TOP[q] : lvl[q]) - L - 1)) s = lvl[q]; } } if (cast && !s) for (let k = 1; k <= 7; k++) { const a = x - k; if (a >= 0) { const q = y * W + a; if (own[q] >= 2 && lvl[q] > L) { s = lvl[q]; break; } } }
        if (s) P.put(on ? on[0] : FOOTING, on ? on[1] : L + 1, x, y, BLACK, .39); if ((mine === 0 || lift > 0 && mine === 1 && L === lift) && st.wet && sea(x, y)) { let k = 0; for (let j = 1; j < 15 && !k; j++) if (y >= j && own[o - W * j] === 2 || (j < 9 && x >= j && own[o - j] >= 2) || (j < 9 && x + j < W && own[o + j] >= 2) || (j < 7 && y + j < H && own[o + W * j] >= 2)) k = j; if (k) { const q = pnoise(X0 / 9, Y0 / 5, 4096, 93); if (k < 2 + q * 4) P.put(FOOTING, lift + 1, x, y, FOAM[2]); else if (Math.abs(k - 7 - q * 5) < 1.1 && q > .3) P.put(FOOTING, lift + 1, x, y, FOAM[1]); else if (k < 9) P.put(FOOTING, lift + 1, x, y, FOAM[0], .35); } }
        if (mine === 1) { const g = gap[o]; if (g < 7) { if (mixed) TF = S_[MX.at(X0, Y0, 'patch', L + 1).i].turf; const dn = (y + 1 < H && own[o + W] === 2), nr = y + 5 < H && (own[o + W * 3] === 2 || own[o + W * 5] === 2 || own[o + W * 2] === 2 || dn), b = hash(X0 >> 1, Y0 >> 2, 77); if (nr) { if (dn) P.put(lay, L, x, y, pick(TF, b > .4 ? 4 : 3)); else if (g < 5 && b > .5) P.put(lay, L, x, y, pick(TF, b > .86 ? 4 : 3)); } else { const lf = x > 0 && own[Math.max(0, o - 6)] === 3, rt = own[Math.min(n - 1, o + 4)] === 3; if (g < 1.4) P.put(lay, L, x, y, pick(TF, 1)); else if (g < 3.2 && b > .35) P.put(lay, L, x, y, pick(TF, rt && !lf ? 1 : rt ? 1 : 3)); } } }
        continue;
      }
      if (mine === 3) { if (mixed) band(o, x, y, S_[MX.at(X0, Y0, 'rim', lvl[o] + 1).i]); else band(o, x, y, st); continue; }
      const L = faceOf(o, ty * w + tx), lay = LAY[L][ty * w + tx];
      // lip and foot go with the ground above and below, the wall between them goes block by block
      const v = V[o], u = U[o]; let seam = 99, above = false, F = st.rock, sf = st, sr = st; if (mixed) { const c = lvl[o] + 1, k = sliver(o, x), q = k ? MX.at(X0 + k, Y0, 'rim', c) : MX.at(X0, Y0, 'block'); sr = S_[q.i]; F = sr.rock; seam = q.seam; above = q.above; st = k ? S_[q.i] : v < 34 ? lipOf(x, y - v, c) : S_[q.i]; TF = st.turf; sf = u < 24 && !k ? footOf(x, y + u) : st; }
      const A = hangOf(st, x), hang = A.h[x], sl = st.calm ? tilt(x, y, st.calm) : tilt(x, y, 5);
      if (v <= hang && TF) { const q = hash(X0 >> 1, v >> 2, 9), k = v / hang; P.put(lay, L, x, y, pick(TF, st.lip ? st.lip(k, q, v) : v === 1 ? (q > .5 ? 3 : 2) : k > .72 ? 0 : q > .62 ? 2 : 1)); continue; }
      // where the wall gets higher or lower the rock changes along a crack, not along the edge of a tile
      const oc = crackAt(o, x, X0, v), n_ = steps(oc), big = n_ >= TALL ? form(BIG, X0, v, u, TOP[oc] - lift, sr.name) : null, crack = oc !== o && (TOP[oc] !== TOP[oc - 1] || steps(oc) !== steps(oc - 1)) && (n_ >= TALL || steps(oc - 1) >= TALL); if (big) F = tallRock(MX && mixed ? sr : st); const f = big ? Math.min(F.H - 1, v + big.dy) * FW + mod(X0 + big.dx, FW) : Math.min(F.H - 1, v + (st.top ?? 0)) * FW + mod(X0 + (st.shift ?? 0) + (TOP[o] - lift) * 197, FW); let r = F.r[f], t = F.t[f], d = 0; if (big) { d = big.d; if (t > big.most) t = big.most; } if (crack) { t = 0; d = 0; } if (seam < 1.1) t = big ? Math.max(1, t - 1) : 0; else if (seam < 2.4 && above && t) t = Math.min(5, t + 1);
      if (st.earth) { const e = A.e[x]; if (v < e) { r = -1; const q = pnoise(X0 / 5, v / 3, 4096, 61); t = v > e - 1.4 ? 1 : q > .7 ? 4 : q < .22 ? 2 : 3; if (hash(Math.floor((X0 + (hash(X0 >> 2, v >> 2, 62) - .5) * 2.4) / 2), 1, 63) > .93 && v < e + 6) t = 5; } }
      if (v < hang + 2.6) d -= 2; else if (v < hang + 5) d -= 1; if (sl > .32) d -= -1; else if (sl < -.32) d -= 1; if (u < 5 && t > 1) d -= 1;
      const Lf = own[o - 1] !== 2 && x > 0, Rt = own[o + 1] !== 2 && x < W - 1; if (Lf || Rt) { t = 0; d = 0; } else if (u === 1) { t = 0; d = 0; }
      const R = r < 0 ? st.earth.ramp : F.ramps[r]; if (t > 0 && d < 0) t = Math.max(1, t + d); else t += d;
      if (sf !== st) { st = sf; TF = st.turf; } const climb = st.wet && wet && wet(x + ox >> 5, y + u + oy >> 5) === 2 || st.foot === false && !(st.wet && !(BASE[o] === SEA && sea(x, y + u))) ? 0 : hangOf(st, x).c[x]; if (u <= climb && TF) { const k = u / climb; P.put(lay, L, x, y, pick(TF, st.soft ? (k > .86 ? 4 : k > .5 ? 3 : 2) : k > .8 ? 3 : k > .4 ? 2 : 1)); continue; }
      // tide: wet dark rock, weed and shells, a line of foam where the water moves
      if (st.wet && BASE[o] === SEA && u < 44 && sea(x, y + u) && u <= st.wet + pnoise(X0 / 15, 4, 4096, 88) * 9) { const q = pnoise(X0 / 5, Y0 / 6, 4096, 89); t = Math.max(0, t - (u < st.wet * .6 ? 2 : 1)); if (u < 2.5 + pnoise(X0 / 7, 2, 4096, 90) * 4) { P.put(lay, L, x, y, FOAM[u < 2 ? 2 : 1]); continue; } if (q > .62 && u < st.wet) { P.put(lay, L, x, y, pick(st.weed, u < 9 ? 1 : 2)); continue; } if (hash(X0 >> 1, Y0 >> 1, 91) > .985) { P.put(lay, L, x, y, pick(R, 5)); continue; } }
      P.put(lay, L, x, y, pick(R, t));
    }
  };
  for (let ty = py0; ty < py1; ty++) for (let tx = px0; tx < px1; tx++) paintTile(tx, ty);
  /** A side of raised ground is not quite straight, so a few px of wall show beside its kerb. They are of the kerb's own land: how many px away the kerb is, 0 = this is a real wall. */
  function sliver(o, x) { let a = 0, b = 0; while (a < 9 && x - a > 0 && own[o - a] === 2) a++; while (b < 9 && x + b < W - 1 && own[o + b] === 2) b++; if (a + b > 9) return 0; return own[o - a] === 3 && lvl[o - a] === lvl[o] ? -a : own[o + b] === 3 && lvl[o + b] === lvl[o] ? b : 0; }
  /** The ground of a slope lies over whatever this tile shows: the wall, or the ground of either end. */
  function wayAt(w, o, x, y, tx, ty, st) { const t = ty * land.w + tx, shown = LAY[w.level + 1]?.[t] === FACE, L = shown ? w.level + 1 : cells[w.level + 1]?.[(ty + 1) * CW + tx + 1] ? w.level + 2 : w.level + 1; P.put(shown ? FACE : FOOTING, L, x, y, wayPx(w, x + ox, y + oy - 32, soil ?? (() => st.turf.rgb[2]), st.side)); return [shown ? FACE : FOOTING, L]; }
  /** Sides and back, of the stone that belongs to the ground on them: a kerb of broken rock along the drop. Left lit, right dark, back a bright crest. */
  function band(o, x, y, st) {
    const g = -gap[o], c = lvl[o], lay = LAY[c][(y >> 5) * w + (x >> 5)], X0 = x + ox, Y0 = y + oy, out = (dx, dy) => { const a = x + dx, b = y + dy; if (a < 0 || b < 0 || a >= W || b >= H) return false; const q = b * W + a; return !(own[q] && lvl[q] >= c); };
    const west = out(-14, 0), north = out(0, -14), east = out(14, 0), along = north && !west && !east ? X0 : Y0 + (north ? X0 : 0), R = st.side ?? st.rock.ramps[0], TF = st.turf, wild = pnoise(along / 46, c - lift, 4096, 59), rim = out(-1, 0) || out(0, -1) || out(1, 0) || out(0, 1);
    // stretches where the turf rolls over the edge, stretches of bare rock
    const over = TF ? clamp((wild - (st.grown ?? .48)) * 60, -9, IN.rock + 6) + tuft(along, 21, 0, 7) : 0; if (TF && g < over) { const q = hash(X0 >> 1, Y0 >> 2, 58), k = g / IN.rock; P.put(lay, c, x, y, pick(TF, st.soft ? (rim ? 0 : west ? (k > .8 ? 1 : 4) : north ? (k > .8 ? 1 : k > .6 ? 2 : 4) : k > .75 ? 0 : k > .4 ? 1 : 2) : rim ? 0 : west ? (k > .7 ? 1 : q > .55 ? 3 : 2) : north ? (k > .72 ? 1 : k < .2 && q > .5 ? 4 : q > .6 ? 3 : 2) : st.grassy === false ? (k > .75 ? 0 : 1) : k > .55 || q > .7 ? 0 : 1)); return; }
    // broken blocks of very different length, their outer edge chipped, two courses where the band is wide
    const size = st.block ?? 26, cour = g > 6.5 + wob(X0, Y0, 63, 12) * 2 ? 1 : 0, jt = k => hash(k, (c - lift) * 7 + cour, 51) * size * .8; let i = Math.floor(along / size); if (along < i * size + jt(i)) i--; const f = along - i * size - jt(i), f2 = (i + 1) * size + jt(i + 1) - along, s = hash(i, (c - lift) * 3 + cour, 53); let t;
    if (rim) t = 0; else if (f < 1.2) t = 0; else if (north) t = cour ? (out(0, -3 - Math.round(s * 2)) ? 5 : f < 2.4 ? 5 : 4) : g < 2.5 ? 1 : f < 2.4 ? 4 : f2 < 5 ? 2 : 3; else if (west) t = cour ? (out(-3, 0) || f < 2.6 ? 5 : 4) : g < 2.5 ? 2 : f < 2.4 ? 4 : 3; else t = cour ? (f < 2.4 ? 3 : 1 + (s > .5)) : f < 2.4 ? 4 : g < 2.5 ? 2 : 3;
    if (s > .7 && !rim && f >= 2.6) t = Math.max(1, t - 1); if (!rim && f2 < 1.4 && t > 1) t--; P.put(lay, c, x, y, pick(R, t));
  }
  return res;
}
