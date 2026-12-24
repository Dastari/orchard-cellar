/**
 * Stairs that people build into a cliff: beams and planks, or cut stone; from the south, the east or the west. px = 32 a tile, one step of height = 32 px.
 * Only drawing. Where they lie in the picture of a square, and which rock covers them, is said in ../built.ts. Exact arithmetic only, as in ../cliffs/core.mjs.
 */
import { hash, clamp } from '../cliffs/core.mjs';
import { OAKWOOD, DARKWOOD, CHALK } from '../cliffs/ramps.mjs';
import { px } from '../cliffs/pen.mjs';
import { wooden } from '../cliffs/steps.mjs';
const W = OAKWOOD.rgb, D = DARKWOOD.rgb, S = CHALK.rgb, SHADE = .34, STEPS = 6;
const shade = (O, x, y) => px(O, x, y, [0, 0, 0], SHADE);
/** px a stair from the side takes over `n` steps of height: it begins one tile before the edge and goes 20 px into the last tile. */
export const runOf = n => n * 32 + 20;
/** px over the low ground, i px from the low end. */
const heightAt = (i, n) => clamp(i / runOf(n), 0, 1) * n * 32;

/** A square pillar of cut stone with a cap, foot at (x, y). */
const column = (O, x, y, h, w = 9) => {
  const left = x - (w >> 1);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const cap = j > h - 6, edge = i === 0 || i === w - 1;
    px(O, left + i, y - j, S[j === 0 || edge ? 0 : cap ? (j > h - 3 ? 6 : i > w - 4 ? 3 : 5) : j % 9 === 8 ? 1 : i < 3 ? 5 : i > w - 4 ? 2 : 4]);
  }
  for (const i of [-1, w]) for (let j = h - 5; j < h - 1; j++) px(O, left + i, y - j, S[0]);
  for (let i = 0; i < w; i++) px(O, left + i, y - h, S[0]);
};
/** Cut stone from the south: straight blocks of one height between two low walls with pillars. */
function stoneSouth(O, x0, x1, y0, y1) {
  const rise = 10, side = 9;
  for (let y = y0 + 8; y < y1 + 4; y++) for (let k = 1; k <= 7; k++) shade(O, x1 + k, y + 2);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const v = y - y0, n = Math.floor(v / rise), f = v % rise, e = Math.min(x - x0, x1 - 1 - x);
    if (e < side) {
      const from = x > (x0 + x1) / 2 ? side - 1 - e : e;
      px(O, x, y, S[e === 0 || e === side - 1 || y > y1 - 2 ? 0 : v % 12 === 11 ? 1 : from < 3 ? 5 : from > 6 ? 3 : 4]); continue;
    }
    const along = x - x0 - side + (n % 2 ? 11 : 0), seam = along % 22 === 21, worn = hash(Math.floor(along / 22), n, 4);
    const tone = f === 0 ? 6 : f < 5 ? (seam ? 3 : worn > .7 ? 4 : 5) : f === 5 ? 3 : f < 9 ? (seam ? 1 : 2) : 0;
    px(O, x, y, S[y > y1 - 2 ? 0 : e < side + 2 ? Math.max(0, tone - 2) : tone]);
  }
  for (const x of [x0 + 4, x1 - 5]) { column(O, x, y0 + 8, 20); column(O, x, y1, 20); }
}
/** From the south. x0, x1: its sides; lip: lower end of the high ground on the screen; foot: lower end of the tile before the lowest wall. */
export function fromSouth(O, kind, x0, x1, lip, foot) {
  if (kind === 'wood') wooden(O, x0 + 1, x1 - 1, lip - 9, foot - 4, { seed: 2 + (x0 >> 5) % 7 });
  else stoneSouth(O, x0, x1, lip - 10, foot - 4);
}
/** From the side. low: px of the outer end; dir 1 climbs to the right; back, front: its two sides on the low ground, on the screen; n steps of height. */
export function fromSide(O, kind, low, dir, back, front, n) {
  const run = runOf(n), climb = n * 32, count = STEPS * n, wood = kind === 'wood', X = i => (dir > 0 ? low + i : low - 1 - i);
  const start = s => Math.ceil(s * run / count);
  // The shadow lies on the low ground, on the side away from the light.
  for (let i = 0; i < 32; i++) for (let k = 0; k < 2 + heightAt(i, n) * .3; k++) shade(O, X(i) + 3, front + k);
  if (dir < 0) for (let y = back + 2; y < front + 2; y++) for (let k = 1; k < 4; k++) shade(O, low + k - 1, y);
  for (let i = 0; i < run; i++) {
    const x = X(i), s = Math.min(count - 1, Math.floor(i * count / run)), h = Math.round((s + 1) * climb / count), f = i - start(s), left = start(s + 1) - start(s) - 1 - f;
    for (let y = back - h; y < front - h; y++) {
      const v = y - back + h, d = front - h - 1 - y; let c;
      if (wood) {
        const grain = hash(s, v >> 2, 6);
        c = f === 0 ? W[5] : left === 0 ? D[0] : left === 1 ? W[1] : W[clamp(3 + (hash(s, 2, 6) > .55 ? 1 : 0) - (f === 4 && grain > .4 ? 1 : 0) - (grain > .92 ? 1 : 0), 0, 5)];
        if ((v === 5 || d === 5) && f === 3) c = D[0];
      } else {
        const block = Math.floor((v + s * 13) / 26), seam = (v + s * 13) % 26 === 25;
        c = f === 0 ? S[6] : left === 0 ? S[0] : left < 3 ? S[2] : seam ? S[3] : S[hash(block, s, 8) > .7 ? 4 : 5];
      }
      px(O, x, y, v === 0 ? (wood ? D[0] : S[0]) : c);
    }
    // What one sees from the south: a wedge, a step high at the foot and highest where it goes into the rock.
    for (let y = front - h; y < front; y++) {
      const j = y - (front - h), up = front - 1 - y; let c;
      if (wood) c = j === 0 ? D[5] : j < 5 ? D[j < 3 ? 3 : 2] : j === 5 || up === 0 ? D[0] : i % 14 < 3 ? D[i % 14 === 1 ? 2 : 1] : D[0];
      else { const row = Math.floor(up / 7), at = i + row * 6; c = up === 0 ? S[0] : j === 0 ? S[4] : up % 7 === 6 || at % 13 === 12 ? S[1] : S[hash(Math.floor(at / 13), row, 9) > .6 ? 2 : 3]; }
      px(O, x, y, i === 0 ? (wood ? D[0] : S[0]) : c);
    }
  }
  for (const z of [back + 3, front - 1]) (wood ? rail : parapet)(O, X, z, run, climb, n, z === front - 1);
}
function rail(O, X, z, run, climb) {
  const a = 4, b = run - 5, ya = z - 22, yb = z - climb - 17;
  const post = (i, base, h) => { for (let j = 0; j <= h; j++) for (let k = -3; k <= 3; k++) px(O, X(i) + k, base - j, D[Math.abs(k) === 3 || j === h || j === 0 ? 0 : j > h - 4 ? 5 : k < 0 ? 4 : k < 2 ? 3 : 2]); };
  post(a, z - 2, 21); post(b, z - climb, 19);
  for (let i = a; i <= b; i++) { const y = Math.round(ya + (yb - ya) * (i - a) / (b - a)); for (let j = -2; j <= 2; j++) px(O, X(i), y + j, D[Math.abs(j) === 2 ? 0 : j < 0 ? 5 : j ? 2 : 3]); }
}
/** A low wall that climbs with the steps, and a pillar at its foot. */
function parapet(O, X, z, run, _climb, n, front) {
  for (let i = 8; i < run; i++) {
    const y0 = Math.round(z - heightAt(i, n) - 3), end = i > run - 3;
    for (let j = 0; j < 12; j++) px(O, X(i), y0 - j, S[end || j === 11 || (j === 0 && !front) ? 0 : j > 7 ? (i % 15 === 14 ? 4 : 6) : i % 15 === 14 ? 1 : j < 2 ? 2 : 3]);
  }
  const h = 22;
  for (let j = 0; j < h; j++) for (let k = -5; k <= 5; k++) {
    const cap = j > h - 6, edge = Math.abs(k) === 5;
    px(O, X(5) + k, z - j, S[j === 0 || edge || j === h - 1 ? 0 : cap ? (j > h - 4 ? 6 : 4) : j === h - 6 ? 1 : k < -1 ? 5 : k > 2 ? 2 : 4]);
  }
}
