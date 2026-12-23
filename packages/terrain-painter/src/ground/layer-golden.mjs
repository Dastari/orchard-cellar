/**
 * Fixed squares for layer-square.mjs, made from places alone, so nothing has to be stored but their hashes. node layer-golden.mjs [--write]
 * Between them they show every ground both ways round, every path and every water. `run` has no file access and works in a browser too.
 */
import { layerSquare, GROUND_NAMES as G, WATER_NAMES as WN, PATH_NAMES as PN } from './layer-square.mjs'; import { hash, noise2 } from './fields.mjs'; import { fnv } from './golden.mjs';
const n = (x, y, z, s) => noise2(x * 32, y * 32, z * 32, s), pond = (x, y, a, b, r) => ((x - a) / r) ** 2 + ((y - b) / r) ** 2 < 1, m = (v, k) => ((v % k) + k) % k, patch = (L, k, r = 9) => (x, y) => L[m((x >> k) + (y >> k) * r, L.length)];
const BOARDS = PN.filter(k => k.endsWith('.boards'));
export const SQUARES = [
  { name: 'every ground', x0: 1000, y0: 2000, ground: patch(G, 1, 8) },
  { name: 'every ground, the usual order broken', x0: 1040, y0: 2000, ground: patch(G, 1, 8), over: (x, y) => Math.floor(hash(x >> 1, y >> 1, 9) * 3) - 1 },
  { name: 'every path', x0: 1000, y0: 2048, ground: (x, y) => ['grass', 'snow', 'lawn', 'desert', 'ice'][m(x >> 3, 5)], path: patch(PN.filter(k => !k.endsWith('.boards')), 1, 8) },
  { name: 'every water', x0: 1000, y0: 2096, ground: (x, y) => ['grass', 'beach', 'snow', 'darkice', 'ash', 'peat'][m((x >> 2) + (y >> 3), 6)], water: (x, y) => m(x, 5) < 4 && m(y, 5) < 4 && !(m(x, 5) === 3 && m(y, 5) === 0) ? WN[m(Math.floor(x / 5) + Math.floor(y / 5) * 4, WN.length)] : null },
  { name: 'a town square', x0: 400, y0: 480, ground: (x, y) => n(x, y, 6, 3) > .55 ? 'lawn' : 'grass', path: (x, y) => pond(x, y, 409, 488, 6.4) ? 'green.cobble' : y === 488 || y === 489 ? 'green.cobble' : x === 409 ? 'green.dirt' : null },
  { name: 'a frozen lake', x0: 700, y0: 700, ground: (x, y) => pond(x, y, 709, 709, 4) ? 'darkice' : pond(x, y, 709, 709, 5.5) ? 'thinice' : pond(x, y, 708, 709, 8) ? 'ice' : 'snow', water: (x, y) => pond(x, y, 709, 709, 2.4) ? 'hole' : null, path: (x, y) => x === 702 ? 'snow.trodden' : null },
  { name: 'river, sea and something laid on top', x0: 300, y0: 380, ground: (x, y) => x > 310 ? 'beach' : 'grass', water: (x, y) => x > 312 + (y >> 2) % 2 ? 'sea' : y > 386 && y < 389 ? 'fresh' : null, quiet: (x, y) => x > 301 && x < 306 && y > 381 && y < 385 },
  { name: 'lava runs into the sea', x0: 520, y0: 260, ground: (x, y) => x > 528 && x < 534 && y < 269 ? 'lavarock' : x > 530 ? 'snow' : 'blacksand', water: (x, y) => x > 529 && x < 533 && y < 268 ? 'lava' : y > 266 + (x >> 2) % 2 ? 'sea' : null },
  { name: 'boards of every land, over land and water', x0: 640, y0: 320, ground: (x, y) => ['grass', 'peat', 'snow', 'desert'][m(x >> 2, 4)], water: (x, y) => y > 323 && y < 327 || x > 650 && y > 330 ? x > 648 ? 'sea' : 'bog' : null,
    path: (x, y) => m(x, 6) < 2 && y < 330 || y === 328 || y === 329 || x > 647 && x < 653 && y > 330 || x === 644 && y > 332 ? BOARDS[m(Math.floor((x - 640) / 2) + (y > 327 ? 2 : 0), BOARDS.length)] : x === 641 && y > 330 ? 'green.cobble' : null },
];
export const run = list => list.map(s => fnv(layerSquare(s, s.x0, s.y0)));
if (typeof process !== 'undefined' && import.meta.main) { const fs = await import('node:fs'), file = new URL('./data/layer-golden.json', import.meta.url), h = run(SQUARES), now = Object.fromEntries(SQUARES.map((s, i) => [s.name, h[i]]));
  if (process.argv[2] === '--write') { fs.writeFileSync(file, JSON.stringify(now, null, 1)); console.log('written', h.join(' ')); } else { const old = JSON.parse(fs.readFileSync(file)); let bad = 0; for (const [k, v] of Object.entries(now)) if (old[k] !== v) { bad++; console.log('CHANGED', k, old[k], v); } console.log(`${SQUARES.length - bad} of ${SQUARES.length} squares as before`); process.exitCode = bad ? 1 : 0; } }
