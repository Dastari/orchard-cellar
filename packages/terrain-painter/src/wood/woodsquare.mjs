/**
 * Dense forest for the game: one square of 16 x 16 tiles, in the same pieces as the walls (square.mjs). Bytes in, bytes out.
 * woodSquare({ x0, y0, level, tree, walk, set, roof }): tree(x, y) = this map tile is dense forest (0 or 1), walk(x, y) = people can walk on this map tile (false for water), set = pictures of one kind of tree (woodsets.mjs), roof = roofOf(set).
 * -> like wallSquare. Layers: `foot` = shade on the ground, `stand` = trees. Two more marks in the list:
 *   whole: the piece hides everything below it, the game can leave out the ground of that tile.   roof: the piece is not in this picture, `at` counts in the one picture of the roof (32 pieces a row), which all forests of one kind share.
 * Several kinds: set = { sets: { oak: set, pine: set } }, kind(x, y) = kind of a map tile or shares of several (mix.mjs), roof = { oak: roof, pine: roof }; a piece of a roof then carries the name of its kind in `roof`.
 * under(x, y) = path below the crowns: walkable, tree() is 0 there.
 * FOOTPRINT AND HEIGHT: tree() marks the ground the trunks stand on. The crowns reach over the free ground north of it, so a square has pieces when marked tiles lie up to DOWN tiles south of it. Whoever stands behind is covered; the game shows the player by its stippled reveal.
 * solid: [{ x, y (map tiles), rows: ['....', '.##.', '.##.', '####'] }]: where a tile of forest is not closed whole, or an open tile is not open whole; quarter tiles from north to south (woodwalk.mjs).
 */
import { groundSquare } from '../ground/square.mjs';
import { wood } from './wood.mjs'; import { solidOf } from './woodwalk.mjs'; import { Sheet } from '../cliffs/sheet.mjs'; import { STAND, FOOTING } from '../cliffs/cliff.mjs'; import { mod } from '../cliffs/core.mjs';
export const VERSION = 8;                                                                     // 8: individual crowns at the forest edge; 7: over water a tree keeps its own level; 6: the inside of a wood is the same everywhere, so it comes from the one roof; before a wall a tree keeps its own level; 5: woods of several kinds; 4: the footprint blocks, height only covers
const FAR = 88, N = 16, SIDE = 9, UP = 8, DOWN = 17;                                                        // DOWN: the tallest tree and two tiles more
class Wood extends Sheet {
  wants(x, y) { return x > this.left - 200 && x < this.left + this.size + 200 && y > this.top - 200 && y < this.top + this.size + 200; }
  /** From front to back: what is there already stays on top. */
  put(layer, level, x, y, c, k = 1, foot) { if (!this.below) return super.put(layer, level, x, y, c, k, foot); x -= this.left; y -= this.top; if (x < 0 || y < 0 || x >= this.size || y >= this.size) return; const e = this.at(layer, level, x, y, foot), D = e.data, q = ((y & 31) * 32 + (x & 31)) * 4, a = D[q + 3]; if (a === 255) return; if (!a) { D[q] = c[0]; D[q + 1] = c[1]; D[q + 2] = c[2]; D[q + 3] = k * 255; } else { const b = a / 255, m = k * (1 - b), s = b + m; D[q] = (D[q] * b + c[0] * m) / s; D[q + 1] = (D[q + 1] * b + c[1] * m) / s; D[q + 2] = (D[q + 2] * b + c[2] * m) / s; D[q + 3] = s * 255; } if (D[q + 3] === 255 && ++e.n === 1024 && layer === STAND) { e.full = true; e.whole = !this.zone[(e.y + (this.top >> 5)) * (this.width >> 5) + e.x + (this.left >> 5)]; this.done[e.y * 16 + e.x] = 1; } }
  /** Is this tile (of the window) covered already? */
  full(x, y) { return this.done[(y - (this.top >> 5)) * 16 + x - (this.left >> 5)]; }
  hidden(x0, y0, x1, y1) { for (let y = y0 >> 5; y <= y1 - 1 >> 5; y++) for (let x = x0 >> 5; x <= x1 - 1 >> 5; x++) if (!this.full(x, y)) return false; return true; }
  /**
   * Every piece carries the foot of its tree, so people sort before or behind it. Few pieces: what belongs to a wood nobody can stand in is one piece, with the foot at the front of that wood; so is everything that stands more than FAR below the tile, because nobody who reaches into the tile can stand in front of it.
   * Painted from front to back; a tree further back never gets a foot further south than one painted before it.
   */
  mark(x, y, c, k) {
    if (x < this.left || y < this.top || x >= this.left + this.size || y >= this.top + this.size || this.full(x >> 5, y >> 5)) return; const m = this.mode, t = (y >> 5) * (this.width >> 5) + (x >> 5), w = this.where[t], own = Math.ceil((m.foot - this.top) / 8 - 1e-6) * 8; let foot = own;
    // In the second painting, keep only roots and trunks behind this strip of ground.
    if (this.behind && own > this.behind[((y - this.top) >> 5) * N + ((x - this.left) >> 5)]) return;
    // A wild tree beside the wood can reach across the next tiles. Let it sort between
    // the individual crowns there, even when a person could never stand on this tile.
    if (!this.zone[t]) {
      if (w && w[1] !== null && own <= w[1]) foot = w[1]; else if (own > ((y >> 5) + 1) * 32 - this.top + FAR) foot = this.front(m.col, own);
    }
    if (foot > this.low[t]) foot = this.low[t]; else this.low[t] = foot; this.put(STAND, w?.[0] ?? m.level, x, y, c, k, foot);
  }
}
/** What a screen tile shows: [level, x, map y] of the ground, or null for a wall. */
const seen = (level, top) => (x, r) => { for (let l = top; l >= 0; l--) { const v = level(x, r + l); if (v === l) return [l, x, r + l]; if (v > l) return null; } return null; };
function paint(x0, y0, land, set) { const w = N + SIDE * 2, h = N + UP + DOWN, X = x0 - SIDE, Y = y0 - UP, O = new Wood(w * 32, h * 32, SIDE * 32, UP * 32, N * 32); const run = (x, y) => { let r = y; while (r < y + 12 && land.wood(x, r + 1)) r++; return (r + 1 - y0) * 32; }, beside = (x, y) => { for (const a of [-1, 1]) for (let b = -1; b < 3; b++) if (land.open(x + a, y + b) || land.under?.(x + a, y + b)) return true; return false; }; O.behind = land.behind; O.where = Array.from({ length: w * h }, (_, i) => { const x = i % w + X, y = Math.floor(i / w) + Y; if (!land.wood(x, y)) return land.open(x, y) ? null : [null, (y + 1 - y0) * 32]; return [land.level(x, y), beside(x, y) ? null : run(x, y)]; });
  O.low = new Int32Array(w * h).fill(1e9); const fronts = new Map(); O.front = (col, own) => { const x = Math.floor(col), y = Math.floor((own - 1) / 32) + y0, k = x * 4096 + y; if (!fronts.has(k)) fronts.set(k, land.wood(x, y) ? run(x, y) : -1e9); return Math.max(own, fronts.get(k)); };
  O.done = new Uint8Array(256); O.zone = Uint8Array.from({ length: w * h }, (_, i) => { const x = i % w + X, y = Math.floor(i / w) + Y; for (let b = -2; b <= 3; b++) for (let a = -2; a <= 2; a++) if (land.open(x + a, y + b) || land.under?.(x + a, y + b)) return 1; return 0; }); O.things = wood(O, { w, h, ...land }, set, { origin: [X * 32, Y * 32] }).things; return O; }
/** The closed roof, 32 x 32 tiles, one picture for each kind of tree: 1024 x 1024 px. */
export function roofOf(set) { const land = { wood: () => 1, open: () => false, level: () => 0 }, data = new Uint8ClampedArray(1024 * 1024 * 4); for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) for (const c of paint(i * 16, j * 16, land, set).cells.values()) for (let y = 0; y < 32; y++) data.set(c.data.subarray(y * 128, y * 128 + 128), (((j * 16 + c.y) * 32 + y) * 1024 + (i * 16 + c.x) * 32) * 4); return { width: 1024, height: 1024, data }; }
export function woodSquare({ x0, y0, level = () => 0, tree, covered, entrance, under = null, walk = () => true, set, kind = null, roof = null }) {
  let top = 0; for (let y = y0 - UP; y < y0 + N + DOWN + 15; y++) for (let x = x0 - SIDE; x < x0 + N + SIDE; x++) top = Math.max(top, level(x, y)); const see = seen(level, top), memo = new Map(), at = (x, r) => { const k = x + ',' + r; if (!memo.has(k)) memo.set(k, see(x, r)); return memo.get(k); };
  const land = { wood: (x, r) => { const s = at(x, r); return s && tree(s[1], s[2]) ? 1 : 0; }, open: (x, r) => { const s = at(x, r); return !!s && !tree(s[1], s[2]) && !under?.(s[1], s[2]) && walk(s[1], s[2]); }, under: under ? (x, r) => { const s = at(x, r); return s && under(s[1], s[2]) ? 1 : 0; } : null, level: (x, r) => at(x, r)?.[0] ?? 0, ...(kind ? { kind: (x, r) => { const s = at(x, r); return kind(s ? s[1] : x, s ? s[2] : r); } } : {}) }, roofs = !roof ? [] : roof.data ? [[true, roof]] : Object.entries(roof);
  const onMap = test => (x, r) => { const s = at(x, r); return !!s && test(s[1], s[2]); };
  if (entrance) land.entrance = onMap(entrance);
  const O = paint(x0, y0, land, set), out = []; for (const [name, roof] of roofs) for (const [k, c] of O.cells) if (c.full && c.layer === STAND) { const a = mod(c.x + x0, 32), b = mod(c.y + y0, 32); let same = true; for (let y = 0; y < 32 && same; y++) { const o = ((b * 32 + y) * 1024 + a * 32) * 4; for (let i = 0; i < 128; i++) if (c.data[y * 128 + i] !== roof.data[o + i]) { same = false; break; } } if (same) { out.push({ x: c.x, y: c.y, layer: 'stand', level: c.level, foot: c.foot, ...(c.whole ? { whole: true } : {}), roof: name, at: b * 32 + a }); O.cells.delete(k); } }
  const q = O.pack(); q.cells.push(...out);
  if (covered) addPathPicture(q, x0, y0, land, set, onMap(covered));
  // blocked ground, for each level by itself, in map tiles
  const levels = new Set(); for (let r = 0; r < N; r++) for (let x = 0; x < N; x++) if (land.wood(x0 + x, y0 + r)) levels.add(land.level(x0 + x, y0 + r)); q.solid = [];
  for (const l of [...levels].sort((a, b) => a - b)) for (const t of solidOf({ x0, y0, things: O.things, kind: (x, r) => { const s = at(x, r); return !s || s[0] !== l ? 0 : land.wood(x, r) ? 1 : land.under?.(x, r) ? 3 : land.open(x, r) ? 2 : 0; } }).solid) q.solid.push({ x: t.x, y: t.y + l, rows: t.rows });
  return q;
}

/** The floor and anything reaching over it from behind. Pack these beside the closed picture so both arrive together. */
function addPathPicture(q, x0, y0, land, set, covered) {
  // The workshop cutaway reaches 40 pixels up the trees and then breaks up over another 24.
  // Include the apron even where the path itself is across the edge of this square.
  const tiles = [], behind = new Int32Array(N * N).fill(-10000);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let best = Infinity;
    for (let dy = -1; dy <= 3; dy++) for (let dx = -1; dx <= 1; dx++) {
      const distance = dx * dx + dy * dy;
      if (distance >= best || !covered(x0 + x + dx, y0 + y + dy)) continue;
      best = distance;
      behind[y * N + x] = (y + dy + 1) * 32;
    }
    if (best < Infinity) tiles.push({ x, y });
  }
  if (!tiles.length) return;
  const floor = groundSquare((x, y) => covered(x, y) ? 'path' : 'forest', x0, y0);
  const back = paint(x0, y0, { ...land, behind, wood: (x, y) => land.wood(x, y) && !covered(x, y),
    under: (x, y) => covered(x, y) || land.under?.(x, y) }, set);
  const start = q.height / 32 * N, width = q.width;
  q.height += Math.ceil(tiles.length / N) * 32;
  const data = new Uint8ClampedArray(width * q.height * 4);
  data.set(q.data);
  q.data = data;
  for (const [i, { x, y }] of tiles.entries()) {
    const at = start + i, level = land.level(x0 + x, y0 + y);
    const layers = [...back.cells.values()].filter(c => c.x === x && c.y === y).sort((a, b) => (a.foot ?? -1) - (b.foot ?? -1));
    q.cells.push({ x, y, at, level, layer: 'trail' });
    for (let p = 0; p < 1024; p++) {
      const dest = (((at >> 4) * 32 + (p >> 5)) * width + (at % 16) * 32 + p % 32) * 4;
      const src = ((y * 32 + (p >> 5)) * N * 32 + x * 32 + p % 32) * 4;
      data.set(floor.subarray(src, src + 4), dest);
      for (const { data: pixels } of layers) {
        const a = pixels[p * 4 + 3] / 255;
        for (let c = 0; c < 3; c++) data[dest + c] += (pixels[p * 4 + c] - data[dest + c]) * a;
      }
    }
  }
}
