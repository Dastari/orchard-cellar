/**
 * The one door for the game: the walls of one square of 16 x 16 tiles. Bytes in, bytes out: no canvas, no file, no clock, no chance. The same input gives the same bits everywhere (golden.mjs).
 *
 * wallSquare({ x0, y0, level, kind, stairs, ground, soil, falls, pieces })
 *   x0, y0      top left tile of the square on the screen grid: a map tile (x, tileY) on level l is drawn in row tileY - l.
 *   level(x, y) height of a map tile, -15..15. kind(x, y) -> rock of a map tile: a name of STYLES, or where lands meet the shares of several, [{ land, share, rock }], adding up to 1 (mix.mjs). land: name in the table of lands, by which the ground decides too; rock: its rock, may be left out where both have one name.
 *   stairs      [{ level, x, y }]: upper contour, and the map tile at the foot of the wall (the game's lowerTileX, lowerTileY), one entry a tile. All stairs up to 12 tiles round the square.
 *   ground(X, Y) colour [r, g, b] of the painted ground at a map px (32 a tile), null for water. soil(x, y): name of the ground of a map tile, so that sand below a grass hill stays sand.
 *   falls       water that falls over the wall and moves (falling.mjs): [{ x, y, w, from, to, water }], w tiles from x on, y the last map row on top. They are drawn here, over the edge too, with stones at both ends. All up to 12 tiles round the square.
 *   pieces      ramps, falls and cave mouths in the wall (openings.mjs). The wall keeps its stones away from them and opens or closes the ground there; they are drawn by meetpieces.mjs. All up to 12 tiles round the square.
 * -> { width: 512, height, data (RGBA), cells: [{ x, y, layer, level, foot?, at }] }, cells in drawing order. No walls here: cells is empty.
 *   x, y  tile in the square (screen grid); at: place in the picture, 16 cells a row, 32 px each.
 *   foot  lies on the ground of level - 1, under everybody. Brings its own ground where the wall leaves a part of the tile open.
 *   cap   the raised ground at an edge, with rim and side rock. Whole: the game leaves out its own ground of map tile (x, y + level) there. An empty one: the tile lies behind higher ground, and what shows there is the ground below.
 * -> solid: [{ x, y (map tiles), rows: ['....', '.##.', '.##.', '####'] }]: where one can stand at the edges, see feet() below.
 *   face  the wall.   fall  moving water before it: frames pictures side by side from `at` on.   stair  steps, foot = px from the top of the square where the lowest step ends.   stand  stones and bushes on the edge, foot = where they stand.
 */
import { cliffs, STAIR, STAND } from './cliff.mjs'; import { dress, stick } from './dress.mjs'; import { STYLES } from './styles.mjs'; import { hewn } from './steps.mjs'; import { boulder } from './facade.mjs'; import { Sheet } from './sheet.mjs'; import { standing } from './pen.mjs'; import { mainOf, sharesOf, textOf } from './mix.mjs'; import { clamp } from './core.mjs'; import { inPiece, closedAt } from './openings.mjs'; import { falling, fallStones, watery, FRAMES } from './falling.mjs';
/** Part of the key of a finished picture. Up by one with every change of a px. */
export const VERSION = 3;
const N = 16, SIDE = 7, made = new Map(), styleOf = k => { let s = made.get(k); if (!s) { if (!STYLES[k]) throw new Error('no rock ' + k); made.set(k, s = STYLES[k]()); } return s; };
/** FNV-1a in two lanes over a list of small whole numbers. */
export const fnv = u => { let a = 0x811c9dc5, b = 0x1000193; for (let i = 0; i < u.length; i++) { a = Math.imul(a ^ u[i], 0x01000193); b = Math.imul(b ^ (u[i] + i), 0x85ebca6b); } return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0'); };
const near = (x0, y0, x, y, l) => y - l < y0 + N + SIDE && y >= y0 - SIDE;
/**
 * Name of the finished picture: everything the painter reads for this square, and VERSION. Same name, same picture. null: no wall near, nothing to paint.
 * A tile on level l counts from screen row tileY - l down to tileY, so high ground counts from further south. With a painted ground, add the ground painter's own version.
 */
export const squareKey = V => keyOf(raised(V));
/** Hollows: the painter counts from 0 up, so near a level below 0 the whole map is lifted, and nothing is drawn any other way for it. lift: by how much. A tile and what it shows stay in the same row of the screen. */
const raised = V => { let lo = 0; for (let y = V.y0 - SIDE - 16; y < V.y0 + N + SIDE + 16; y++) for (let x = V.x0 - SIDE - 1; x <= V.x0 + N + SIDE; x++) lo = Math.min(lo, V.level(x, y)); if (!lo) return V; const s = 1 - lo;
  return { ...V, lift: s, level: (x, y) => V.level(x, y - s) + s, kind: (x, y) => V.kind(x, y - s), stairs: (V.stairs ?? []).map(q => ({ ...q, level: q.level + s, y: q.y + s })), pieces: (V.pieces ?? []).map(q => ({ ...q, y: q.y + s, from: q.from + s, to: q.to + s })), falls: (V.falls ?? []).map(q => ({ ...q, y: q.y + s, from: q.from + s, to: q.to + s })), ground: V.ground && ((X, Y) => V.ground(X, Y - s * 32)), soil: V.soil && ((x, y) => V.soil(x, y - s)) }; };
function keyOf({ x0, y0, level, kind, stairs = [], soil = null, pieces = [], falls = [], lift = 0 }) {
  const L = [VERSION, x0, y0], text = s => { for (let i = 0; i < s.length; i++) L.push(s.charCodeAt(i)); L.push(0); }; let lo = 99, hi = -1;
  for (let y = y0 - SIDE; y < y0 + N + SIDE + 15; y++) for (let x = x0 - SIDE; x < x0 + N + SIDE; x++) { const l = level(x, y); if (!near(x0, y0, x, y, l)) { L.push(99); continue; } if (l < lo) lo = l; if (l > hi) hi = l; L.push(l); text(textOf(kind(x, y))); if (soil) text(String(soil(x, y))); }
  if (lo === hi) return null; if (lift) L.push(-lift); for (const s of stairs) if (s.x >= x0 - 12 && s.x < x0 + N + 12 && s.y - s.level >= y0 - SIDE - 3 && s.y - s.level < y0 + N + SIDE) L.push(s.level, s.x, s.y); for (const p of pieces) if (p.x + p.w >= x0 - 12 && p.x < x0 + N + 12 && p.y + 1 - p.to >= y0 - SIDE - 3 && p.y - p.from < y0 + N + SIDE) { text(p.kind); L.push(p.x, p.y, p.w, p.from, p.to); } for (const p of falls) if (reaches(p, x0, y0)) { text('falls ' + (p.water ?? 'fresh')); L.push(p.x, p.y, p.w, p.from, p.to); } return fnv(L);
}
const highest = (level, x0, y0) => { let m = 0; for (let y = y0 - 23; y < y0 + N + 40; y++) for (let x = x0 - SIDE - 1; x <= x0 + N + SIDE; x++) { const l = level(x, y); if (l > m) m = l; } return m; };
const reaches = (p, x0, y0) => p.x + p.w >= x0 - 12 && p.x < x0 + N + 12 && p.y + 1 - p.to >= y0 - SIDE - 3 && p.y - p.from < y0 + N + SIDE;
export function wallSquare(V) { const U = raised(V), s = U.lift ?? 0, R = walls(U); if (s) { for (const c of R.cells) c.level -= s; for (const c of R.solid) c.y -= s; } return R; }
function walls({ x0, y0, level, kind, stairs = [], ground = null, soil = null, pieces: given = [], falls = [], lift = 0 }) {
  const pieces = [...given, ...falls.map(p => ({ ...p, kind: 'fall' }))], top = highest(level, x0, y0), up = 7 + top, down = 6 + top, w = N + SIDE * 2, h = N + up + down, X = x0 - SIDE, Y = y0 - up; if (!top) return { width: 512, height: 32, data: new Uint8ClampedArray(512 * 32 * 4), cells: [], solid: [] };
  // inside, a tile on level l lies in picture row tileY - l + 1; screen row r is therefore picture row r + 1
  const PY = Y + 1, lv = (x, y) => level(x + X, y + PY), seen = (x, y) => { for (let l = top; l > 0; l--) for (let d = 0; d < 2; d++) if (lv(x, y - d + l - 1) >= l) return [y - d + l - 1, l]; return [y - 1, 0]; }, over = (x, y) => seen(x, y)[0];
  const styles = {}, land = { w, h, level: lv, kind: (x, y) => { const k = kind(x + X, over(x, y) + PY); for (const e of sharesOf(k)) styles[e.land] ??= styleOf(e.land); return k; }, rise: (x, y) => over(x, y) - y, high: (x, y) => seen(x, y)[1], map: kind, up: lift }; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) land.kind(x, y);
  const O = new Sheet(w * 32, h * 32, SIDE * 32, up * 32, N * 32), origin = [X * 32, PY * 32], res = O.res = cliffs(O, land, styles, { max: top, origin, only: O.part, lift });
  // stairs in one row on one contour are one flight
  const runs = []; for (const s of [...stairs].sort((a, b) => a.level - b.level || a.y - b.y || a.x - b.x)) { const y = s.y - s.level, q = runs.at(-1); if (q && q.level === s.level && q.y === y && q.x + q.w === s.x) q.w++; else runs.push({ level: s.level, x: s.x, y, w: 1 }); }
  dress(O, res, land, styles, { origin, clear: (x, y) => runs.some(s => x > s.x * 32 - 26 && x < (s.x + s.w) * 32 + 26 && y > s.y * 32 - 20 && y < s.y * 32 + 110) || pieces.some(p => inPiece(p, x, y)) });
  O.ox = origin[0]; O.oy = origin[1]; for (const s of runs) { if (s.x + s.w < X || s.x > X + w || s.y < Y - 3 || s.y > Y + h) continue; const k = styleOf(mainOf(kind(s.x, s.y + s.level - 1))), foot = (s.y + 3) * 32; standing(O, STAIR, s.level, foot, () => flight(O, k, s.x, s.y, s.w, foot)); }
  // px of the screen from here on; the wall counts one row further down
  O.oy -= 32; for (const p of falls) { if (!reaches(p, x0, y0)) continue; const s = (x, y, g) => res.styleAt(clamp(x, X * 32, (X + w) * 32 - 1), clamp(y + 32, PY * 32, (PY + h) * 32 - 1), g), open = l => (x, y) => !ground || watery(ground(x, y + l * 32), p.water); fallStones(O, s, p, (l, y, f) => standing(O, STAND, l, y, f)); for (let f = 0; f < FRAMES; f++) falling((x, y, c, k) => O.move(f, FRAMES, p.from, x - O.ox, y - O.oy, c, k), p, f, open(p.to), open(p.from)); } O.ox = O.oy = 0;
  // the ground in open parts: of this tile if it lies on that level, else of the nearest tile that does
  const g = ground ?? ((x, y) => (styleOf(mainOf(kind(x >> 5, y >> 5))).turf ?? styleOf('layers').turf).rgb[2]), px = (x, y, l) => { const tx = x >> 5, ty = y >> 5, my = ty + l - 1, mx = x + X * 32, m = y + (PY + l - 1) * 32; if (lv(tx, my) === l) return g(mx, m); let best = 1e9, a = 0, b = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (lv(tx + i, my + j) === l) { const u = (x & 31) - 16 - i * 32, v = (y & 31) - 16 - j * 32, d = u * u + v * v; if (d < best) { best = d; a = i; b = j; } } return !soil || soil(tx + X, my + PY) === soil(tx + a + X, my + b + PY) ? g(mx, m) : g(mx + a * 32, m + b * 32); };
  const solid = feet(O, res, { x0, y0, X, Y, w, level, top, runs, pieces }); O.under(top, px, (x, y, l) => lv(x, y + l - 1) === l); return { ...O.pack(), solid };
}
/**
 * Where one can stand on raised ground: quarter tiles of 4 x 4 px of the game, # = closed. FOOTPRINT AND HEIGHT: closed are only the stones of the rim, boulders and corners that are cut off; the turf up to them is open, so one walks to the real edge.
 * Listed is every tile on top that touches lower ground, but not the tiles of stairs; there this takes the place of `the whole tile at an edge is closed`. Ground hidden behind a hill is open up to the back foot of the hill: the game does that already, and such tiles are never closed here.
 */
function feet(O, { own, lvl, W }, { x0, y0, X, Y, level, top, runs, pieces }) {
  const stones = [...O.cells.values()].filter(c => c.layer === STAND && c.foot !== undefined), out = [], at = new Map(); for (const c of stones) { const k = c.y * N + c.x; if (!at.has(k)) at.set(k, []); at.get(k).push(c); }
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (let l = top; l >= 0; l--) { const x = x0 + c, y = y0 + r + l; if (level(x, y) !== l) continue; let rim = false, wall = false, behind = false; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const n = level(x + a, y + b); if (n < l) rim = true; if (n > l) wall = true; } for (let b = 1; b <= top; b++) if (level(x, y + b) - l >= b) behind = true;
    if (!rim && (!wall || behind) || runs.some(s => x >= s.x && x < s.x + s.w && y >= s.y + s.level - 1 && y <= s.y + s.level + 1)) continue;
    const rows = []; for (let j = 0; j < 4; j++) { let t = ''; for (let i = 0; i < 4; i++) { let said = null; for (const p of pieces) said ??= closedAt(p, x * 32 + i * 8 + 4, (y - l) * 32 + j * 8 + 4, l); if (said !== null) { t += said ? '#' : '.'; continue; } let n = 0; for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { const o = ((y0 + r - Y) * 32 + j * 8 + v) * W + (x - X) * 32 + i * 8 + u, h = own[o] ? lvl[o] : 0; if (h > l ? !behind : h < l || own[o] > 1) n++; else for (const s of behind ? [] : at.get(r * N + c) ?? []) { const q = r * 32 + j * 8 + v; if (q < s.foot && q >= s.foot - 20 && s.data[((j * 8 + v) * 32 + i * 8 + u) * 4 + 3] > 200) { n++; break; } } } t += n > 31 ? '#' : '.'; } rows.push(t); } if (rim || rows.join('').includes('#')) out.push({ x, y, rows }); }
  return out;
}
/** Hewn stairs, w tiles wide, lip in picture row y, down to px foot; broken blocks on both sides. In map px. */
export const flight = (O, k, x, y, w, foot) => hewn(O, x * 32, (x + w) * 32, y * 32 + 8, foot, { stone: k.side, turf: k.grassy === false ? null : k.turf, seed: x + y, cheek: (cx, a, b, d) => { for (let q = a + 18, n = 1; q < b - 8; q += 27, n++) { const z = 18 + (n * 7 + x) % 9, B = boulder(k.loose ?? k.rock.ramps, z, Math.round(z * .9), n + x % 97 + (d > 0 ? 9 : 0), k.stones ?? {}); stick(O, B, cx - 8 - (z >> 1), q - B.foot); } } });
/** Puts a square together again on one flat picture (tests and review): 512 x 512, over what is already there. */
export function compose(sq, D = new Uint8ClampedArray(512 * 512 * 4), W = 512, dx = 0, dy = 0) { for (const c of sq.cells) for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) { const p = (((c.at >> 4) * 32 + j) * 512 + c.at % 16 * 32 + i) * 4, a = sq.data[p + 3] / 255, q = ((c.y * 32 + j + dy) * W + c.x * 32 + i + dx) * 4; if (!a) continue; for (let n = 0; n < 3; n++) D[q + n] = D[q + n] * (1 - a) + sq.data[p + n] * a; D[q + 3] = 255; } return D; }
