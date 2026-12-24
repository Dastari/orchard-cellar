/**
 * A thin ramp worn into the edge of a cliff, straight up its front. It stands where a flight of steps stands and has the same tiles: only the look is another one.
 * Feet have cut a notch into the edge; earth, stones, sand or snow come down through it and lie as a fan at the foot. No treads, no posts. The rock is broken off on both sides, never the same left and right.
 * All by rule: the rock from its style, the ground above and below from the painted map, the bare ground from bare.mjs. The place on the map decides how it leans, bends and where the stones lie, so no two are alike.
 * ramp(O, k, { x, w, lip, foot, up, low, bareUp, bareLow, seed }): x first tile and w tiles wide; lip, foot: px rows of the edge above and of the foot of the wall; up(X, Y), low(X, Y): colour of the ground above and below at a px, null for water.
 */
import { clamp, hash, pnoise, rnd } from './core.mjs'; import { boulder } from './facade.mjs'; import { dust, fit } from './bare.mjs'; import { px as dot, stick } from './pen.mjs';
const lerp = (a, b, t) => a + (b - a) * t, ease = t => { const q = clamp(t); return q * q * (3 - 2 * q); };
export function ramp(O, k, { x, w, lip, foot, up, low, beside = up, bareUp, bareLow, high = 1, seed = 1 }) {
  const Q = rnd(seed * 31 + 7), H = foot - lip, steps = Math.max(1, Math.round((H - 14) / 32)), mid = (x + w / 2) * 32, S = k.side.rgb, half = w * 16 - (w > 1 ? 4.5 : 3), top = lip - 27, end = foot + 30;
  // where its middle goes: it leans to one side and bends once, on high walls several times, but always stays in its own tiles
  const lean = Q(-1, 1) * (w > 1 ? 7 : 5), bow = (steps > 1 ? Q(5, 8) : Q(3, 6)) * (Q() < .5 ? -1 : 1), turns = steps < 2 ? .5 : .55 + steps * .2 + Q(0, .35), phase = Q(0, 1), tri = u => { const f = u - Math.floor(u); return f < .5 ? ease(f * 2) * 2 - 1 : 1 - ease(f * 2 - 1) * 2; };
  const mx = Y => { const v = (Y - lip) / H; return mid + lean * (.5 - v) + bow * tri(phase + (v + (pnoise(v * steps * .9, 5, 4096, seed) - .5) * .35) * turns); }, jag = (Y, side, z, s) => pnoise(Y / z + side * 40, 1, 4096, seed + s) - .5;
  /** Half width of the ground in the notch: worn wide at the edge, narrow in the rock, a fan at the foot. */
  const hw = (Y, side) => { const v = (Y - lip) / H, a = half * lerp(.92, w > 1 ? (steps > 1 ? .6 : .72) : .78, ease(v * 1.6)) + (v < .16 ? (.16 - v) * half * 1.4 : 0) + (v > .7 ? ease((v - .72) / .5) * half * .7 : 0); return Math.max(5, a + jag(Y, side, 9, 11) * 6 + (w > 1 ? jag(Y, side, 26, 15) * 13 : 0) + jag(Y, side, 3.2, 12) * 3); };
  /** Width of the broken rock beside it: nothing at the edge above, most in the middle of the wall. */
  const cut = (Y, side) => { const v = (Y - lip) / H; if (v < -.02 || Y >= foot + 1) return 0; return (high > 1 && Y < foot - high * 32 - 10 ? .55 + .45 * clamp(1 - (foot - high * 32 - 10 - Y) / 60) : 1) * clamp(3 + ease(v * 3) * 6 + (hash(Math.floor((Y + side * 7) / 13), side + 3, seed) - .5) * 7 + jag(Y, side, 4, 13) * 3, 2, 13) * (Y > foot - 6 ? .8 : 1); };
  const tint = b => dust(b[0], S, b[2]), around = (f, Y) => { const s = [0, 0, 0]; let n = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) { const c = f(Math.round(mid - 60 + i * 24), Y + j * 9); if (c) { n++; for (let m = 0; m < 3; m++) s[m] += c[m]; } } return n ? s.map(v => v / n) : null; }, U = fit(tint(bareUp), around(beside, lip - 60)), uq = bareUp[1], L = fit(tint(bareLow), around(low, foot + 6)), lq = bareLow[1];
  // on a high wall the notch runs back into the hill. Its sides look past us, so all one sees of them is the edge: the ground above goes up to it
  const front = foot - high * 32 - 14; if (high > 1) for (let Y = lip - 22; Y < front + 4; Y++) for (let X = x * 32 - 25; X < (x + w) * 32 + 25; X++) { if (Y > front - 3 + (pnoise(X / 5, 2, 4096, seed + 8) - .5) * 9) continue; const c = beside(X, Y); if (c) dot(O, X, Y, c); }
  for (let Y = top; Y < end; Y++) {
    const c = mx(Y), v = (Y - lip) / H, l = c - hw(Y, 0), r = c + hw(Y, 1), reach = high > 1 && Y > foot - high * 32 - 10 && Y < foot ? 7 + jag(Y, 2, 8, 16) * 6 : -99, cl = Math.max(cut(Y, 0), l - x * 32 + reach), cr = Math.max(cut(Y, 1), (x + w) * 32 - r + reach), wall = Y >= lip && Y < foot;
    for (let X = Math.floor(l - cl - 1); X <= Math.ceil(r + cr + 1); X++) {
      if (X < l || X > r) { if (!wall) continue; const left = X < l, d = left ? l - X : X - r, W = left ? cl : cr; if (d > W + .5) continue;
        // broken rock: on the left it looks away from the light, on the right it looks into it
        const q = (Y + d * (left ? .3 : -.3) + (pnoise(X / 6, Y / 11, 4096, seed + 14) - .5) * 17) / 14, n = Math.floor(q), f = hash(n, left ? 1 : 2, seed + 20), crack = q - n < .08 && pnoise(X / 5, Y / 5, 4096, seed + 17) > .4; let t = left ? (f < .4 ? 1 : 2) : f < .3 ? 3 : f < .75 ? 4 : 5; if (d > W - 1.2) t = left ? 4 : 5; if (d < 1) t = left && f < .6 ? 1 : left ? 2 : 1; if (crack) t = left ? 0 : 2; dot(O, X, Y, S[clamp(t, 0, S.length - 1)]); continue; }
      const e = Math.min(X - l, r - X), g = pnoise(X / 11, Y / 8, 4096, seed + 1) * .66 + pnoise(X / 3.4, Y / 3, 4096, seed + 2) * .34, open = Y < lip ? (Y - top) / (lip - top) : Y > foot ? 1 - (Y - foot) / (end - foot) : 1;
      // at both ends the ground of the place comes in from the sides
      if (open < 1 && open * (.5 + .8 * clamp(e / 10)) + (g - .5) * .95 < .5) continue;
      const q = clamp(v + (pnoise(X / 9, Y / 7, 4096, seed + 3) - .5) * .7), below = q > .5, C = below ? L : U, share = lerp(uq, lq, ease(v)), own = (below ? low : up)(X, Y);
      const mean = (clamp(e / 8) - .45) * .7 + (g - .5) * 1.1 + (share - .5) * 1.4, runnel = Math.abs(X - c - (pnoise(Y / 13, 2, 4096, seed + 4) - .5) * half * 1.3) < 1.1 && pnoise(Y / 15, 3, 4096, seed + 5) > .42;
      let col = mean > 0 || !own ? C[clamp(g > .6 ? 5 : g < .3 ? 3 : 4, 0, C.length - 1)] : own.map(a => a * (own[1] > 185 ? .78 : .85)), m = 1; if (wall && runnel) m = .8; else if (wall && Math.abs(X - 1 - c - (pnoise(Y / 13, 2, 4096, seed + 4) - .5) * half * 1.3) < 1.1 && pnoise(Y / 15, 3, 4096, seed + 5) > .42) m = 1.07;
      // it slopes towards us, so it is a little darker than flat ground, and the rock on the left throws its shade on it
      if (wall) { m *= .95; const s0 = 2 + Math.min(4, cl * .4); if (X - l < s0 * .6) m *= .76; else if (X - l < s0) m *= .87; else if (r - X < 1.5) m *= .87; if (Y - lip < 3 && Y >= lip) m *= 1.05; }
      dot(O, X, Y, col.map(a => clamp(a * m, 0, 255)));
      const p = hash(X >> 1, Y >> 1, seed + 6); if (p > .984) dot(O, X, Y, C[Y & 1 ? 1 : C.length - 1]);
    }
  }
  // stones: broken out of the edge, some still in the wall, some rolled to the foot; more on one side than on the other
  const heavy = Q() < .5 ? 0 : 1, R = k.loose ?? k.rock.ramps, B = []; for (const side of [0, 1]) { const n = Math.round((side === heavy ? 2 : 1) + (steps - 1) * .5 + Q(-.4, .8)); for (let i = 0; i < n; i++) B.push([side, lerp(lip + 9, foot + 5, clamp((i + Q(.15, .85)) / n)), Math.round(Q() < .3 ? Q(15, 21) : Q(6, 13))]); } B.push([1 - heavy, foot + Q(7, 13), Math.round(Q(7, 11))], [heavy, foot + Q(9, 17), Math.round(Q(5, 9))]);
  // two at the edge above, never a pair
  B.push([heavy, lip + Q(-3, 2), Math.round(Q(11, 16))], [1 - heavy, lip + Q(3, 10), Math.round(Q(6, 9))]); if (Q() > .5) B.push([heavy, lip + Q(-10, -5), Math.round(Q(5, 8))]);
  B.sort((a, b) => a[1] - b[1]).forEach(([side, Y, z], i) => { const b = boulder(R, z, Math.max(5, Math.round(z * Q(.66, .95))), seed % 97 + i * 5, k.stones ?? {}), X = mx(Y) + (side ? 1 : -1) * (hw(Y, side) + Math.max(cut(Y, side) * .6, 2) + Q(-1, 3)); stick(O, b, Math.round(X - 8 - z / 2), Math.round(Y - b.foot)); });
  // pebbles in the fan, a flat one on the way
  for (let i = 0; i < 9 + w * 5; i++) { const Y = foot + Q(-6, 20), X = mx(Math.min(Y, foot)) + Q(-1, 1) * (half * 1.15 + 5), z = Q() > .7 ? 2 : 1; for (let j = -z; j <= z; j++) for (let a = -z; a <= z; a++) if (a * a + j * j * 1.5 <= z * z + .4) dot(O, X + a, Y + j, S[j >= z ? 1 : j < 0 ? 5 : 4]); }
  // what grows there hangs in over the edge
  if (k.grassy !== false && k.turf) { const G = k.turf.rgb; for (let i = 0; i < 5 + steps * 3; i++) { const side = Q() < .5 ? 0 : 1, Y = i < 5 ? lip + Q(-7, 8) : Q(lip, foot), X = mx(Y) + (side ? 1 : -1) * (hw(Y, side) + Q(0, 5)), n = 3 + Math.floor(Q(0, 3)); for (let b = 0; b < n; b++) { const dx = (b - (n - 1) / 2) * 1.6, h = 3 + Math.floor(Q(0, 4)); for (let j = 0; j < h; j++) dot(O, X + dx + (j > 2 ? Math.sign(dx) : 0), Y - j, G[clamp(1 + Math.floor(j * 1.2), 0, G.length - 1)]); } } }
}
