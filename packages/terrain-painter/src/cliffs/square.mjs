/**
 * The one door for the game: the walls of one square of 16 x 16 tiles. Bytes in, bytes out: no canvas, no file, no clock, no chance. The same input gives the same bits everywhere (golden.mjs).
 *
 * wallSquare({ x0, y0, level, kind, stairs, ground, soil })
 *   x0, y0      top left tile of the square on the screen grid: a map tile (x, tileY) on level l is drawn in row tileY - l.
 *   level(x, y) height of a map tile, 0..15. kind(x, y) -> rock of a map tile, a name of STYLES.
 *   stairs      [{ level, x, y }]: upper contour, and the map tile at the foot of the wall (the game's lowerTileX, lowerTileY), one entry a tile. All stairs up to 12 tiles round the square.
 *   ground(X, Y) colour [r, g, b] of the painted ground at a map px (32 a tile), null for water. soil(x, y): name of the ground of a map tile, so that sand below a grass hill stays sand.
 * -> { width: 512, height, data (RGBA), cells: [{ x, y, layer, level, foot?, at }] }, cells in drawing order. No walls here: cells is empty.
 *   x, y  tile in the square (screen grid); at: place in the picture, 16 cells a row, 32 px each.
 *   foot  lies on the ground of level - 1, under everybody. Brings its own ground where the wall leaves a part of the tile open.
 *   cap   the raised ground at an edge, with rim and side rock. Whole: the game leaves out its own ground of map tile (x, y + level) there.
 *   face  the wall.   stair  steps, foot = px from the top of the square where the lowest step ends.   stand  stones and bushes on the edge, foot = where they stand.
 */
import { cliffs, STAIR } from './cliff.mjs'; import { dress, stick } from './dress.mjs'; import { STYLES } from './styles.mjs'; import { hewn } from './steps.mjs'; import { boulder } from './facade.mjs'; import { Sheet } from './sheet.mjs'; import { standing } from './pen.mjs';
/** Part of the key of a finished picture. Up by one with every change of a px. */
export const VERSION = 2;
const N = 16, SIDE = 7, made = new Map(), styleOf = k => { let s = made.get(k); if (!s) { if (!STYLES[k]) throw new Error('no rock ' + k); made.set(k, s = STYLES[k]()); } return s; };
/** FNV-1a in two lanes over a list of small whole numbers. */
export const fnv = u => { let a = 0x811c9dc5, b = 0x1000193; for (let i = 0; i < u.length; i++) { a = Math.imul(a ^ u[i], 0x01000193); b = Math.imul(b ^ (u[i] + i), 0x85ebca6b); } return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0'); };
const near = (x0, y0, x, y, l) => y - l < y0 + N + SIDE && y >= y0 - SIDE;
/**
 * Name of the finished picture: everything the painter reads for this square, and VERSION. Same name, same picture. null: no wall near, nothing to paint.
 * A tile on level l counts from screen row tileY - l down to tileY, so high ground counts from further south. With a painted ground, add the ground painter's own version.
 */
export function squareKey({ x0, y0, level, kind, stairs = [], soil = null }) {
  const L = [VERSION, x0, y0], text = s => { for (let i = 0; i < s.length; i++) L.push(s.charCodeAt(i)); L.push(0); }; let lo = 99, hi = -1;
  for (let y = y0 - SIDE; y < y0 + N + SIDE + 15; y++) for (let x = x0 - SIDE; x < x0 + N + SIDE; x++) { const l = level(x, y); if (!near(x0, y0, x, y, l)) { L.push(99); continue; } if (l < lo) lo = l; if (l > hi) hi = l; L.push(l); text(kind(x, y)); if (soil) text(String(soil(x, y))); }
  if (lo === hi) return null; for (const s of stairs) if (s.x >= x0 - 12 && s.x < x0 + N + 12 && s.y - s.level >= y0 - SIDE - 3 && s.y - s.level < y0 + N + SIDE) L.push(s.level, s.x, s.y); return fnv(L);
}
const highest = (level, x0, y0) => { let m = 0; for (let y = y0 - 23; y < y0 + N + 40; y++) for (let x = x0 - SIDE - 1; x <= x0 + N + SIDE; x++) { const l = level(x, y); if (l > m) m = l; } return m; };
export function wallSquare({ x0, y0, level, kind, stairs = [], ground = null, soil = null }) {
  const top = highest(level, x0, y0), up = 7 + top, down = 6 + top, w = N + SIDE * 2, h = N + up + down, X = x0 - SIDE, Y = y0 - up; if (!top) return { width: 512, height: 32, data: new Uint8ClampedArray(512 * 32 * 4), cells: [] };
  // inside, a tile on level l lies in picture row tileY - l + 1; screen row r is therefore picture row r + 1
  const PY = Y + 1, lv = (x, y) => level(x + X, y + PY), over = (x, y) => { for (let l = top; l > 0; l--) for (let d = 0; d < 2; d++) if (lv(x, y - d + l - 1) >= l) return y - d + l - 1; return y; };
  const styles = {}, land = { w, h, level: lv, kind: (x, y) => { const k = kind(x + X, over(x, y) + PY); styles[k] ??= styleOf(k); return k; } }; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) land.kind(x, y);
  const O = new Sheet(w * 32, h * 32, SIDE * 32, up * 32, N * 32), origin = [X * 32, PY * 32], res = O.res = cliffs(O, land, styles, { max: top, origin, only: O.part });
  // stairs in one row on one contour are one flight
  const runs = []; for (const s of [...stairs].sort((a, b) => a.level - b.level || a.y - b.y || a.x - b.x)) { const y = s.y - s.level, q = runs.at(-1); if (q && q.level === s.level && q.y === y && q.x + q.w === s.x) q.w++; else runs.push({ level: s.level, x: s.x, y, w: 1 }); }
  dress(O, res, land, styles, { origin, clear: (x, y) => runs.some(s => x > s.x * 32 - 26 && x < (s.x + s.w) * 32 + 26 && y > s.y * 32 - 20 && y < s.y * 32 + 110) });
  O.ox = origin[0]; O.oy = origin[1]; for (const s of runs) { if (s.x + s.w < X || s.x > X + w || s.y < Y - 3 || s.y > Y + h) continue; const k = styleOf(kind(s.x, s.y + s.level - 1)), foot = (s.y + 3) * 32; standing(O, STAIR, s.level, foot, () => flight(O, k, s.x, s.y, s.w, foot)); } O.ox = O.oy = 0;
  // the ground in open parts: of this tile if it lies on that level, else of the nearest tile that does
  const g = ground ?? ((x, y) => (styleOf(kind(x >> 5, y >> 5)).turf ?? styleOf('layers').turf).rgb[2]), px = (x, y, l) => { const tx = x >> 5, ty = y >> 5, my = ty + l - 1, mx = x + X * 32, m = y + (PY + l - 1) * 32; if (lv(tx, my) === l) return g(mx, m); let best = 1e9, a = 0, b = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (lv(tx + i, my + j) === l) { const u = (x & 31) - 16 - i * 32, v = (y & 31) - 16 - j * 32, d = u * u + v * v; if (d < best) { best = d; a = i; b = j; } } return !soil || soil(tx + X, my + PY) === soil(tx + a + X, my + b + PY) ? g(mx, m) : g(mx + a * 32, m + b * 32); };
  O.under(top, px); return O.pack();
}
/** Hewn stairs, w tiles wide, lip in picture row y, down to px foot; broken blocks on both sides. In map px. */
export const flight = (O, k, x, y, w, foot) => hewn(O, x * 32, (x + w) * 32, y * 32 + 8, foot, { stone: k.side, turf: k.grassy === false ? null : k.turf, seed: x + y, cheek: (cx, a, b, d) => { for (let q = a + 18, n = 1; q < b - 8; q += 27, n++) { const z = 18 + (n * 7 + x) % 9, B = boulder(k.loose ?? k.rock.ramps, z, Math.round(z * .9), n + x % 97 + (d > 0 ? 9 : 0), k.stones ?? {}); stick(O, B, cx - 8 - (z >> 1), q - B.foot); } } });
/** Puts a square together again on one flat picture (tests and review): 512 x 512, over what is already there. */
export function compose(sq, D = new Uint8ClampedArray(512 * 512 * 4), W = 512, dx = 0, dy = 0) { for (const c of sq.cells) for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) { const p = (((c.at >> 4) * 32 + j) * 512 + c.at % 16 * 32 + i) * 4, a = sq.data[p + 3] / 255, q = ((c.y * 32 + j + dy) * W + c.x * 32 + i + dx) * 4; if (!a) continue; for (let n = 0; n < 3; n++) D[q + n] = D[q + n] * (1 - a) + sq.data[p + n] * a; D[q + 3] = 255; } return D; }
