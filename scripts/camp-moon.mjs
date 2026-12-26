/** The night camp with its moon half behind the pines, and a clean edge where the branches cut it.
 *  moonlit(L, S, { pad, glow }): `pad` is the spare edge of the painted layers, `glow` the lowest colour of the night sky. It changes only the painted layers: loose crumbs of the disc turn into sky, thin needles across the disc are taken away. */
const hex = c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16));
const grow = (M, w, h, r, on) => { const o = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let hit = false; for (let j = -r; j <= r && !hit; j++) for (let i = -r; i <= r && !hit; i++) { if (Math.abs(i) + Math.abs(j) > r + (r > 1 ? 1 : 0)) continue; const X = x + i, Y = y + j, v = X >= 0 && Y >= 0 && X < w && Y < h ? M[Y * w + X] : 0; if (v === on) hit = true; } o[y * w + x] = hit ? on : 1 - on; } return o; };
export const MOON = { desk: [418, 94, 17], hello: [418, 94, 17], upright: [157, 86, 13], flat: [203, 50, 12] };
export function moonlit(L, S, { pad: PAD, glow: low, open = 2, close = 2 }) {
  const [mx, my, r] = L.moon, R = r + 3, w = 2 * R + 1, h = w, x0 = mx - R + PAD, y0 = my - R + PAD, W = S.sky.width, trees = [S.hills, S.far, S.mid, S.near], at = (x, y) => ((y + y0) * W + x + x0) * 4;
  const disc = new Uint8Array(w * h), free = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const d = Math.hypot(x - R, y - R) < r; disc[y * w + x] = d ? 1 : 0; free[y * w + x] = d && trees.every(t => t.data[at(x, y) + 3] < 128) ? 1 : 0; }
  // open: what is left after thin pieces fall away; the rounding of the disc itself is given back at the end
  let K = grow(grow(free, w, h, open, 0), w, h, open, 1); for (let k = 0; k < K.length; k++) K[k] &= free[k];
  const seen = new Int32Array(w * h).fill(-1), size = []; for (let k = 0; k < K.length; k++) if (K[k] && seen[k] < 0) { const n = size.length, q = [k]; seen[k] = n; size.push(0); while (q.length) { const p = q.pop(); size[n]++; for (const e of [p - 1, p + 1, p - w, p + w]) if (K[e] && seen[e] < 0) { seen[e] = n; q.push(e); } } }
  const main = size.indexOf(Math.max(...size)); for (let k = 0; k < K.length; k++) K[k] = K[k] && seen[k] === main ? 1 : 0;
  const C = grow(grow(K, w, h, close, 1), w, h, close, 0); for (let k = 0; k < C.length; k++) C[k] = (C[k] || K[k]) && disc[k] ? 1 : 0;
  // the edge of the disc on the open side stays as round as the painter draws it
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; if (free[k] && !C[k]) { let sky = false; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; if (!disc[Y * w + X] && trees.every(t => t.data[at(X, Y) + 3] < 128)) sky = true; } if (sky && [k - 1, k + 1, k - w, k + w, k - w - 1, k - w + 1, k + w - 1, k + w + 1].some(e => C[e])) C[k] = 2; } }
  const glow = hex(low); let crumbs = 0, needles = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x, i = at(x, y); if (free[k] && !C[k]) { for (const c of [0, 1, 2]) S.sky.data[i + c] = glow[c]; crumbs++; } else if (C[k] && !free[k]) { for (const t of trees) t.data[i + 3] = 0; needles++; } }
  return { crumbs, needles, seen: C.reduce((a, b) => a + (b ? 1 : 0), 0) };
}
