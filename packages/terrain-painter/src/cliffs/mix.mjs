/**
 * Where two or more lands meet: which of them a place belongs to. No picture of any pair is needed, and none is known here.
 * A tile says how much of it belongs to each land: 'layers', or [{ land: 'layers', share: .7 }, { land: 'snow', share: .3 }] (shares add up to 1).
 * What a land has is named beside it where the name differs: { land: 'green', share: .7, rock: 'layers', wood: 'oak' }. The GROUND decides by the name of the land, so rock and trees must know it too. Below, `what` says which of the two is asked for.
 * The ground is cut into patches, the rock into blocks; every patch belongs to ONE land as a whole, so nothing is ever half and half. Which one follows from the shares there and from its place on the map.
 */
import { hash, clamp, pnoise } from './core.mjs'; import { tileLand, settledLand } from '../ground/pick.mjs';
const nameOf = (e, what) => e[what] ?? e.land;
/** The rock (wood) with the most ground in a tile. */
export const mainOf = (k, what = 'rock') => { if (typeof k === 'string') return k; let b = k[0]; for (const e of k) if (e.share > b.share || (e.share === b.share && e.land < b.land)) b = e; return nameOf(b, what); };
export const sharesOf = (k, what = 'rock') => typeof k === 'string' ? [{ land: k, share: 1 }] : k.map(e => ({ land: nameOf(e, what), share: e.share }));
/** For names of tiles in a key. */
export const textOf = k => typeof k === 'string' ? k : k.map(e => e.land + (e.rock ? ':' + e.rock : '') + (e.wood ? '/' + e.wood : '') + Math.round(e.share * 1000)).join('+');
const nameSeed = s => { let a = 7; for (let i = 0; i < s.length; i++) a = (Math.imul(a, 31) + s.charCodeAt(i)) & 0xffff; return a; };
/** Less of a land than this does not show, so that a belt begins and ends without a step. */
const LEAST = .07, strong = v => clamp((v - .5) * 1.8 + .5), wide = (k, x, y) => strong(pnoise(x / 5.3, y / 4.7, 65536, k));
/** Which land wins at a place, from the shares there. x, y in tiles; fine(k): 0..1, what the place itself adds. */
function winner(names, share, x, y, fine) { let best = -1, b = 0; for (let i = 0; i < names.length; i++) { const s = share[i]; if (s < LEAST) continue; const k = nameSeed(names[i]), u = clamp((.45 * wide(k, x, y) + .55 * fine(k) - .5) * 1.5 + .5, .04, .96), q = (s - LEAST * .8) * u / (1 - u); if (q > b || (q === b && best >= 0 && names[i] < names[best])) { b = q; best = i; } } return best; }
/** The land a whole tile of GROUND shows: the ground painter's own rule (families/ground/pick.mjs), so the lip of a wall and the ground above it always agree. */
export { tileLand, settledLand };
/** The kind of a single thing (a tree, a bush) in tile k at place x, y (tiles). Whoever asks at the same place gets the same answer. */
export function placeLand(k, x, y, what = 'wood') { if (typeof k === 'string') return k; const a = Math.floor(x / 1.6), b = Math.floor(y / 1.6), L = [...k].sort((p, q) => p.land < q.land ? -1 : 1); return nameOf(L[Math.max(0, winner(L.map(e => e.land), L.map(e => e.share), (a + .5) * 1.6, (b + .5) * 1.6, s => hash(a, b, s + 29)))], what); }
/** How much of land A lies between two lands: d = tiles from the border into A, wide = tiles of the belt, 0 = a hard edge. */
export const beltShare = (d, belt) => belt <= 0 ? (d >= 0 ? 1 : 0) : clamp(d / belt + .5);
/**
 * kinds: what every tile of the window says (w * h). origin: art px of its corner on the map.
 * rise: for every tile of the picture, how many rows further south its map tile lies (raised ground is drawn higher up).
 * map(x, y): the same for any tile of the MAP; a land never shows on one tile alone, and for that the neighbours on the map count, not those on the picture. up: by how many rows the map was lifted for a hollow.
 * high: the height a tile of the picture shows, lip and wall under it included. The wavy edge between two lands never reaches from one height to another, or a rim would show the land of the ground below it.
 * -> null when every tile has one and the same land. at(x, y, grain): { i: number of the land in names, seam: px to the next patch of another land (99 = far), above: that one lies above }.
 */
export function mixer(kinds, w, h, [ox, oy], rise = null, map = null, up = 0, high = null) {
  const names = []; for (const k of kinds) for (const e of sharesOf(k)) if (!names.includes(nameOf(e, 'rock'))) names.push(nameOf(e, 'rock')); if (!kinds.some(k => typeof k !== 'string')) return null; names.sort();
  const n = names.length, S = new Float32Array(w * h * n); kinds.forEach((k, t) => { for (const e of sharesOf(k)) S[t * n + names.indexOf(nameOf(e, 'rock'))] += e.share; });
  // a tile whose neighbours all say the same single land needs no question
  const one = new Int16Array(w * h).fill(-1); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let id = -2; for (let b = -1; b < 2 && id !== -1; b++) for (let a = -1; a < 2; a++) { const X = clamp(x + a, 0, w - 1), Y = clamp(y + b, 0, h - 1), k = kinds[Y * w + X], q = typeof k === 'string' ? names.indexOf(k) : -1; if (q < 0 || (id !== -2 && id !== q)) { id = -1; break; } id = q; } one[y * w + x] = id; }
  const buf = new Float32Array(n), shares = (x, y) => { const u = clamp((x - ox) / 32 - .5, 0, w - 1), v = clamp((y - oy) / 32 - .5, 0, h - 1), i = Math.min(w - 2, Math.floor(u)), j = Math.min(h - 2, Math.floor(v)), a = u - i, b = v - j, t = j * w + i; for (let k = 0; k < n; k++) buf[k] = (S[t * n + k] * (1 - a) + S[(t + 1) * n + k] * a) * (1 - b) + (S[(t + w) * n + k] * (1 - a) + S[(t + w + 1) * n + k] * a) * b; return buf; };
  const grains = new Map(), grain = (name, cw, ch, seed) => { const own = new Map(), last = new Map(); let ci = NaN, cj = NaN; const round = new Array(9), far = new Float64Array(9), g = { first(i, j) { const k = i * 65536 + j; let c = own.get(k); if (!c) { const x = (i + .15 + hash(i, j, seed) * .7) * cw, y = (j + .15 + hash(i, j, seed + 1) * .7) * ch; own.set(k, c = [x, y, winner(names, shares(x, y), x / 32, y / 32, s => .35 * strong(pnoise(x / 44, y / 34, 65536, s + 17)) + .65 * hash(i, j, s + 23))]); } return c; },
    // a block that would lie alone among those of other lands goes to the land most of its neighbours have
    cell(i, j) { const k = i * 65536 + j; let c = last.get(k); if (c) return c; c = g.first(i, j); let same = 0; const N = new Array(n).fill(0); for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) if (a || b) { const q = g.first(i + a, j + b)[2]; N[q]++; if (q === c[2] && (!a || !b)) same++; } if (!same) { let m = c[2]; for (let q = 0; q < n; q++) if (q !== c[2] && (m === c[2] || N[q] > N[m])) m = q; c = [c[0], c[1], m]; } last.set(k, c); return c; },
    at(x, y) { const i = Math.floor(x / cw), j = Math.floor(y / ch), f = ch / cw; if (i !== ci || j !== cj) { let r = 0; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) round[r++] = g.cell(i + a, j + b); ci = i; cj = j; } let c = null, d = 1e9; for (let r = 0; r < 9; r++) { const e = round[r], p = (e[0] - x) * f, q = e[1] - y, z = far[r] = Math.sqrt(p * p + q * q); if (z < d) { d = z; c = e; } } let m = 1e9, o = null; for (let r = 0; r < 9; r++) if (round[r][2] !== c[2] && far[r] < m) { m = far[r]; o = round[r]; } return { i: c[2], seam: o ? (m - d) / 2 : 99, above: o ? o[1] < c[1] : false }; } }; grains.set(name, g); return g; };
  grain('block', 25, 14, 501);
  // a patch of ground: the tile's own land, with a wavy edge
  const [tx0, ty0] = [Math.round(ox / 32), Math.round(oy / 32)], TL = new Int16Array(w * h).fill(-1), around = map ? (x, y) => map(x, y + up) : (x, y) => kinds[clamp(y + up - ty0, 0, h - 1) * w + clamp(x - tx0, 0, w - 1)], known = new Map(), first = (x, y) => { const k = x * 65536 + y; let v = known.get(k); if (v === undefined) known.set(k, v = tileLand(around(x, y), x, y)); return v; }, tileRock = (k, x, y) => { if (typeof k === 'string') return k; const L = settledLand(around, x, y, first); return nameOf(k.find(e => e.land === L) ?? { land: L }, 'rock'); }, tile = (x, y) => { const i = clamp(x - tx0, 0, w - 1), j = clamp(y - ty0, 0, h - 1), t = j * w + i; if (TL[t] < 0) TL[t] = names.indexOf(tileRock(kinds[t], i + tx0, j + ty0 + (rise?.[t] ?? 0) - up)); return TL[t]; };
  // l: the height the asked stone or turf belongs to. Where it bulges over a neighbour of another height, the nearest tile of its own height speaks.
  const spot = (x, y) => clamp(y - ty0, 0, h - 1) * w + clamp(x - tx0, 0, w - 1), tall = (a, b, l) => !high || high[spot(a, b)] === l, near = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  const home = (x, y, l) => { const X = Math.floor(x / 32), Y = Math.floor(y / 32); if (l === undefined || tall(X, Y, l)) return [X, Y]; let best = 1e9, A = X, B = Y; for (const [a, b] of near) { if (!tall(X + a, Y + b, l)) continue; const p = (a < 0 ? x - X * 32 + 1 : a > 0 ? X * 32 + 32 - x : 0) + (b < 0 ? y - Y * 32 + 1 : b > 0 ? Y * 32 + 32 - y : 0); if (p < best) { best = p; A = X + a; B = Y + b; } } return [A, B]; };
  const wave = (v, x, y, size, seed) => Math.floor((v + (pnoise(x / size, y / size, 65536, seed) - .5) * 26) / 32), of = (a, b) => ({ i: tile(a, b), seam: 99, above: false });
  grains.set('patch', { at: (x, y, l) => { const [X, Y] = home(x, y, l), a = wave(x, x, y, 13, 505), b = wave(y, x, y, 13, 507); return high && high[spot(a, b)] !== high[spot(X, Y)] ? of(X, Y) : of(a, b); } });
  // the kerb on the sides and the back of raised ground: a gentle wave, and only along the wall, so that no crumb of rock stands alone
  grains.set('rim', { at: (x, y, l) => { const [X, Y] = home(x, y, l), a = tall(X - 1, Y, l) && tall(X + 1, Y, l) ? clamp(wave(x, x, y, 44, 505), X - 1, X + 1) : X, b = tall(X, Y - 1, l) && tall(X, Y + 1, l) ? clamp(wave(y, x, y, 44, 507), Y - 1, Y + 1) : Y; return tall(a, b, l) ? of(a, b) : of(X, Y); } });
  return { names, one, tile, at: (x, y, g, l) => { const q = one[clamp(y - oy >> 5, 0, h - 1) * w + clamp(x - ox >> 5, 0, w - 1)]; return q >= 0 ? { i: q, seam: 99, above: false } : grains.get(g).at(x, y, l); }, shares };
}
