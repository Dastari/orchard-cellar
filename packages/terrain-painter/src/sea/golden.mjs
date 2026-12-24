/**
 * Fixed test squares of the painted sea. node golden.mjs [--write]
 * The hash is over the raw px, so any change of the painter shows. `run` has no file access and works in a browser too.
 */
import { NAMES, seaSquare } from './square.mjs';
import { seaFields } from './fields.mjs';
const SIZE = 80, hash = d => { let a = 0x811c9dc5, b = 0x1000193; for (let i = 0; i < d.length; i++) { a = Math.imul(a ^ d[i], 0x01000193); b = Math.imul(b ^ (d[i] + i), 0x85ebca6b); } return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0'); };
/** An island in the middle: sand in the south, grass down to the water elsewhere, and a river that runs out to the west. */
const land = (x, y) => (x - 40) * (x - 40) + (y - 40) * (y - 40) * 2 < 210 + (x * 7 + y * 3) % 40, kind = (x, y) => !land(x, y) ? 'sea' : y > 38 && y < 42 && x < 40 ? 'fresh' : y > 45 ? 'sand' : 'grass';
export const one = ({ x0, y0, climate, own, cliff }) => { const at = i => [i % SIZE, Math.floor(i / SIZE)], F = seaFields({ w: SIZE, h: SIZE, wet: i => !land(...at(i)), sand: i => kind(...at(i)) === 'sand', climate: i => climate === 'all' ? NAMES[Math.floor(at(i)[0] / 6) % NAMES.length] : climate ?? null }), P = seaSquare({ x0, y0, kind, depth: F.depth, sand: F.sand, climate: F.climate, ...(own ? { own: () => true } : {}), ...(cliff ? { wall: (x, y) => cliff === 'stamps' ? land(x, y - 2) : land(x, y) && y < 46 } : {}) }); return [P.data, P.shore, P.foam].map(hash).join(''); };
export const run = list => list.map(one);
if (typeof process !== 'undefined' && import.meta.main) { const fs = await import('node:fs'), file = new URL('./golden.json', import.meta.url);
  if (process.argv[2] === '--write') { const list = [{ name: 'beach in the south', x0: 32, y0: 48 }, { name: 'mouth of the river', x0: 16, y0: 32 }, { name: 'rock in the north', x0: 32, y0: 16 }, { name: 'deep sea', x0: 160, y0: 96 }, { name: 'five climates that meet', x0: 32, y0: 48, climate: 'all' }, { name: 'shore along the tiles', x0: 48, y0: 32, climate: 'volcanic', own: true }, { name: 'cliff over the water', x0: 32, y0: 16, cliff: true }, { name: 'cliff of stamps in the water', x0: 32, y0: 48, climate: 'volcanic', own: true, cliff: 'stamps' }]; run(list).forEach((h, i) => { list[i].hash = h; }); fs.writeFileSync(file, JSON.stringify(list, null, 1) + '\n'); console.log(`${list.length} squares written`); }
  else { const list = JSON.parse(fs.readFileSync(file)), h = run(list); let bad = 0; list.forEach((s, i) => { if (s.hash !== h[i]) { bad++; console.log('CHANGED', s.name, s.hash, h[i]); } }); console.log(`${list.length - bad} of ${list.length} squares as before`); process.exitCode = bad ? 1 : 0; } }
