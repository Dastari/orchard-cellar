/**
 * Water that falls over a wall and moves: FRAMES pictures that close on themselves, for wallSquare({ falls }).
 * A fall: { x, y, w, from, to, water }: w tiles wide from map tile x on; y: last map row on top, on level `from`; row y + 1 lies on level `to`. water: a name of families/ground/waters.mjs, 'fresh' if left out.
 * It is a part of the river it stands in and has its colours. The river above is drawn out into streaks and grows dark, bends over the lip, falls in strands, and the foam at the foot grows thin over some tiles while
 * ripples run away from it. Between all of that the water of the map shows, so there is no line where the fall begins or ends.
 * All noise runs along the way of the water in rings of RING px, so frame FRAMES is frame 0 again and nothing jumps.
 */
import { hash, clamp, mod } from './core.mjs'; import { WATERS } from '../ground/waters.mjs'; import { placeOf } from './openings.mjs'; import { bank } from './pieces.mjs';
/** Calm on purpose: few moments, shown FPS a second, so the water runs down about two tiles a second. */
export const FRAMES = 6, FPS = 5, RING = 68;
/** How far a fall changes the river, in px: ABOVE its lip and BELOW its foot. */
export const ABOVE = 76, BELOW = 112;
const hex = s => s.split(' ').map(c => [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16))), mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
/** The painted rivers (sea/fresh.mjs): the steps from the bank to the deep, and the light on them. A test holds them together. */
export const RIVERS = { temperate: hex('8f9a62 6f9a70 57957e 478c88 3b8089 337487 2c6881 275e78 a9cdb9'), cold: hex('8b9a94 6f8b8f 577b87 466c7d 395f73 305368 28485d 223e53 cfe2e6'), warm: hex('a9a56a 8aae80 63a68a 469a8e 36898a 2c7883 256879 205a6e d8f0cf'), swamp: hex('6d6a3c 5f6a40 4f6242 435843 3a4e42 33453e 2d3d39 283634 a3ab78') };
const CLIMATE = { fresh: 'temperate', cold: 'cold', hole: 'cold', thin: 'cold', bog: 'swamp', boghole: 'swamp', oasis: 'warm', lagoon: 'warm', clear: 'warm' }, made = new Map();
const bright = c => c[0] * 3 + c[1] * 6 + c[2];
/** dark to light: 0 below everything, 1..4 the river, 5..8 light and foam. A water without a river of its own, such as a hot spring, takes its own colours. */
export const rampOf = name => { let r = made.get(name); if (r) return r; const k = CLIMATE[name], c = k ? RIVERS[k] : null, W = c ? null : WATERS.kinds[name].c.slice(0, 5).sort((a, b) => bright(a) - bright(b)); const [deep, dark, body, mid, pale, glint] = c ? [c[7], c[6], c[4], c[3], c[2], c[8]] : [mix(W[0], [16, 24, 40], .35), W[0], W[1], W[2], W[3], mix(WATERS.kinds[name].c[5], [255, 255, 255], .4)], white = k === 'swamp' ? [214, 220, 176] : [246, 252, 246]; made.set(name, r = [mix(deep, [18, 30, 48], .38), deep, dark, body, mix(mid, body, .3), mix(mid, glint, .34), mix(mix(pale, mid, .5), glint, .72), mix(glint, white, .42), mix(glint, white, .82)]); return r; };
/** Smooth noise that closes after `ring` cells downwards. */
const flow = (x, y, ring, s) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, f = q => q * q * (3 - 2 * q), h = (a, b) => hash(a, mod(b, ring), s), a = h(i, j) + (h(i + 1, j) - h(i, j)) * f(u), b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * f(u); return a + (b - a) * f(v); };
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
/** One frame. put(x, y, colour, share) in map px of the screen; wet(x, y), brook(x, y): is there open water on that px of the lower, of the upper ground? long: how many px below the foot belong to this fall, before the next one begins. */
export function falling(put, p, frame, wet = () => true, brook = () => true, long = BELOW) {
  const { x0: a, x1: b, lip: y0, foot } = placeOf(p), x0 = a + 4, x1 = b - 4, y1 = foot + 9, w = x1 - x0, cx = (x0 + x1) / 2, seed = mod(p.x * 7 + p.y * 3, 97), C = rampOf(p.water ?? 'fresh'), t = frame / FRAMES, run = t * RING;
  const still = (x, y, s) => flow(x, y, 4096, seed + s), lipAt = x => { const u = (x - cx) / (w / 2); return y0 + Math.round(still(x / 11, 3, 8) * 5 - 1 - u * u * 3); };
  for (let x = a - 6; x < b + 6; x++) {
    const lip = lipAt(x), u = (x - cx) / (w / 2), end = y1 + Math.round(still(x / 6, 5, 10) * 5 - (u * u) * 4);
    // the river above: the nearer to the lip, the faster it runs, the longer its streaks and the darker it is
    for (let y = lip - ABOVE; y < lip; y++) { const d = lip - y, n = 1 - d / ABOVE, bank = Math.min(x - x0, x1 - x), open = brook(x, y);
      // Two pixels of river meet the bank rocks right above the lip. Keep dry land untouched.
      if (bank < -3) { if (bank >= -5 && d <= 9 && open) put(x, y, C[1], 1); continue; }
      if (!open && !(d < 36 && bank > 5)) continue;
      const Y = -(d + d * d * .021) - run, wide = x + (cx - x) * n * n * .07, q = flow(wide / 4.3, Y / 34, RING / 34, seed + 2) * .72 + flow(wide / 2.1, Y / 17, RING / 17, seed + 3) * .28, far = still(x / 9, 1, 9) * .22, k = clamp((n - far) / (1 - far)), deep = k * 1.16 - q;
      let c = open ? null : 3; if (deep > .08) c = deep > .7 ? 1 : deep > .42 ? 2 : 3; if (d < 5 && c !== null) c = Math.max(1, c - 1);
      const g = flow(wide / 1.7, Y / 34, RING / 34, seed + 4); if (g > .95 - k * .2 && d > 2) c = g > 1 - k * .2 ? 6 : 5; if (d < 3 && flow(x / 4, -run / 17, RING / 17, seed + 5) > .34) c = d < 2 ? 6 : 4; if (c !== null) put(x, y, C[c], 1); }
    // the fall: strands with dark between them, torn into foam on the way down; its sides are dark and run over the rock
    for (let y = lip; y < end; y++) { const v = clamp((y - y0) / (y1 - y0)), over = y - lip, l = x0 - 1 + still(y / 9, 1, 0) * 7 - 4 - v * 2, r = x1 + 1 - still(y / 9, 5, 0) * 7 + 4 + v * 2, e = Math.min(x - l, r - x); if (e < 0) { if (e > -3.4 && over > 3 && still(x / 2, y / 4, 13) > .3) put(x, y, [0, 0, 0], 100 / 255); continue; }
      const Y = y - run, bend = still(x / 6, 0, 1) * 3, strand = still(x / 6.5, y / 90, 14), col = flow(x / 2.9, Y / 34 + bend, RING / 34, seed + 2), beat = flow(x / 4.4, Y / 17 + bend, RING / 17, seed + 3), m = strand * .5 + col * .36 + beat * .14;
      let c = m > .75 - v * .07 ? 8 : m > .67 - v * .08 ? 7 : m > .59 - v * .05 ? 6 : m > .47 ? 5 : m > .37 ? 4 : m > .28 ? 3 : 2;
      if (over < 3) c = Math.max(c, over < 1 ? 6 : 7) - (beat < .3 ? 1 : 0); else if (over < 9 + beat * 7) c = Math.min(6, c + 1); if (e < 1.6) c = 0; else if (e < 3.4 + beat) c = Math.min(c, 2); else if (e < 6) c = Math.min(c, 4);
      if (y > end - 8 && flow(x / 4, (y - run) / 4.25, RING / 4.25, seed + 11) > .38 + (end - y) * .035) c = 8; put(x, y, C[c], 1); } }
  // below: foam that is born at the foot, runs away slower and slower and tears into threads, and the ripples in front of it
  const half = w / 2 + 34, high = clamp((y1 - y0) / 64, 1, 4) * 13 - 5, reach = Math.min(BELOW, long); for (let y = -7; y < reach; y++) for (let x = Math.floor(cx - half); x <= cx + half; x++) {
    const Yy = y1 + y, u = (x - cx) / (w / 2), top = y1 + Math.round(still(x / 6, 5, 10) * 5 - Math.min(1, u * u) * 4) - 3, down = Yy - top; if (down < 0) continue;
    // where the river is wider than the fall, the foam spreads and grows thin to the sides too
    const out = Math.max(0, Math.abs(x - cx) - w / 2 + 5 + (still(x / 8, Yy / 7, 21) - .5) * 16), d = down + out * out * .5 / (6 + down * .5); if (d >= reach) continue; if (!wet(x, Yy) && !(down < 32 && Math.abs(u) < .94)) continue;
    const f = d / reach, X = x + (still(Yy / 5, x / 40, 22) - .5) * 13, Y = down + down * down * .009 - run, n = flow((x - cx) / (6 + f * 3) + 40, Y / 11.333333333333334, 6, seed + 6) * .64 + flow(x / 3.4, Y / 6.8, 10, seed + 7) * .36, edge = still(x / 9, 2, 15) * .16, near = 1 - clamp((d + edge * 60) / 30), lace = Math.abs(flow(X / 9, Y / 17, RING / 17, seed + 12) - .5);
    let c = null; const churn = still(X / 6, Yy / 6, 16) * .75 + still(X / 2.5, Yy / 3, 20) * .25; if (d < high + churn * 13) c = 4; else if (churn < .98 - d / 52) c = 5;
    const foam = .97 - near * .62 - (1 - f) * .16; if (n > foam) c = n > foam + .1 ? 8 : 7; else if (n > foam - .07) c = 6; else if (d > 8 && lace < .05 * (1 - f * 1.5) && still(x / 7, Yy / 9, 17) > .3 + f * .55) c = d < 30 ? 7 : 6;
    // ripples: bows that run ahead in the middle
    if (d > 16) { const rho = d + u * u * 11 + still(x / 13, 4, 18) * 6, s = mod(rho - t * 20, 20), show = still(x / 15, Yy / 14, 19) > .34 + f * .42; if (show && c === null) { if (s < 1) c = d < 60 ? 6 : 5; else if (s < 2.4 && d < 84) c = 3; } }
    if (c !== null) put(x, Yy, C[c], 1); }
  // mist: a few drops that rise before the foot
  for (let i = 0; i < Math.round(w / 9); i++) { const h = hash(i, seed, 23), q = mod(t + hash(i, seed, 24), 1), x = Math.round(x0 + 3 + h * (w - 6) + (q - .5) * 5 * (h > .5 ? 1 : -1)), y = Math.round(y1 - 6 - q * (13 + hash(i, seed, 25) * 9)); if (q > .85) continue; put(x, y, C[8], 1); if (q < .5) put(x + 1, y, C[7], 1); }
}
/** Is this px of the painted ground open water: left clear for the water of the game, or one of the colours of that water? */
export const watery = (colour, name = 'fresh') => colour === null || WATERS.kinds[name].c.some(c => c[0] === colour[0] && c[1] === colour[1] && c[2] === colour[2]);
/** Stones at lip and pool, which stand still. s: style, or (x, y, 'block') -> style. */
export function fallStones(O, s, p, stand) { const { x0, x1, lip, foot } = placeOf(p), k = mod(p.x * 5 + p.y, 89) + 1, y1 = foot + 4; for (const [x, y, z, n, l] of [[x0 - 2, lip + 8, 24, 0, p.from], [x1 + 3, lip + 10, 22, 3, p.from], [x0 - 6, y1 + 8, 26, 5, p.to], [x1 + 6, y1 + 10, 30, 7, p.to]]) stand(l, y, () => bank(O, s, x, y, z, k + n)); }
