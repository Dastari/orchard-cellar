/**
 * Water that falls over a wall and moves: FRAMES pictures that close on themselves, for wallSquare({ falls }).
 * A fall: { x, y, w, from, to, water }: w tiles wide from map tile x on; y: last map row on top, on level `from`; row y + 1 lies on level `to`. water: a name of families/ground/waters.mjs, 'fresh' if left out.
 * All noise runs in rings along the way of the water (RING px), so frame FRAMES is frame 0 again and nothing jumps. The pool below is foam only: between it the water of the map shows, whatever moves there.
 */
import { hash, clamp, mod, hypot } from './core.mjs'; import { WATERS } from '../ground/waters.mjs'; import { placeOf } from './openings.mjs'; import { bank } from './pieces.mjs';
/** Calm on purpose: few moments, shown FPS a second, so the water runs down about two tiles a second. */
export const FRAMES = 6, FPS = 5, RING = 68;
/** Smooth noise that closes after `ring` cells downwards. */
const flow = (x, y, ring, s) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, f = q => q * q * (3 - 2 * q), h = (a, b) => hash(a, mod(b, ring), s), a = h(i, j) + (h(i + 1, j) - h(i, j)) * f(u), b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * f(u); return a + (b - a) * f(v); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
/** Falling fresh water in the colours of the painted rivers (sea/fresh.mjs), in the order of WATERS. */
const RIVER = [[44, 104, 129], [132, 191, 189], [105, 175, 177], [69, 147, 154], [62, 138, 148], [155, 207, 202]];
/** One frame. put(x, y, colour, share) in map px of the screen; wet(x, y), brook(x, y): is there open water on that px of the lower, of the upper ground? */
export function falling(put, p, frame, wet = () => true, brook = () => true) {
  const { x0: a, x1: b, lip: y0, foot } = placeOf(p), x0 = a + 4, x1 = b - 4, y1 = foot + 11, w = x1 - x0, seed = mod(p.x * 7 + p.y * 3, 97), name = p.water ?? 'fresh', c = name === 'fresh' ? RIVER : WATERS.kinds[name].c, light = name === 'bog' ? [214, 226, 176] : name === 'lava' ? [255, 214, 96] : [255, 255, 255], foam = [.25, .55, .85].map(t => mix(c[5], light, t)), run = frame / FRAMES * RING;
  for (let x = a - 4; x < b + 4; x++) {
    // the edge the water breaks over is no ruler: it hangs a little in the middle and wavers; the brook above is drawn out into threads of different length
    const u = (x - (x0 + x1) / 2) / (w / 2), lip = y0 + Math.round(flow(x / 9, 3, 999, seed + 8) * 5 - 2 + (1 - u * u) * 2), from = lip - 9 - Math.round(flow(x / 3.4, 6, 999, seed + 9) * 13), end = y1 - 2 + Math.round(flow(x / 5, frame / FRAMES * 3, 3, seed + 10) * 6);
    for (let y = from; y < end; y++) { const v = clamp((y - y0) / (y1 - y0), 0, 1), l = x0 + flow(y / 11, 1, 999, seed) * 6 - 3 - v * 2, r = x1 - flow(y / 11, 5, 999, seed) * 6 + 3 + v * 2; if (x < l || x > r) continue; const e = Math.min(x - l, r - x), Y = y - run; let k;
      if (y < lip) { if (y < lip - 5 && !brook(x, y)) continue; const t = clamp((y - lip + 16) / 16, 0, 1), q = flow(x / 3.4, Y / 17, RING / 17, seed + 2); k = q > .84 - t * .2 ? foam[t > .7 ? 1 : 0] : q > .62 - t * .12 ? c[5] : q > .42 ? c[2] : c[3]; put(x, y, k, 1); continue; }
      const bend = flow(x / 6, 0, 999, seed) * 3, col = flow(x / 3.2, Y / 34 + bend, RING / 34, seed + 2), beat = flow(x / 5, Y / 8.5, RING / 8.5, seed + 3), over = y - lip;
      k = col > .7 ? foam[2] : col > .56 ? foam[1] : col > .4 ? c[5] : col > .26 ? c[1] : c[2]; if (beat > .82) k = c[3]; if (over < 2 + beat * 5) k = foam[over < 2 || beat > .55 ? 2 : 1];
      if (e < 1.2) k = c[0]; else if (e < 2.6) k = c[4]; if (y > end - 7 && flow(x / 4, (y - run) / 4.25, RING / 4.25, seed + 11) > .4) k = foam[2]; put(x, y, k, 1); } }
  // the pool: foam that is born at the foot and drifts away from it
  const cx = (x0 + x1) / 2, R = w * .7, drift = frame / FRAMES * 28; for (let y = -4; y < 30; y++) for (let x = Math.floor(-R); x <= R; x++) { const X = Math.round(cx + x), Yy = y1 + y, d = hypot(x / R, (y + 2) / 30) + (flow((cx + x) / 8, (y1 + y) / 5, 4096, seed + 5) - .5) * .35; if (d > 1 || !wet(X, Yy)) continue; const q = flow(X / 5.5, (y - drift) / 3.5, 8, seed + 6), near = 1 - clamp(d, 0, 1), k = near * .62; if (q > .9 - k) put(X, Yy, q > 1.12 - k ? foam[2] : foam[1], 1); else if (q > .74 - k) put(X, Yy, c[5], 1); else if (near > .16) put(X, Yy, c[2], 1); }
}
/** Is this px of the painted ground open water: left clear for the water of the game, or one of the colours of that water? */
export const watery = (colour, name = 'fresh') => colour === null || WATERS.kinds[name].c.some(c => c[0] === colour[0] && c[1] === colour[1] && c[2] === colour[2]);
/** Stones at lip and pool, which stand still. s: style, or (x, y, 'block') -> style. */
export function fallStones(O, s, p, stand) { const { x0, x1, lip, foot } = placeOf(p), k = mod(p.x * 5 + p.y, 89) + 1, y1 = foot + 4; for (const [x, y, z, n, l] of [[x0 - 2, lip + 8, 24, 0, p.from], [x1 + 3, lip + 10, 22, 3, p.from], [x0 - 6, y1 + 8, 26, 5, p.to], [x1 + 6, y1 + 10, 30, 7, p.to]]) stand(l, y, () => bank(O, s, x, y, z, k + n)); }
