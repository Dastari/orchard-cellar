/**
 * Where people can walk at the edge of the dense forest: FOOTPRINT blocks, HEIGHT only covers (owner 2026-12-23).
 * Closed is the ground the trunks stand on: every trunk with its depth, the gaps between two trunks nobody fits through, and the inside of the wood. From every side one walks up to the trunks themselves, from the north under the whole picture of the back row.
 * How much of a person is covered does not count here: the game shows the player by its stippled reveal (packages/engine/src/terrain-cutaway.ts).
 * solidOf(...) -> { solid: [{ x, y, rows: ['....', '.##.', '.##.', '####'] }] }: quarter tiles of 4 x 4 px, from north to south, # = blocked (the part `solid` of a map cell, packages/sim/src/map-cell-parts.ts).
 * Only tiles that differ from the rule are listed: a tile of wood is closed whole, any other tile is open.
 */
import { stem, depth } from './wood.mjs';
const G = 2, M = 48, GAP = 11, STEPS = 12;                                                             // grid and margin in px of the game (16 a tile); GAP: ways narrower than twice this are closed, a person is 8 wide; STEPS: how far (in grid steps) one gets into the marked ground
/** things: [{ x, y (tiles), t, flip }] standing in the wood; soft: one walks through. kind(x, y): 1 wood, 2 open, 3 path under the crowns, 0 closed anyway (wall, water). */
export function solidOf({ x0, y0, n = 16, things, kind }) {
  const N = (n * 16 + M * 2) / G, X0 = x0 * 16 - M, Y0 = y0 * 16 - M, T = 16 / G, w = N / T, K = new Uint8Array(w * w), F = new Uint8Array(N * N); let edge = false;
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) K[j * w + i] = kind(i + X0 / 16, j + Y0 / 16);
  for (let j = 1; j < w - 1; j++) for (let i = 1; i < w - 1; i++) if (K[j * w + i] === 1) for (const d of [1, -1, w, -w]) if (K[j * w + i + d] > 1) edge = true;
  if (!edge) return { solid: [] }; const tile = (i, j) => K[Math.floor(j / T) * w + Math.floor(i / T)];
  for (const { x, y, t, soft, bush } of things) { if (soft) continue; const h = bush ? 4 : stem(t), d = t.deep ?? depth(h), a0 = Math.round((x * 16 - h - X0) / G), a1 = Math.round((x * 16 + h - X0) / G), b0 = Math.round((y * 16 - d - Y0) / G), b1 = Math.round((y * 16 - Y0) / G); for (let j = Math.max(0, b0); j < Math.min(N, b1); j++) for (let i = Math.max(0, a0); i < Math.min(N, a1); i++) F[j * N + i] = 1; }
  // grow the footprints, then shrink them again: gaps too narrow for a person close, everything else keeps its edge
  const spread = (A, k, v) => { let B = A; for (const [d, len] of [[1, 0], [N, 0]]) { const C = B.slice(); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { if (B[j * N + i] !== v) continue; const p = d === 1 ? i : j; for (let q = -k; q <= k; q++) if (p + q >= 0 && p + q < N) C[j * N + i + q * d] = v; } B = C; } return B; }, r = Math.floor(GAP / G);
  const shut = spread(spread(F, r, 1), r, 0), open = new Uint8Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (tile(i, j) > 1) open[j * N + i] = 1; const near = spread(open, T, 1);
  const C = new Uint8Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = j * N + i; C[o] = F[o] || tile(i, j) === 1 && (!near[o] || shut[o]) ? 1 : 0; }
  // only what the feet (8 x 6 px) really reach from open ground stays open: no pockets, no slits
  const fit = (i, j) => { for (let q = 0; q < 3; q++) for (let p = 0; p < 4; p++) if (i + p >= N || j + q >= N || C[(j + q) * N + i + p]) return false; return true; }, seen = new Uint8Array(N * N), feet = new Uint8Array(N * N); let ring = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (open[j * N + i] && fit(i, j)) { seen[j * N + i] = 1; ring.push([i, j]); }
  for (let k = 0; k <= STEPS; k++) { const next = []; for (const [i, j] of ring) { for (let q = 0; q < 3; q++) for (let p = 0; p < 4; p++) feet[(j + q) * N + i + p] = 1; if (k < STEPS) for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (a >= 0 && b >= 0 && a < N && b < N && !seen[b * N + a] && fit(a, b)) { seen[b * N + a] = 1; next.push([a, b]); } } ring = next; }
  const m = M / G, B = (i, j) => { const o = (j + m) * N + i + m; return F[o] || tile(i + m, j + m) === 1 && !feet[o] ? 1 : 0; };
  const solid = []; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = kind(x0 + x, y0 + y); if (!k) continue; const rows = []; for (let b = 0; b < 4; b++) { let s = ''; for (let a = 0; a < 4; a++) { let v = 0; for (let q = 0; q < 2; q++) for (let p = 0; p < 2; p++) v += B((x * 4 + a) * 2 + p, (y * 4 + b) * 2 + q); s += v > 1 ? '#' : '.'; } rows.push(s); } const all = rows.join(''); if (k === 1 ? all.includes('.') : all.includes('#')) solid.push({ x: x0 + x, y: y0 + y, rows }); }
  return { solid };
}
