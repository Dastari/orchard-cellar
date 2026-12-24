/**
 * Rock faces. A facade is a big picture of rock, 16 tiles wide (it closes on itself) and 6 tiles deep, seen from the lip downwards.
 * Any wall in the game is a window into it: column = place on the map, row = depth under the lip. So shapes run over many tiles and a tall wall is one face.
 * deep: rows of the picture; walls of three steps and more have their own, deeper and calmer ones (massif.mjs).
 * Each px holds a ramp number and a step on that ramp, so light and shade can move it afterwards.
 */
import { hash, clamp, mod, rnd, pnoise, sin, hypot, angle } from './core.mjs';
export { rnd, pnoise };
export const FW = 512, FH = 224;
export const facade = (ramps, fill = [0, 1], FW = 512, FH = 224) => { const n = FW * FH, F = { ramps, W: FW, H: FH, r: new Uint8Array(n).fill(fill[0]), t: new Int8Array(n).fill(fill[1]), z: new Int16Array(n).fill(-1) }; F.put = (x, y, r, t, z) => { if (y < 0 || y >= FH) return; const o = y * FW + mod(x, FW); F.r[o] = r; F.t[o] = t; if (z !== undefined) F.z[o] = z; }; F.get = (x, y) => { const o = clamp(y, 0, FH - 1) * FW + mod(x, FW); return [F.r[o], F.t[o]]; }; return F; };
/** Broken line through nodes: value at v in 0..1. */
const bent = (R, n, amp) => { const k = Array.from({ length: n + 1 }, () => R(-amp, amp)); return v => { const q = clamp(v, 0, .9999) * n, i = Math.floor(q), u = q - i; return k[i] + (k[i + 1] - k[i]) * u; }; };
let Z = 0;
/**
 * One mass of rock: lit top, lit left side, broad front, dark right side; front broken by slanting cuts into flat planes.
 * o: rough 0..1, lean px per px, top: thickness of the lit top, moss: ramp for the top, ramp, base step shift.
 */
export function mass(F, x, y, w, h, seed, { lean = 0, top = 4, ramp = 0, moss = 0, mossRamp = 1, d = 0, cuts = 2, side = .22, dark = .26, crack = .5, chip = 1, flat = 0, gable = .34, facet = 1, calm = false } = {}) {
  const R = rnd(seed), L = bent(R, 4, w * .07 * chip), Q = bent(R, 4, w * .07 * chip), A = bent(R, 3, w * .06), B = bent(R, 3, w * .06), peak = R(.2, .75), drop = flat ? 0 : R(.12, gable) * w, tilt = R(-1, 1), foot = bent(R, 5, flat ? 1 : 2.5), z = ++Z, crown = bent(R, 5, flat ? .8 : 1.8);
  const cut = Array.from({ length: cuts }, () => ({ v: R(.12, .9) * h, s: R(-.9, .9), a: R() < .5 ? 1 : -1, from: R(0, .5), to: R(.55, 1) })), ck = R() < crack && w > 22 ? { x: R(.35, .72) * w, len: R(.35, .9) * h, b: bent(R, 5, 3) } : null;
  const FC = Array.from({ length: Math.max(3, Math.round(w * h * facet / 520)) }, () => ({ x: R(0, w), y: R(0, h), a: [-1, 0, 0, 0, 1][Math.floor(R(0, 4.99))] })), near = (i, j) => { let b = 1e9, c = 1e9, p = null, q = null; for (const f of FC) { const X = i - f.x, Y = (j - f.y) * .72 + X * .25, D = X * X + Y * Y; if (D < b) { c = b; q = p; b = D; p = f; } else if (D < c) { c = D; q = f; } } return [p, q, Math.sqrt(c) - Math.sqrt(b)]; };
  const mos = R(0, 1), M1 = R(6, 11);
  for (let i = -4; i <= w + 4; i++) {
    const u = i / w, roof = Math.abs(u - peak) / (u < peak ? peak : 1 - peak) * drop + crown(u), y0 = Math.round(y + roof), y1 = Math.round(y + h + foot(u) - Math.max(0, Math.abs(u - .5) - .36) * 22);
    for (let j = y0; j <= y1; j++) {
      const v = (j - y) / h, sk = Math.round(lean * (j - y)), l = L(v), r = w + Q(v); if (i < l || i > r) continue; const el = i - l, er = r - i, et = j - y0, eb = y1 - j, a = w * side + A(v), b = w * (1 - dark) + B(v);
      let t; const tp = top * (1 - .6 * Math.abs(u - peak));
      if (et < tp && i > l + 1) t = u < peak ? 5 : 4; else if (el < a) t = 4; else if (i < b) t = 3; else t = 2;
      if (et >= tp) { if (facet) { const [p, q, e] = near(i, j - y); t += p.a; if (e < 1.5 && q && p.a !== q.a) t = p.a > q.a && (q.x > p.x || q.y > p.y) ? Math.min(5, t + (e < .9 ? 1 : 0)) : t; else if (e < .8 && hash(j >> 3, seed, 4) > .5) t -= 1; }
        if (Math.abs(el - a) < .8 && (calm ? hash(j >> 4, seed, 5) > .66 : hash(j >> 2, seed, 5) > .3)) t = 5; if (et < tp + 1.2) t -= 1; if (v > .82) t -= 1;
        if (ck && Math.abs(i - ck.x - ck.b((j - y) / ck.len)) < .8 && j - y < ck.len) t = 1; else if (ck && Math.abs(i - 1.4 - ck.x - ck.b((j - y) / ck.len)) < .7 && j - y < ck.len) t = Math.min(5, t + 1); }
      else if (et < 1) t = u < peak + .1 && hash((x + i) >> 3, seed, 8) > .25 ? 6 : 5;
      let rp = ramp; if (moss) { const g = pnoise((x + i) / 9, (y + j) / 7, 57, 31), deep = tp + M1 * moss * (g * 1.6 - .35 + (mos - .5) * .8); if (et < deep) { rp = mossRamp; t = et < 1 ? 4 : et < deep * .55 ? 3 : et > deep - 1.2 ? 1 : 2; if (el > w * .75) t -= 1; } }
      if (er < 1 || eb < 1) t = 0; else if (el < 1) t = 1; else if (eb < 2.2) t = Math.min(t, 1);
      F.put(x + i + sk, j, rp, clamp(t + (rp === ramp ? d : 0), 0, 6), z);
    }
  }
}
/** Shade thrown by whatever stands out further: one step down, right of and under it. */
export function castShade(F, dx = 5, dy = 3) { const FH = F.H, t = F.t.slice(), at = (x, y) => y < 0 || y >= FH ? 0 : F.z[y * FW + mod(x, FW)]; for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { const z = at(x, y); let s = 0; for (let k = 1; k <= dx; k++) if (at(x - k, y - Math.round(k * dy / dx)) > z + 0) { s = 1; break; } if (s && F.t[y * FW + x] > 1) t[y * FW + x] = F.t[y * FW + x] - 1; } F.t = t; }
/** DIRECTION 1. Crag: big broken blocks leaning on each other, upright cracks, small ledges. */
export function crag(ramps, { seed = 1, moss = 0, wide = [30, 84], tall = [38, 92], small = .5, lean = .07, top = 6, mossy = .35, gable = .3, dull = .25, side = [.2, .38], dark = [.2, .36], cuts = 4, crack = .5, facet = 1, deep: FH = 224 } = {}) {
  Z = 0; const F = facade(ramps, [0, 1], FW, FH), R = rnd(seed), piles = []; let x = 0; while (x < FW - 12) { let w = R(...wide); if (FW - x - w < 24) w = FW - x; piles.push([x, w]); x += w; }
  // upright piles side by side, each a stack of masses broken at its own heights; the ones that stand out are drawn last
  piles.map((p, i) => [p, hash(i, 1, seed)]).sort((a, b) => a[1] - b[1]).forEach(([[x0, w], out], i) => { let y = -R(4, 70); const st = []; while (y < FH) { const h = R(...tall); st.push([y, h]); y += h; }
    for (const [y0, h] of st.reverse().sort((a, b) => a[0] - b[0])) { const k = Math.round(y0 * 3 + i * 41), g = 3 + out * 5; mass(F, Math.round(x0 - g + R(-3, 3)), Math.round(y0 - 6), Math.round(w + g * 2 + R(-4, 5)), Math.round(h + 26), seed * 100 + k, { lean: R(-lean, lean), moss: R() < mossy ? moss : 0, top: R(top * .5, top * 1.5), cuts: Math.floor(R(1, cuts)), d: out < dull ? -1 : 0, gable, side: R(...side), dark: R(...dark), crack, facet, calm: FH > 224 });
      if (R() < small) { const s = R(13, 28); mass(F, Math.round(x0 + R(-.2, .9) * w), Math.round(y0 + h - R(4, 26)), Math.round(s), Math.round(s * R(.8, 1.5)), seed * 90 + k, { cuts: 1, moss: R() < mossy ? moss : 0, top: 4, crack: 0, gable }); } } });
  castShade(F); return F;
}
/** DIRECTION 2. Layers: long flat beds of different stone and thickness, some standing out as shelves, some worn back. */
export function layers(ramps, { seed = 1, thick = [7, 17], len = [38, 120], mix = null, wave = 5, moss = .5, jut = .35, hollow = .22, start = 6, deep: FH = 224 } = {}) {
  Z = 0; const F = facade(ramps, [0, 1], FW, FH), R = rnd(seed), beds = []; let y = start; while (y < FH + 20) { const h = typeof thick === 'function' ? thick(beds.length, R) : R(...thick); beds.push([y, h, R(1, 9), R(0, 6.28)]); y += h; }
  const bend = (x, b) => sin(x / FW * 6.283 * 2 + b[3] * .3) * wave * .6 + sin(x / FW * 6.283 * 5 + 1 + b[0] * .02) * wave * .4;
  beds.forEach((b, k) => { let x = R(0, 60); const end = x + FW, rp = mix ? mix[k % mix.length] : 0; while (x < end - 10) { let w = R(...len); if (end - x - w < 24) w = end - x; slab(F, x, w, b, k, rp, q => bend(q, b), seed * 50 + k * 13 + Math.round(x), { moss, jut, hollow }); x += w; } });
  castShade(F, 3, 4); return F;
}
function slab(F, x, w, [y, h], k, rp, bend, seed, { moss, jut, hollow }) {
  const R = rnd(seed), kind = R(), out = kind < jut ? 1 : kind > 1 - hollow ? -1 : 0, z = k * 4 + 4 + out * 6, lift = out > 0 ? R(1, 4) : 0, L = bent(R, 3, 2.5), Q = bent(R, 3, 2.5), T = bent(R, Math.max(3, Math.round(w / 14)), 1.4), grass = out > 0 && R() < moss, line = [R(.35, .5), R(.62, .8)], tone = R() < .3 ? -1 : 0, seams = Array.from({ length: Math.floor(w / 46) }, () => R(.15, .85) * w);
  for (let i = 0; i < w; i++) { const X = Math.round(x + i), c = bend(X), y0 = Math.round(y + c + T(i / w) - lift), y1 = Math.round(y + h + c + (out > 0 ? 1 : 1));
    for (let j = y0; j <= y1; j++) { const et = j - y0, eb = y1 - j, v = et / Math.max(1, y1 - y0), el = i - Math.abs(L(v)), er = w - 1 - i - Math.abs(Q(v)); if ((el < 0 || er < 0) && out >= 0) { if (el < -1 || er < -1) continue; }
      let t = out < 0 ? 2 : v < .45 ? 4 : 3, r = rp; if (out < 0 && et < 3) t = 1; if (out > 0 && et < 2) t = 5; if (out >= 0 && et < 1) t = out > 0 ? 6 : 5; t += tone * (t > 1 && t < 5 ? 1 : 0);
      for (const l of line) if (Math.abs(v - l) < .5 / h && hash(Math.floor((X + 5) / 13), k, seed & 7) > .42) t -= 1;
      if (er < 5 && t > 2) t -= 1; if (el < 2 && el >= 1 && out >= 0) t = Math.min(6, t + 1);
      for (const s of seams) { const q = i - s - (v - .5) * 3; if (Math.abs(q) < .7 && v > .1) t = 1; else if (q > 0 && q < 1.8 && v > .1) t = Math.min(5, t + 1); }
      if (eb < 1 || er < 1 || el < 1) t = out > 0 && eb < 1 ? 0 : 1; else if (out > 0 && eb < 2.5) t = 1; else if (out < 0 && eb > 0) t = Math.min(t, 2);
      F.put(X, j, r, clamp(t, 0, 6), z); }
    if (grass) { const n = pnoise(X / 7, k, 73, 9), g = Math.round(n * 7 - 1); for (let j = -2; j < g; j++) if (y0 + j >= 0 && i > 2 && i < w - 3) F.put(X, y0 + j, 1, j < -1 ? 4 : j < g * .5 ? 3 : j >= g - 1 ? 1 : 2, z); }
  }
}

/** A loose stone: one mass on nothing, as a picture. Foot in the middle of the lower edge. */
export function boulder(ramps, w, h, seed, o = {}) { const FW = w + 48, F = facade(ramps, [0, 1], FW, h + 60); mass(F, 8, 40, w, h, seed, { cuts: 1 + seed % 2, top: Math.max(3, h * .2), crack: .2, gable: .3, chip: 1.5, ...o }); const W = w + 16, H = h + 44, S = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4), foot: h + 40 }; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const q = y * FW + x; if (F.z[q] < 0) continue; const R = ramps[F.r[q]].rgb, c = R[Math.min(R.length - 1, F.t[q])], p = (y * W + x) * 4; S.data[p] = c[0]; S.data[p + 1] = c[1]; S.data[p + 2] = c[2]; S.data[p + 3] = 255; } return S; }
/** Basalt: upright six-sided columns, broken off at different heights. glow: ramp number of the fire in the deepest cracks. */
export function columns(ramps, { seed = 1, wide = [11, 19], tall = [44, 150], glow = 0, plates = 6, deep: FH = 224 } = {}) {
  Z = 0; const F = facade(ramps, [0, 1], FW, FH), R = rnd(seed), cols = []; let x = 0; while (x < FW - 6) { let w = Math.round(R(...wide)); if (FW - x - w < 9) w = FW - x; cols.push([x, w]); x += w; }
  cols.map((c, i) => [c, pnoise(i / 2.6, 0, 64, seed) * .75 + hash(i, 5, seed) * .25, i]).sort((a, b) => a[1] - b[1]).forEach(([[x0, w], out, i]) => { let y = -Math.round(R(0, 90)), z = ++Z * 2 + Math.round(out * 40); const g = Math.round(out * 3);
    while (y < FH) { const h = Math.round(R(...tall)), a = x0 - g, W = w + g * 2, l = Math.round(W * R(.24, .34)), r = Math.round(W * R(.66, .76)), cap = Math.round(R(plates * .6, plates * 1.4)), joint = R(16, 34), jo = R(0, 20), dull = out < .34 ? 1 : 0, shade = (e, f) => e < l ? 4 : e < r ? 3 : 2;
      for (let j = 0; j <= h; j++) for (let e = 0; e < W; e++) { const slope = e < l ? (l - e) * .45 : e > r ? (e - r) * .45 : 0, v = j - slope, c = cap; let t; if (v < 0) continue; const back = Math.abs(e - W / 2) / W; if (v < c - back * 3) t = v < 1 ? 6 : e < W * .55 ? 5 : 4; else { t = shade(e) - dull; const u = (j + jo + (e < l ? -e * .3 : e > r ? (e - r) * .3 : 0)) % joint; if (v < c - back * 3 + 1.2) t -= 1; if (u < 1) t -= 1; else if (u < 2 && e < r) t += 1; if (e === l || e === l + 1 && hash(j >> 2, i, 3) > .6) t += 1; if (hash(e >> 1, (y + j) >> 3, seed + 4) > .93) t -= 1; }
        if (e === 0) t = 1; else if (e === W - 1) t = 0; F.put(a + e, y + j, 0, clamp(t, 0, 6), z); }
      y += h; z++; } });
  castShade(F, 4, 2); if (glow) for (let i = 0; i < 9; i++) { const c = cols[Math.floor(R(0, cols.length))]; let gx = c[0] - 1; const y0 = R(0, FH - 40), n = R(14, 60); for (let j = 0; j < n; j++) { const y = Math.round(y0 + j), k = 1 - Math.abs(j / n - .5) * 2; if (hash(j >> 2, i, 7) > .82) gx += hash(j, i, 8) > .5 ? 1 : -1; F.put(gx, y, glow, k > .5 ? 4 : 3); if (k > .35) F.put(gx + 1, y, glow, k > .7 ? 3 : 2); F.put(gx - 1, y, 0, 0); F.put(gx + 2, y, glow, 1); } } return F;
}
/** Cave rock: swollen lumps, wet hollows, dripstone. */
export function cavern(ramps, { seed = 1, wide = [26, 78], damp = 0, deep: FH = 224 } = {}) {
  Z = 0; const F = facade(ramps, [0, 1], FW, FH), R = rnd(seed); for (let y = -30; y < FH + 10; y += 17) { let x = R(0, 50); const e = x + FW; while (x < e) { const w = R(...wide), h = w * R(.6, .95); lump(F, Math.round(x), Math.round(y + R(-10, 10)), w, h, seed * 70 + Math.round(x + y * 3)); x += w * .72; } } castShade(F, 4, 4);
  if (damp) for (let i = 0; i < 22; i++) { const x0 = R(0, FW), y0 = R(0, FH), n = R(8, 26); for (let j = 0; j < n; j++) { const w = (1 - j / n) * 3; for (let e = -w; e <= w; e++) { const [r, t] = F.get(Math.round(x0 + e), Math.round(y0 + j)); if (r === 0 && t > 0) F.put(Math.round(x0 + e), Math.round(y0 + j), damp, clamp(t - 1 + (e < 0 ? 1 : 0), 1, 4)); } } } return F;
}
function lump(F, x, y, w, h, seed) { const z = ++Z, R = rnd(seed), k = Array.from({ length: 4 }, () => R(-.09, .09)), d = R() < .3 ? 1 : 0; for (let j = -h * .6; j < h * .6 + 30; j++) for (let i = -w * .6; i < w * .6; i++) { const a = angle(j, i), r = hypot(i / w * 2, Math.min(j, h * .4) / h * 2) * (1 + k[0] * sin(a * 2 + seed) + k[1] * sin(a * 3 + 1) + k[2] * sin(a * 5)); if (r > 1 || (j > h * .4 && Math.abs(i / w * 2) > .92)) continue; const e = 1 - r, l = -(i / w) * .9 - (j / h) * 1.15 + (pnoise((x + i) / 13, (y + j) / 9, 40, 9) - .5) * .35; let t = l > .5 ? 5 : l > .22 ? 4 : l > -.12 ? 3 : l > -.42 ? 2 : 1; if (e < .05 || hypot(i, j) > 0 && e * w < 1.6) t = l > .3 ? 2 : 0; else if (e * w < 4 && l > .55) t = 6; F.put(x + Math.round(i), Math.round(y + j), 0, clamp(t - d, 0, 6), z); } }
