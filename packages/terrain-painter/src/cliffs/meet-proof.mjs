/** Proof that every rock meets every other: all pairs, and random triples, on random hills with hollows, single tiles and stairs. Used by provemeet.mjs here and by the tests of the game.
 *  whole    every px of wall, rim and side rock is painted; no hole
 *  same     a square gives the same px whichever window it is painted in
 *  own      where only one land is near (6 tiles), the picture is exactly the picture of that land alone
 *  shape    the wall and what is closed stand where they stand with one rock: the edge moves by no more than a wave does */
import { wallSquare } from './square.mjs'; import { STYLES } from './styles.mjs'; import { hash, pnoise } from './core.mjs'; import { beltShare } from './mix.mjs';
/** Shares of a row of lands side by side: borders at the given x, wavy, belt tiles wide. */
export const along = (names, cuts, belt, seed = 0) => (x, y) => { const s = names.map(() => 0); let rest = 1; for (let i = names.length - 1; i > 0; i--) { const d = x + .5 - cuts[i - 1] + (belt ? (pnoise(y / 6 + 40, i * 9 + seed, 4096, 77) - .5) * 5 : 0), k = beltShare(d, belt) * rest; s[i] = k; rest -= k; } s[0] = rest; const L = names.map((land, i) => ({ land, share: s[i] })).filter(e => e.share > 0); return L.length === 1 ? L[0].land : L; };
const K = Object.keys(STYLES).sort(), jobs = [], TRIPLES = 24; for (let i = 0; i < K.length; i++) for (let j = i + 1; j < K.length; j++) jobs.push([K[i], K[j]]); const pairs = jobs.length;
for (let i = 0; i < TRIPLES; i++) { const L = [...K].sort((a, b) => hash(i, K.indexOf(a), 5) - hash(i, K.indexOf(b), 5)); jobs.push(L.slice(0, 3)); }
/** Names of the rocks of every meeting: first all pairs, then threes. */
export const MEETINGS = jobs, PAIRS = pairs;
const px = (q, c, i, j) => (((c.at >> 4) * 32 + j) * 512 + c.at % 16 * 32 + i) * 4;
const table = q => { const m = new Map(); for (const c of q.cells) { let h = 0; for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) { const p = px(q, c, i, j); if (q.data[p + 3]) h = Math.imul(h ^ (q.data[p] << 16 | q.data[p + 1] << 8 | q.data[p + 2]) + i * 37 + j, 0x01000193); } m.set(c, h); } return m; };
/** Paints meeting number t and looks for faults: { names, belt, pieces, stairs, closed, one, plain, faults }. */
export function meeting(t) {
  const names = jobs[t];
  const s = t * 7 + 3, level = (x, y) => { if (x < -9 || y < -9 || x > 26 || y > 30) return 0; const v = pnoise(x / 5 + s, y / 5, 4096, 31) * 5.4 - 1.1; return Math.max(0, Math.min(4, Math.round(v))) + (hash(x + s, y, 33) > .985 ? 1 : 0); }, belt = [6, 0, 3, 8][(t * 7 + (t >> 3)) % 4], turn = t % 3, A = along(names, names.length > 2 ? [4, 12] : [8], belt, s), kind = turn === 1 ? (x, y) => A(y, x) : turn === 2 ? (x, y) => A((x + y) >> 1, x - y) : A;
  const stairs = []; for (let x = 1; x < 15; x++) for (let y = 3; y < 15; y++) { const l = level(x, y); if (level(x, y - 1) === l + 1 && level(x + 1, y - 1) === l + 1 && level(x + 1, y) === l && level(x, y + 1) === l && !stairs.some(q => Math.abs(q.x - x) < 4 && Math.abs(q.y - y) < 4)) stairs.push({ level: l + 1, x, y }, { level: l + 1, x: x + 1, y }); }
  const at = (x0, y0, k = kind) => wallSquare({ x0, y0, level, kind: k, stairs }), q = at(0, 0), T = table(q), faults = [];
  // whole: with one rock the same places are painted
  const pure = at(0, 0, () => names[0]), key = c => [c.x, c.y, c.layer, c.level].join(), P = new Map(pure.cells.filter(c => c.layer !== 'stand').map(c => [key(c), c])); let hole = 0, miss = 0, more = 0;
  const Q = new Map(q.cells.filter(c => c.layer !== 'stand').map(c => [key(c), c])); for (const [k, c] of P) if (c.layer !== 'foot') { const e = Q.get(k); if (!e) { miss++; continue; } let d = 0; for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) if (pure.data[px(q, c, i, j) + 3] === 255 && !q.data[px(q, e, i, j) + 3]) d++; if (c.layer === 'cap' ? d : d > 200) hole++; } for (const [k, c] of Q) if (c.layer !== 'foot' && !P.has(k)) more++;
  if (hole || miss || more) faults.push(`whole: ${hole} with holes, ${miss} missing, ${more} more`);
  // same: another window
  const [dx, dy] = [[5, 3], [-6, 7], [9, -4]][t % 3], r = at(dx, dy), U = table(r), all = L => { const m = new Map(); for (const [c, h] of L[0]) { const x = c.x + L[1], y = c.y + L[2]; if (x < Math.max(0, dx) || y < Math.max(0, dy) || x >= Math.min(16, dx + 16) || y >= Math.min(16, dy + 16)) continue; const k = [x, y, c.layer, c.level, c.foot === undefined ? '' : c.foot + L[2] * 32].join(); m.set(k, (m.get(k) ?? 0) + h); } return m; }, a = all([T, 0, 0]), b = all([U, dx, dy]); let other = 0; for (const [k, h] of a) if (b.get(k) !== h) other++; for (const k of b.keys()) if (!a.has(k)) other++; if (other) faults.push(`same: ${other} pieces differ`);
  // own
  let strange = 0, plain = 0; for (const [z, name] of names.entries()) { const w = z ? at(0, 0, () => name) : pure, W = all([table(w), 0, 0]), ok = (x, y, l) => { for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) if (kind(x + i, y + l + j) !== name) return false; return true; }; for (const [k, h] of a) { const [x, y, , l] = k.split(',').map(Number); if (!ok(x, y, l)) continue; plain++; if (W.get(k) !== h) strange++; } } if (strange) faults.push(`own: ${strange} of ${plain}`);
  // shape: closed quarters
  let closed = 0, one = 0; for (const c of q.solid) for (const e of c.rows) closed += e.split('#').length - 1; for (const c of pure.solid) for (const e of c.rows) one += e.split('#').length - 1; if (Math.abs(closed - one) > Math.max(24, one * .25)) faults.push(`shape: ${closed} quarters closed, ${one} with one rock`); if (q.solid.length && pure.solid.length && Math.abs(q.solid.length - pure.solid.length) > 3 + pure.solid.length * .1) faults.push(`shape: ${q.solid.length} tiles with closed quarters, ${pure.solid.length}`);
  return { names, belt, pieces: q.cells.length, stairs: stairs.length / 2, closed, one, plain, faults };
}
