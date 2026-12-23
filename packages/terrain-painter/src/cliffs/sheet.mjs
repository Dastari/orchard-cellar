/**
 * A picture in layers that keeps only the tiles something was painted in. The painter puts px, the sheet files them: one cell = one tile of one layer on one level.
 * W, H: the window in px; left, top: where the square lies in it; size: the square in px.
 */
import { LAYERS, FOOTING, CAP, FACE, STAND, STAIR } from './cliff.mjs';
const T = 32, STEP = 8;                                                                    // things that stand are sorted in steps of 8 px (4 of the game)
export class Sheet {
  constructor(W, H, left, top, size) { this.width = W; this.height = H; this.left = left; this.top = top; this.size = size; this.part = [left / T, top / T, (left + size) / T, (top + size) / T]; this.cells = new Map(); this.ox = 0; this.oy = 0; this.mode = null; this.res = null; this.last = -1; this.cell = null; }
  /** Can something small at this place reach the square? */
  wants(x, y) { return x > this.left - 70 && x < this.left + this.size + 70 && y > this.top - 60 && y < this.top + this.size + 110; }
  at(layer, level, x, y, foot) { const n = this.size >> 5, t = (y >> 5) * n + (x >> 5), g = foot === undefined ? undefined : Math.ceil(foot / STEP) * STEP, f = g === undefined ? 0 : g / STEP + 400, k = ((f * 8 + layer) * 64 + level) * 1024 + t; if (k === this.last) return this.cell; let c = this.cells.get(k); if (!c) this.cells.set(k, c = { x: x >> 5, y: y >> 5, layer, level, foot: g, n: 0, data: new Uint8ClampedArray(T * T * 4) }); this.last = k; return this.cell = c; }
  put(layer, level, x, y, c, k = 1, foot) { x -= this.left; y -= this.top; if (x < 0 || y < 0 || x >= this.size || y >= this.size) return; const D = this.at(layer, level, x, y, foot).data, q = ((y & 31) * T + (x & 31)) * 4, a = D[q + 3]; if (k >= 1) { D[q] = c[0]; D[q + 1] = c[1]; D[q + 2] = c[2]; D[q + 3] = 255; return; } if (!a) { D[q] = c[0]; D[q + 1] = c[1]; D[q + 2] = c[2]; D[q + 3] = k * 255; return; } const b = a / 255 * (1 - k), s = b + k; D[q] = (D[q] * b + c[0] * k) / s; D[q + 1] = (D[q + 1] * b + c[1] * k) / s; D[q + 2] = (D[q + 2] * b + c[2] * k) / s; D[q + 3] = s * 255; }
  /** A px of something that lies or stands on the wall. Without a mode it is filed where the wall or the ground under it is. */
  mark(x, y, c, k) { const m = this.mode; if (m) return this.put(m.layer, m.level, x, y, c, k, m.foot - this.top); const { own, lvl, W, LAY, faceOf } = this.res, o = y * W + x, t = (y >> 5) * (W >> 5) + (x >> 5); if (own[o] === 2) { const L = faceOf(o, t); this.put(LAY[L][t], L, x, y, c, k); } else if (own[o] === 3) this.put(LAY[lvl[o]][t], lvl[o], x, y, c, k); else this.put(FOOTING, lvl[o] + 1, x, y, c, k); }
  /** Ground under everything that is not a whole tile any more. colour(x, y, level) in window px, or null where the game draws the ground itself (water). */
  under(max, colour) {
    const { own, lvl, W, LAY } = this.res, n = this.size >> 5, w = W >> 5, L0 = this.left >> 5, T0 = this.top >> 5, fill = (layer, level, tx, ty, l) => { let c = null; for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const x = tx * T + i, y = ty * T + j, o = (y + this.top) * W + x + this.left; if (own[o] > 1 || lvl[o] !== l) continue; c ??= this.at(layer, level, x, y); const q = (j * T + i) * 4, D = c.data, a = D[q + 3]; if (a === 255) continue; const g = colour(x + this.left, y + this.top, l); if (!g) continue; const b = a / 255; D[q] = D[q] * b + g[0] * (1 - b); D[q + 1] = D[q + 1] * b + g[1] * (1 - b); D[q + 2] = D[q + 2] * b + g[2] * (1 - b); D[q + 3] = 255; } };
    for (const c of [...this.cells.values()]) if (c.layer === CAP) fill(CAP, c.level, c.x, c.y, c.level);
    for (let l = 1; l <= max; l++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (LAY[l][(y + T0) * w + x + L0] !== FOOTING) fill(FOOTING, l, x, y, l - 1);
  }
  /** All cells in one picture, 16 a row, and the list: tile in the square, layer, level, foot (px from the top of the square, only for things that stand), place in the picture. */
  pack() {
    const L = [...this.cells.values()].filter(c => { for (let i = 3; i < c.data.length; i += 4) if (c.data[i]) return true; return false; }).sort((a, b) => Math.max(a.layer, STAIR) - Math.max(b.layer, STAIR) || (a.layer === STAND ? a.foot - b.foot : 0) || a.level - b.level || a.layer - b.layer || a.y - b.y || (a.foot ?? 0) - (b.foot ?? 0) || a.x - b.x), width = 512, height = Math.max(1, Math.ceil(L.length / 16)) * T, data = new Uint8ClampedArray(width * height * 4);
    const cells = L.map((c, at) => { const X = at % 16 * T, Y = (at >> 4) * T; for (let j = 0; j < T; j++) data.set(c.data.subarray(j * T * 4, (j + 1) * T * 4), ((Y + j) * width + X) * 4); return { x: c.x, y: c.y, layer: LAYERS[c.layer], level: c.level, ...(c.foot === undefined ? {} : { foot: c.foot }), ...(c.whole ? { whole: true } : {}), at }; }); return { width, height, data, cells };
  }
}
