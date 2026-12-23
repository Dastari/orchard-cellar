/**
 * The floor of a hollow, for the game: ground below level 0 lies in shade. A little everywhere, more with every step down, and strongest under the near rim and beside the left wall; the far wall stands in the light.
 * It goes over a finished square of ground (map tiles, not lifted). The walls come from the cliff painter. Below 0 is what makes a hollow: a dell between hills on level 0 is not darker than the meadow.
 */
import { T, wob, clamp } from './fields.mjs';
/** [colour, everywhere, at the rim]: deep shade in every land, never black. */
export const DARK = { green: [[14, 18, 44], .2, .46], snow: [[24, 34, 84], .24, .46], swamp: [[10, 16, 30], .22, .48], jungle: [[10, 20, 36], .22, .48], mushroom: [[18, 10, 44], .22, .48], desert: [[70, 26, 50], .24, .46], volcanic: [[16, 8, 24], .24, .5], ethereal: [[16, 22, 56], .22, .48], desolate: [[8, 10, 18], .24, .5] };
/** Tiles read: levels to both sides and above, levels below (a rim that many steps higher still covers the floor), and lands round the square. */
export const SUNK = { side: 1, down: 14 };
const N = 16, darkOf = k => DARK[k] ?? DARK.green;
/**
 * A: RGBA of one square, 512 x 512. level(x, y), land(x, y): of a map tile, land = a name of DARK. x0, y0: its first tile. Changes A and says whether it did.
 * Where a px is see-through (open water) the shade is laid on by itself, so the game's moving water darkens too.
 */
export function shade(A, { level, land }, x0, y0) {
  let any = false; const half = T / 2;
  for (let ty = y0; ty < y0 + N; ty++) for (let tx = x0; tx < x0 + N; tx++) { const l = level(tx, ty); if (l >= 0) continue; any = true;
    // is the place in column a, row r (on the floor's own level) behind or under higher ground?
    const high = (a, r) => { for (let d = 0; d <= SUNK.down - 2; d++) if (level(a, r + d) - l >= Math.max(1, d)) return true; return false; }, own = high(tx, ty), near = high(tx, ty + 1), left = high(tx - 1, ty), /* a real corner of the rim only: along a straight wall it would leave a scallop on every tile */ sw = !near && !left && high(tx - 1, ty + 1), se = !near && !high(tx + 1, ty) && high(tx + 1, ty + 1), nw = !left && !high(tx, ty - 1) && high(tx - 1, ty - 1);
    const C = [-1, 0, 1].map(b => [-1, 0, 1].map(a => darkOf(land(tx + a, ty + b)))), flat = C.every(r => r.every(c => c === C[1][1]));
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const x = tx * T + i, y = ty * T + j, p = 17 + wob(x, 3, 19, 331) * 4, q = 13 + wob(3, y, 19, 332) * 4, d = T - j, l2 = i + 1, r2 = T - i, rim = own || near && d < p || left && l2 < q || sw && d * d + l2 * l2 < p * q || se && d * d + r2 * r2 < p * p || nw && (j + 1) * (j + 1) + l2 * l2 < q * q; let [c, all, edge] = C[1][1];
      if (!flat) { const u = i + .5 - half, v = j + .5 - half, a = u < 0 ? 0 : 2, b = v < 0 ? 0 : 2, fx = Math.abs(u) / T, fy = Math.abs(v) / T, D = [C[1][1], C[1][a], C[b][1], C[b][a]], K = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], sum = f => K.reduce((s, k, n) => s + k * f(D[n]), 0); c = [0, 1, 2].map(z => sum(d => d[0][z])); all = sum(d => d[1]); edge = sum(d => d[2]); }
      const s = clamp((rim ? edge : all) + (-1 - l) * .1, 0, .7), o = ((y - y0 * T) * N * T + x - x0 * T) * 4, b = A[o + 3] / 255, n = s + b * (1 - s); for (let z = 0; z < 3; z++) A[o + z] = (c[z] * s + A[o + z] * b * (1 - s)) / n; A[o + 3] = n * 255; } }
  return any;
}
