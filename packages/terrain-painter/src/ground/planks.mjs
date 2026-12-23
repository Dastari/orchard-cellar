/**
 * Boardwalks: the path kind 'boards', for wet ground. Planks on posts, laid across the way they lead.
 * The one path that also lies on water: a tile of water with boards on it carries feet, all other water is closed.
 * Which way the planks lie is told by the tiles alone: a way up to three tiles wide that runs up and down has them sideways, everything else (ways that run sideways, corners, crossings, landings) has them upright. Where two lands meet, each plank is of the wood of its own place.
 */
import { T, noise2, wob, mix, hash } from './fields.mjs'; import { P } from './grounds.mjs';
const NIGHT = [20, 10, 30], mod = (a, n) => ((a % n) + n) % n;
/** Wood of each land: [ramps, step of the flat colour, what lies on it in patches, how much]. */
export const WOOD = {
  green: [[P.OLDWOOD], 3, P.MOSS, .1], snow: [[P.OLDWOOD], 3, P.SNOW, .24], swamp: [[P.GREYWOOD, P.GREYWOOD, P.BOGWOOD], 3, P.BOGLEAF, .16], jungle: [[P.KAPOK], 3, P.JADE, .16], mushroom: [[P.KAPOK, P.OLDWOOD], 3, P.THREADS, .12],
  desert: [[P.DRYWOOD], 3, P.DUNES, .14], volcanic: [[P.CHAR], 4, P.ASHES, .16], ethereal: [[P.GREYWOOD], 4, P.SEAM, .14], desolate: [[P.BOGWOOD], 3, P.DEADMOSS, .16],
};
/** Mean width of a plank, and height of the front. Wide planks, soft joints and little grain: boards are a floor, not a picture (busy.mjs: 4 to 6). */
const WIDE = 15, FACE = 5, isBoards = p => !!p && p.endsWith('.boards');
/** Looks nine tiles round a px. data: the picture's bytes, E: ground of each px (0 = water). */
export function planks({ W, H, X0, Y0, E, put, V, w, h, near, data }) {
  const [KX, KY, KW, KH] = near(0), x0 = X0 / T, y0 = Y0 / T, memo = new Map(), B = (x, y) => { const k = x * 2097152 + y; let v = memo.get(k); if (v === undefined) memo.set(k, v = isBoards(V.path(x - x0, y - y0)) ? V.path(x - x0, y - y0).split('.')[0] : null); return v; };
  const run = (x, y, a, b, f = B) => { let n = 0; while (n < 3 && f(x + a * (n + 1), y + b * (n + 1))) n++; return n; }, dirs = new Map();
  /** 1: planks lie sideways, 0: upright, -1: no boards. */
  const dir = (x, y) => { const k = x * 2097152 + y; let d = dirs.get(k); if (d === undefined) { d = -1; if (B(x, y)) { const s = run(x, y, 1, 0) + run(x, y, -1, 0), u = run(x, y, 0, 1) + run(x, y, 0, -1); d = s <= 2 && u > s ? 1 : 0; } dirs.set(k, d); } return d; };
  const start = (n, d) => n * WIDE + Math.floor(hash(n, d, 1401) * 5);
  /** The plank of direction d at a px, or null where none lies. c runs across the planks, l along them. */
  const plank = (x, y, d) => { const c = d ? y : x, l = d ? x : y; let n = Math.floor(c / WIDE); if (c < start(n, d)) n--; const a = c - start(n, d), wide = start(n + 1, d) - start(n, d), tl = Math.floor(l / T), own = Math.floor(c / T), to = Math.floor((start(n, d) + wide / 2) / T), other = to === own ? -1 : d ? dir(tl, to) : dir(to, tl), /* beside boards that lie the other way a plank is sawn off, never left out */ mid = other >= 0 && other !== d ? own : to, is = t => (d ? dir(t, mid) : dir(mid, t)) === d, any = t => (d ? B(t, mid) : B(mid, t)) !== null;
    if (!is(tl)) return null; let back = 0, on = 0; while (back < 3 && is(tl - back - 1)) back++; while (on < 3 && is(tl + on + 1)) on++;
    const long = back + on >= 3, o = Math.floor(hash(n, d, 1402) * 140), j = long ? Math.floor((l + o) / 140) : tl - back, key = hash(n, j, 1403 + d), r = l - tl * T, open0 = back === 0 && !any(tl - 1), open1 = on === 0 && !any(tl + 1), i0 = open0 ? 1 + Math.floor(key * 4) : 0, i1 = open1 ? (d ? 1 : FACE + 1) + Math.floor(hash(n, j, 1405) * 4) : 0;
    if (open0 && r < i0 || open1 && r >= T - i1) return null; const e0 = back === 0 ? r - i0 : 99, e1 = on === 0 ? T - 1 - i1 - r : 99, m = long ? mod(l + o, 140) : 99; /* one wood from end to end: that of the tile it begins on */ let first = tl; const from = long ? Math.floor((j * 140 - o) / T) : tl - back; while (first > from && is(first - 1)) first--; return { n, a, wide, key, l, land: d ? B(first, mid) : B(mid, first), end: Math.min(e0, e1, m, long ? 139 - m : 99), cut: (e0 === 0 && !open0) || m === 0, joint: a === wide - 1 }; };
  /** A px outside its own tile still belongs to the plank whose middle lies on the boards. */
  const at = (x, y) => { const d = dir(Math.floor(x / T), Math.floor(y / T)); if (d >= 0) { const p = plank(x, y, d); return p; } return plank(x, y, 0) ?? plank(x, y, 1); };
  const L = []; for (let y = y0 - 1; y <= y0 + h; y++) for (let x = x0 - 1; x <= x0 + w; x++) if (B(x, y)) L.push([x, y]); if (!L.length) return;
  const M = 28, bx = KX - M, by = KY - M, bw = KW - KX + M * 2, bh = KH - KY + M * 2, on = new Uint8Array(bw * bh), seen = new Map();
  for (const [tx, ty] of L) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const k = (tx + a) * 2097152 + ty + b; if (seen.has(k)) continue; seen.set(k, 1); for (let y = Math.max(by + Y0, (ty + b) * T); y < Math.min(by + bh + Y0, (ty + b + 1) * T); y++) for (let x = Math.max(bx + X0, (tx + a) * T); x < Math.min(bx + bw + X0, (tx + a + 1) * T); x++) { const near1 = (a === 0 && b === 0) || B(tx + a, ty + b) || mod(x, T) < 11 || mod(x, T) > T - 12 || mod(y, T) < 11 || mod(y, T) > T - 12; if (near1 && at(x, y)) on[(y - Y0 - by) * bw + x - X0 - bx] = 1; } }
  const lies = (i, j) => i >= bx && j >= by && i < bx + bw && j < by + bh && on[(j - by) * bw + i - bx] === 1, wet = (i, j) => i >= 0 && j >= 0 && i < W && j < H && E[j * W + i] === 0;
  /** Shade. Where the water is see-through it is laid on by itself, so the game's moving water darkens too. */
  const dim = (i, j, k, c = NIGHT) => { if (i < 0 || j < 0 || i >= W || j >= H) return; const q = (j * W + i) * 4, b = data[q + 3] / 255, n = k + b * (1 - k); for (let z = 0; z < 3; z++) data[q + z] = (c[z] * k + data[q + z] * b * (1 - k)) / n; data[q + 3] = n * 255; };
  // shade first: below the front longer over water than on land, and a little to the right
  for (let j = KY; j < KH; j++) for (let i = KX; i < KW; i++) { if (lies(i, j)) continue; const x = i + X0, y = j + Y0; let q = 1; while (q <= 25 && !lies(i, j - q)) q++; if (q <= 25) { const far = wet(i, j) ? 19 + wob(x, 5, 17, 1410) * 4 : 11 + wob(x, 5, 17, 1410) * 2; if (q <= far) { dim(i, j, q <= FACE + (far - FACE) * .62 ? .5 : .28); continue; } } for (let s = 1; s <= 4; s++) if (lies(i - s, j)) { dim(i, j, .3); break; } }
  const woodOf = p => { const [R, f, C, much] = WOOD[p.land] ?? WOOD.green; return { R: R[Math.floor(hash(p.key * 1e6 | 0, 1, 1420) * R.length)], f, C, much }; };
  for (let j = KY; j < KH; j++) for (let i = KX; i < KW; i++) { const x = i + X0, y = j + Y0;
    if (lies(i, j)) { const p = at(x, y), { R, f, C, much } = woodOf(p), k = p.key * 1e6 | 0, dark = hash(k, 2, 1421) > .83 ? 1 : 0, g = noise2(p.l, p.a * 9 + p.n * 37, 21, 1422) * .75 + noise2(p.l, p.a * 14 + p.n * 91, 7, 1423) * .25; let c;
      if (p.joint || p.cut) c = mix(R[f - 1], R[f - 2], .4); else { const flat = dark ? mix(R[f], R[f - 1], .5) : mix(R[f], R[f - 1], hash(k, 3, 1424) * .22); c = p.a === 0 ? mix(flat, R[Math.min(R.length - 1, f + 1)], .34) : g > .68 ? mix(flat, R[f - 1], .5) : flat; if (p.end >= 4 && p.end <= 5 && (p.a === 4 || p.a === p.wide - 6)) c = R[f - 2];
        const m = noise2(x, y, 21, 1425) * .72 + noise2(x, y, 6, 1426) * .28; if (m > 1 - much * .9 - (p.end < 6 ? .05 : 0)) c = m > 1 - much * .9 + .04 ? C[noise2(x, y, 7, 1427) > .55 ? Math.min(4, C.length - 1) : 3] : C[2]; }
      put(i, j, c); continue; }
    let q = 1; while (q <= FACE && !lies(i, j - q)) q++; if (q <= FACE) { const p = at(x, y - q), { R, f } = woodOf(p); put(i, j, p.joint && dir(Math.floor(x / T), Math.floor((y - q) / T)) !== 1 ? R[0] : q === 1 ? R[Math.min(R.length - 1, f + 1)] : q < FACE ? R[f - 2] : R[0]); } }
  // the posts: under the front, and beside a way that runs up and down
  const post = (x, y, tall, land, under) => { const [Rs, f] = WOOD[land] ?? WOOD.green, R = Rs[Rs.length - 1], g = Math.min(f, R.length - 2), i0 = x - X0, j0 = y - Y0, foot = wet(i0, j0 + tall), s = hash(x, y, 1430);
    for (let b = -1; b <= tall; b++) for (let a = -4; a <= 4; a++) { const i = i0 + a, j = j0 + b; if (Math.abs(a) === 4 && (b < 0 || b === tall)) continue; if (under && lies(i, j)) continue; put(i, j, !under && b < 3 ? (b < 0 || Math.abs(a) === 4 ? R[g - 1] : a < 1 && b < 2 ? R[g + 1] : R[g]) : Math.abs(a) === 4 || b === tall ? R[0] : a < -1 ? R[g] : a < 2 ? R[g - 1] : R[Math.max(0, g - 2)]); }
    if (foot) { for (let a = -7; a <= 7; a++) if (!lies(i0 + a, j0 + tall + 1)) dim(i0 + a, j0 + tall + (Math.abs(a) > 5 ? 0 : 1), .5, [206, 226, 224]); /* what the water mirrors: short strokes, each a little aside, thinner and weaker further out */ for (let b = 3; b < 18; b++) { const k = Math.floor(b / 3), e = 3 - Math.floor(k / 2); if (b % 3 === 2 && hash(x + k, y, 1431) > .3) continue; for (let a = -e; a <= e; a++) { const i = i0 + a + Math.round((hash(x, y + k, 1432) - .5) * 5), j = j0 + tall + b; if (!lies(i, j) && wet(i, j)) dim(i, j, .46 - k * .05); } } }
    else for (let b = 0; b < 4; b++) for (let a = 5; a < 9 - b; a++) if (!lies(i0 + a, j0 + tall - b)) dim(i0 + a, j0 + tall - b, .3); };
  for (const [tx, ty] of L) { const d = dir(tx, ty), land = B(tx, ty);
    if (!B(tx, ty + 1)) { const last = !B(tx - 1, ty) || !B(tx + 1, ty) || d === 1; for (const x of !B(tx - 1, ty) && !B(tx + 1, ty) ? [tx * T + 8, tx * T + 23] : last || mod(tx, 2) === 0 ? [tx * T + (!B(tx - 1, ty) ? 8 : !B(tx + 1, ty) ? 23 : 12 + Math.floor(hash(tx, ty, 1440) * 8))] : []) { let y = (ty + 1) * T + 8; while (y > ty * T && !at(x, y - 1)) y--; post(x, y + FACE - 1, 8, land, true); } }
    if (d === 1 && mod(ty, 2) === 0) for (const s of [-1, 1]) if (!B(tx + s, ty)) post(tx * T + (s < 0 ? 0 : T - 1), ty * T + 8, 14, land, false); }
}
