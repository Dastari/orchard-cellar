/** Ways up a wall. All keep today's footprint: from the lip to one tile past the foot of the wall. */
import { hash, clamp } from './core.mjs';
import { OAKWOOD, DARKWOOD } from './ramps.mjs';
import { pnoise } from './facade.mjs';
import { px } from './pen.mjs';
/** Steps hewn out of the rock: uneven treads between two cheeks of standing rock. */
export function hewn(O, x0, x1, y0, y1, { stone, turf, cheek, seed = 1, worn = .4 } = {}) {
  const S = stone.rgb, G = turf?.rgb, H = y1 - y0, rise = 9;
  for (let y = y0 + 6; y < y1 + 5; y++) for (let k = 1; k <= 7; k++) px(O, x1 + 3 + k, y + 2, [0, 0, 0], .34);
  for (let y = y0; y < y1; y++) for (let x = x0 - 6; x < x1 + 6; x++) {
    const v = y - y0, n = Math.floor(v / rise), f = v - n * rise, flare = v > H - 30 ? (v - H + 30) * .16 : 0, a = x0 - 1 - flare + pnoise(n * .9, 1, 999, seed) * 4 - 2, b = x1 + 1 + flare + pnoise(n * .9, 7, 999, seed) * 4 - 2; if (x < a || x > b) continue;
    const e = Math.min(x - a, b - x), ed = Math.round(pnoise(x / 9, n, 999, seed + 2) * 2), g = f - ed * .5; let t;
    const slab = 14 + hash(n, 3, seed) * 20, u = (x - a + hash(n, 4, seed) * 20) % slab; t = g < 1 ? 5 : g < 5 ? 4 : g < 6 ? 2 : 1; if (g >= 1 && g < 5 && hash(Math.floor((x - a + hash(n, 4, seed) * 20) / slab), n, seed + 5) > .66) t = hash(n, 9, seed) > .5 ? 5 : 3; if (g < 5 && u < .9) t = 2; if (e < 1) t = 0; else if (e < 3) t = Math.max(1, t - (x > (x0 + x1) / 2 ? 2 : 1));
    if (y > y1 - 2) t = 0; let c = S[clamp(t, 0, S.length - 1)]; if (G && g > 3 && g < 6 && pnoise(x / 6, n * 3.1, 999, seed + 9) > 1 - worn * .7) c = G[g < 4 ? 3 : 1]; px(O, x, y, c);
  }
  cheek?.(x0 - 6, y0, y1, -1); cheek?.(x1 + 6, y0, y1, 1);
}
/** Wooden stairs: two beams, planks, a rail post at each end. */
export function wooden(O, x0, x1, y0, y1, { seed = 1, wood = OAKWOOD, dark = DARKWOOD, rail = true } = {}) {
  const W = wood.rgb, D = dark.rgb, rise = 8, last = W.length - 1; for (let y = y0 + 8; y < y1 + 4; y++) for (let k = 1; k <= 7; k++) px(O, x1 + 1 + k, y + 2, [0, 0, 0], .34);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = y - y0, n = Math.floor(v / rise), f = v % rise, e = Math.min(x - x0, x1 - 1 - x), s = hash(n, 2, seed) > .8 ? -1 : 0; let c; if (e < 5) c = D[e < 1 || e === 4 ? 0 : x < x0 + 5 ? 4 : 3]; else c = f === 0 ? W[last] : f < 5 ? W[clamp(3 + s + (hash((x + n * 37) >> 4, n, seed) > .7 ? 1 : 0) - (hash((x + n * 13) >> 3, f, seed) > .86 ? 1 : 0), 0, last)] : D[f === 5 ? 1 : 0]; if ((x - x0 - 8 | 0) === 0 && f === 2 || (x1 - x - 9 | 0) === 0 && f === 2) c = D[0]; if (y > y1 - 2) c = D[0]; px(O, x, y, c); }
  if (rail) for (const x of [x0 + 1, x1 - 2]) { for (const [ya, yb] of [[y0 + 2, 26], [y1 - 4, 24]]) for (let j = 0; j < yb; j++) for (let i = -3; i <= 3; i++) px(O, x + i, ya - j, D[Math.abs(i) === 3 || j === yb - 1 || j === 0 ? 0 : j > yb - 4 ? 5 : i < 0 ? 4 : i < 2 ? 3 : 2]); const n = y1 - y0 - 6; for (let j = 0; j <= n; j++) { const yy = y0 - 18 + j * (n + 0) / n; for (let i = -2; i <= 2; i++) px(O, x + i, Math.round(yy), D[Math.abs(i) === 2 ? 0 : i < 0 ? 4 : 2]); } }
}
