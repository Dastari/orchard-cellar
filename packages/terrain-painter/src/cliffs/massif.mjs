/**
 * Walls of three steps and more: one massive cliff. The rock itself is calmer and coarser there (tallRock), and big forms run over the whole height:
 * buttresses that stand out and widen downwards, recesses between them, deep clefts, overhangs with their shade, pillars that lean on the wall, places where rock broke off.
 * Every form follows from its place along the wall (FORM px on average) and from the level of the lip, so nothing repeats and every square of the map draws the same one. Only drawing: no ledge here can be stood on.
 */
import { hash, clamp, pnoise } from './core.mjs'; import { crag, layers, columns, cavern } from './facade.mjs'; import * as N from './lands.mjs'; import * as Q from './wild.mjs'; import * as R from './ramps.mjs';
/** From this many steps on a wall is a massif. */
export const TALL = 3, DEEP = 384;
const FORM = 74, deep = DEEP, thickThin = (big, thin, often = .56) => (k, R) => hash(k, 5, 77) < often ? R(...big) : R(...thin);
const ROCKS = {
  layers: () => layers([R.HONEY, R.TURF, R.UMBER], { seed: 14, deep, mix: [0, 0, 0, 2, 0, 0, 2], thick: thickThin([34, 66], [8, 14], .8), len: [110, 300], wave: 7, moss: .05, jut: .2, hollow: .2, start: 5 }),
  desert: () => layers([R.SANDSTONE, R.DUNES, R.TERRA, R.PALE], { seed: 19, deep, mix: [0, 0, 2, 0, 3, 0, 2], thick: thickThin([32, 68], [9, 16], .74), len: [140, 380], wave: 8, moss: 0, jut: .24, hollow: .24, start: 4 }),
  crag: () => crag([R.GREY, R.TURF], { seed: 3, deep, moss: .6, mossy: .2, wide: [70, 170], tall: [120, 250], small: .12, facet: .3 }),
  forest: () => crag([R.SLATE, R.MOSS], { seed: 8, deep, moss: 1, mossy: .4, wide: [66, 160], tall: [110, 240], small: .16, dull: .3, facet: .32 }),
  mountain: () => crag([R.GRANITE, R.HEATH], { seed: 21, deep, moss: .35, mossy: .08, wide: [84, 200], tall: [120, 260], small: .12, top: 8, gable: .36, lean: .1, dull: .3, facet: .28 }),
  sea: () => crag([R.CHALK, R.TURF], { seed: 33, deep, moss: .4, mossy: .1, wide: [80, 190], tall: [110, 230], small: .14, top: 6, gable: .22, dull: .25, facet: .3 }),
  basalt: () => columns([R.BASALT, R.ASHES, R.EMBER], { seed: 5, deep, glow: 2, wide: [14, 30], tall: [120, 300], plates: 8 }),
  cave: () => cavern([R.CAVE, R.CAVE, R.DAMP], { seed: 6, deep, damp: 2, wide: [80, 190] }),
  snow: () => N.snowRock({ deep, wide: [76, 180], tall: [100, 220], small: .16, facet: .3, mossy: .4 }),
  swamp: () => N.bogRock({ deep, wide: [64, 150] }), jungle: () => N.ribRock({ deep, wide: [34, 92], tall: [120, 260] }), mushroom: () => N.swollenRock({ deep, wide: [84, 190] }),
  hither: () => Q.moonRock({ deep, thick: thickThin([38, 74], [14, 22], .8), len: [120, 320], wave: 7, moss: .5, jut: .24, hollow: .16, cut: [[70, 22, 118, 88], [330, 120, 96, 74], [190, 250, 130, 84]] }),
  clamour: () => Q.glassRock({ deep, wide: [110, 240], tall: [140, 280], facet: .16, small: .08, seams: 4 }),
  yonder: () => Q.tarRock({ deep, thick: thickThin([34, 70], [12, 20], .72), len: [90, 260], wave: 9, moss: .1, jut: .28, hollow: .3 }),
};
const made = new Map();
/** The rock of a tall wall, painted when the first one is needed. */
export const tallRock = style => { let F = made.get(style.name); if (F === undefined) made.set(style.name, F = ROCKS[style.name]?.() ?? style.rock); return F; };
/** Beds of stone run on through every form; broken rock looks elsewhere in the picture for each. */
const BEDS = new Set(['layers', 'desert', 'hither', 'yonder']);
/** Broken line: straight pieces of `step` px between random heights -.5..-.5. */
export const jag = (v, step, a, s) => { const q = v / step, i = Math.floor(q), u = q - i, b = hash(a, i, s); return b + (hash(a, i + 1, s) - b) * u - .5; };
/** Not every place in the row of borders has one: so a form is 50 to 300 px wide. */
const real = (i, s) => (i & 3) === 0 || hash(i, s, 199) < .5, left = (i, s) => { while (!real(i, s)) i--; return i; }, right = (i, s) => { i++; while (!real(i, s)) i++; return i; };
/** How far a form stands out, 0..1: a slow swell along the wall, so that heads and bays come in groups, and a good part of chance. */
const outOf = (i, s) => clamp((pnoise(i / 5.5, s, 4096, 200) - .5) * .9 + (hash(i, s, 202) - .5) * .95 + .5);
const forms = new Map();
/** The form that begins at border i of a lip on level s. */
function formOf(i, s) { const k = i * 64 + s; let f = forms.get(k); if (f) return f; if (forms.size > 6000) forms.clear();
  const h = n => hash(i, s, 202 + n), out = outOf(i, s), was = outOf(left(i - 1, s), s), next = outOf(right(i, s), s), q = h(1), high = out > .5, step = out - was;
  const kind = high ? (q < .5 ? 'buttress' : q < .74 ? 'pillar' : 'overhang') : q < .5 ? 'recess' : q < .8 ? 'scar' : 'deep';
  forms.set(k, f = { i, out, was, next, kind, base: (i + .15 + .7 * h(3)) * FORM, lean: (step > 0 ? -1 : 1) * (.02 + .16 * Math.abs(step) * (.4 + h(4))), cleft: h(5) < .3 ? 7 + h(6) * 15 : 0, up: h(7) < .6, dx: Math.floor(h(8) * 512), dy: h(9), a: h(10), b: h(11), c: h(12) }); return f; }
const edge = (f, v) => f.base + f.lean * v + jag(v, 31, f.i, 221) * 16 + jag(v, 9, f.i, 222) * 3;
/**
 * What the big forms do to one px. X: map px along the wall, v: px under the lip, u: px above the foot, s: level of the lip, name: the rock.
 * -> into r: d steps lighter or darker, most: not lighter than this, dx, dy: where in the rock picture to look.
 */
export function form(r, X, v, u, s, name) {
  let i = left(Math.floor(X / FORM), s), f = formOf(i, s), x0 = edge(f, v); while (X < x0) { i = left(i - 1, s); f = formOf(i, s); x0 = edge(f, v); } let g = formOf(right(i, s), s), x1 = edge(g, v); while (X >= x1) { f = g; x0 = x1; i = f.i; g = formOf(right(i, s), s); x1 = edge(g, v); }
  const w = x1 - x0, a = X - x0, b = x1 - X, H = v + u, deepest = 104; let d = 0, most = 6, low = (1 - clamp((H - 88) / 22, 0, 1)) * 60, out = f.out, dx = f.dx, dy = BEDS.has(name) ? 0 : f.dy * deepest, back = false; if (BEDS.has(name)) dx = Math.floor(hash(f.i >> 2, s, 214) * 512);
  if (f.kind === 'pillar') { const mid = x0 + w * (.25 + .5 * f.a), t = v - (H * (.16 + .34 * f.b) + Math.abs(X - mid) * (.3 + .5 * f.c) + jag(X, 23, i, 223) * 14); if (t < 0) { back = true; if (t > -2) most = 1; else if (t > -14) d -= 1; } else if (t < 5) d += 2; else if (t < 7) d -= 1; }
  else if (f.kind === 'overhang') { const t = v - (26 + f.a * 20 + (H - 100) * .22 + (a - w / 2) * (f.b - .5) * .5 + jag(X, 33, i, 224) * 20 + jag(X, 9, i, 225) * 4) - low, z = 16 + H * .1 + jag(X, 37, i, 226) * 14; if (t > 0) { back = true; if (t < 3) most = 0; else if (t < z) { d -= 2; most = 2; } else if (t < z * 1.8) d -= 1; } else if (t > -6) d -= 1; else if (t < -10 && t > -24) d += 1; }
  else if (f.kind === 'scar') { const cx = x0 + w * .5, rx = w * (.36 + .1 * f.a), e = rx - Math.abs(X - cx + jag(v, 21, i, 228) * 18), t = v - (10 + f.b * 22 + jag(X, 19, i, 227) * 16 + Math.abs(X - cx) * .45) - low, z = 6 + H * .05; if (e > 0 && t > 0) { if (e < 2.5 && X < cx || t < 2.5) most = 0; else if (e < z && X < cx || t < z * 1.5) { d -= 1; most = 3; } else d += 1; if (e < 2 && X > cx) d += 1; } }
  if (back) { out = f.out - .5; if (!BEDS.has(name)) dx += 191; }
  const was = f.was - out, next = out - f.next;
  if (was < -.1) { const lit = clamp(w * .2, 7, 28) * clamp(-was * 2.4, .4, 1) + jag(v, 37, i, 229) * 12; if (a < 1.2) most = Math.min(most, 1); else if (a < lit) d += 1; }
  else if (was > .1) { const sh = was * 44 + v * .06 + jag(v, 27, i, 231) * 16; if (a < 1.5) most = 0; else if (was > .3 && a < sh * .5) { d -= 2; most = Math.min(most, 2); } else if (a < sh) d -= 1; }
  if (next > .1) { const dark = clamp(w * .32, 9, 46) * clamp(next * 2.2, .35, 1) + jag(v, 41, i, 230) * 18; if (b < dark) d -= 1; if (next > .3 && b < dark * .4) d -= 1; }
  if (f.kind === 'deep') { d -= 1; most = Math.min(most, 4); }
  // clefts: wedges that open to the lip or to the foot
  for (const [c, e] of [[f, a], [g, b + 2]]) if (c.cleft) { const z = c.cleft * (c.up ? 1 - v / H * 1.4 : v / H * 1.5 - .5); if (e < z) most = e < z * .55 ? 0 : 1; }
  // darker towards the foot, a little lighter under the lip
  if (u < 10 + H * .1 + (pnoise(X / 38, 3, 4096, 232) - .5) * 34) d -= 1; else if (v < 12 + pnoise(X / 41, 5, 4096, 233) * 18 && most > 3 && d <= 0) d += 1;
  r.d = d; r.most = most; r.dx = dx; r.dy = Math.floor(dy); return r;
}
/** The place where rock broke off over X, so that its rubble lies under it: middle and width; null where there is none. */
export function scarAt(X, v, s) { let i = left(Math.floor(X / FORM) + 1, s); while (X < edge(formOf(i, s), v)) i = left(i - 1, s); const f = formOf(i, s); if (f.kind !== 'scar') return null; const x0 = edge(f, v), x1 = edge(formOf(right(i, s), s), v); return { x: (x0 + x1) / 2, w: x1 - x0, i }; }
