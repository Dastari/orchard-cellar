/**
 * Natural ways up a cliff, for every rock and every ground: nothing here has a colour of its own.
 * side: a path along the wall that climbs one step. { kind: 'side', x, y, deep, level, dir, long }: the ground is on `level` on one side of the border before column x and one step higher on the other; dir 1 = it rises to the right, -1 to the left. y: southmost map row of the path (the same on both sides), deep: its rows, long: tiles the slope takes.
 * The slope is part of the wall itself: lip, wall below and foot of the wall behind run slanting with it, and its ground is the ground of both ends, moved along.
 */
import { clamp, pnoise, hash } from './core.mjs';
const jag = (x, step, s) => pnoise(x / step, 3, 4096, s) - .5;
/** Eased 0..1 along the slope at map px X. */
export const rise = (w, X) => { const a = w.long * 16, q = clamp((w.dir > 0 ? X - (w.x * 32 - a) : w.x * 32 + a - X) / (a * 2)); return q * q * (3 - 2 * q) * .5 + q * .5; };
/** On the ground of a slope or of the tile before and behind it? X, Y in px of the map; a tile on level l shows in row y - l + 1. */
export const onWay = (w, X, Y) => { if (Math.abs(X - w.x * 32) >= w.long * 16 + 32) return false; const front = (w.y + 2 - w.level - rise(w, X)) * 32; return Y < front + 8 && Y >= front - w.deep * 32 - 20; };
/**
 * Cuts the slopes into a finished set of contours. own, lvl, gap as in cliff.mjs; WAY: 0, or 1 + number of the way. (ox, oy): origin of the window; a tile (x, y) of level l lies in window row y - l + 1 (square.mjs).
 */
export function cutSides(ways, { own, lvl, gap, WAY, W, H, ox, oy, wall = null, open = null }) {
  ways.forEach((w, n) => { if (w.kind !== 'side') return; const a = w.long * 16, l = w.level, foot = w.y - l, back = w.y - w.deep + 1 - l;
    for (let X = w.x * 32 - a; X < w.x * 32 + a; X++) { const x = X - ox; if (x < 0 || x >= W) continue; const up = rise(w, X) * 32, front = (foot + 2) * 32 - 14 - up - oy + 32 * 0 + jag(X, 13, 301) * 7 + jag(X, 5, 302) * 2, rear = (back + 1) * 32 - 2 - up - oy + jag(X, 11, 303) * 5, y0 = Math.round(rear), y1 = Math.round(front), past = w.dir > 0 ? X >= w.x * 32 : X < w.x * 32, on = open?.[n]?.(X) && !past, end = (foot + 2) * 32 - oy - (on ? 14 - Math.round(up * .75) : 0);
      for (let y = Math.max(0, y0); y < Math.min(H, end); y++) { const o = y * W + x; if (y <= y1) { own[o] = 1; WAY[o] = n + 1; lvl[o] = l; gap[o] = Math.min(40, y1 - y); } else if (own[o] !== 2) { if (own[o] === 0) break; own[o] = 2; lvl[o] = l; gap[o] = 99; if (wall) wall[(y >> 5) * (W >> 5) + (x >> 5)] = 1; } } } });
}
/** Colour of a px of a slope. ground(X, Y): colour of the painted ground at a map px, null for water. stone: ramp of the rock. */
export function wayPx(w, X, Yscreen, ground, stone, light = 0) {
  const q = rise(w, X), Y = Math.floor(Yscreen + w.level * 32 + q * 32), c = ground(X, Y) ?? stone.rgb[3], long = w.long * 32, at = w.dir > 0 ? X - (w.x * 32 - long / 2) : w.x * 32 + long / 2 - X;
  // worn edges across the way: feet have made steps of it. Each reaches over a part of the width only.
  const row = Yscreen - ((w.y - w.deep + 2 - w.level) * 32 - q * 32), deep = w.deep * 32 - 14, u = at + jag(row + w.x * 9, 14, 304) * 22 + row * .2 + hash(Math.floor(at / 27), w.x, 307) * 5, size = 27, n = Math.floor(u / size), f = u - n * size, from = hash(n, w.x, 305) * .35, to = 1 - hash(n, w.y, 306) * .4, v = row / deep; let k = 1 + light;
  if (!w.plain && n > 0 && u < long - 6 && v > from && v < to) { if (f < 1.4) k = .74; else if (f < 3) k = .87; else if (f < 5.5) k = 1.09; }
  return c.map(z => clamp(Math.round(z * k), 0, 255));
}
