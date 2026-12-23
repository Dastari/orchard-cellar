/**
 * Fixed test squares, 16 x 16 tiles, painted the way the game gets them (open water clear). node golden.mjs [--write]
 * The hash is over the raw px, so any change of the painter shows. `run` has no file access and works in a browser too.
 */
import { groundSquare } from './square.mjs';
/** Cells are strings of letters, one per tile, 26 x 26: five tiles round the square. */
const K = { s: 'sea', w: 'fresh', b: 'sand', B: 'dsand', g: 'grass', l: 'lush', h: 'heath', d: 'dry', f: 'forest', m: 'shroom', D: 'desert', a: 'ash', c: 'cave', e: 'dirt', p: 'path', F: 'field', S: 'shade', y: 'sunny', L: 'lawn' };
/** FNV-1a over 32 bit words, two lanes: the same everywhere, no library. */
export const fnv = d => { const u = new Uint32Array(d.buffer, d.byteOffset, d.byteLength >> 2); let a = 0x811c9dc5, b = 0x1000193; for (let i = 0; i < u.length; i++) { a = Math.imul(a ^ u[i], 0x01000193); b = Math.imul(b ^ (u[i] + i), 0x85ebca6b); } return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0'); };
export const one = ({ x0, y0, rows, quiet }) => { const at = (x, y) => K[rows[Math.min(25, Math.max(0, y - y0 + 5))][Math.min(25, Math.max(0, x - x0 + 5))]]; return groundSquare(at, x0, y0, quiet ? (x, y) => x > x0 + 3 && x < x0 + 9 && y > y0 + 3 && y < y0 + 7 : undefined); };
export const run = list => list.map(s => fnv(one(s)));
if (typeof process !== 'undefined' && import.meta.main) { const fs = await import('node:fs'), file = new URL('./data/golden.json', import.meta.url);
  if (process.argv[2] === '--write') { const { own } = await import('./world.mjs'), L = Object.fromEntries(Object.entries(K).map(([a, b]) => [b, a])), list = [['river', 410, 490], ['bay', 434, 508], ['west coast', 288, 376], ['savanna', 304, 384], ['forest', 352, 494], ['valley', 344, 478]].map(([name, x, y]) => { const V = own(x - 5, y - 5, 26, 26); return { name, x0: x, y0: y, rows: Array.from({ length: 26 }, (_, j) => Array.from({ length: 26 }, (_, i) => L[V.kind(i, j)]).join('')) }; }); list.push({ ...list[0], name: 'river with a quiet place', quiet: true }); const all = Object.values(L).map(c => L[K[c]]); list.push({ name: 'every ground', x0: 2000, y0: 3000, rows: Array.from({ length: 26 }, (_, j) => Array.from({ length: 26 }, (_, i) => all[((i >> 2) * 5 + (j >> 2) * 3) % all.length]).join('')) }); const h = run(list); fs.writeFileSync(file, JSON.stringify(list.map((s, i) => ({ ...s, hash: h[i] })), null, 1)); console.log('written', h.join(' ')); }
  else { const list = JSON.parse(fs.readFileSync(file)), h = run(list); let bad = 0; list.forEach((s, i) => { if (s.hash !== h[i]) { bad++; console.log('CHANGED', s.name, s.hash, h[i]); } }); console.log(`${list.length - bad} of ${list.length} squares as before`); process.exitCode = bad ? 1 : 0; } }
