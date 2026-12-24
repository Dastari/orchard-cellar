/**
 * Fixed test squares of the wall painter. node golden.mjs [--write]
 * The hash is over picture and list, so any change of a px or of a cell shows. `run` needs no file and works in a browser and in a test of the game too: feed it data/golden.json.
 */
import { wallSquare, squareKey, fnv } from './square.mjs';
/** One stored square: rows of heights and of rocks (letters), 44 x 60 tiles, the square's top left at tile (14, 20) of them. */
export const input = ({ x0, y0, rows, rock, rocks, stairs, sand, falls, ways }) => { const at = (G, x, y) => G[Math.max(0, Math.min(59, y - y0 + 20))][Math.max(0, Math.min(43, x - x0 + 14))], kind = (x, y) => rocks[at(rock, x, y)]; return { x0, y0, stairs, kind, ...(falls ? { falls } : {}), ...(ways ? { ways } : {}), level: (x, y) => parseInt(at(rows, x, y), 16), soil: sand ? (x, y) => at(rows, x, y) === '0' ? 'sand' : 'grass' : null, ground: sand ? (X, Y) => at(rows, X >> 5, Y >> 5) === '0' ? [238, 214, 160 + (X & 7)] : [60, 148, 68 + (Y & 7)] : null }; };
export const print = q => fnv(q.data) + fnv(q.cells.flatMap(c => [c.x, c.y, c.level, c.foot ?? -1, c.at, ...(c.frames ? [c.frames] : []), c.layer.length, c.layer.charCodeAt(0), c.layer.charCodeAt(2)]));
export const run = list => list.map(s => ({ key: squareKey(input(s)), hash: print(wallSquare(input(s))) }));
if (typeof process !== 'undefined' && import.meta.main) {
  const fs = await import('node:fs'), file = new URL('./data/golden.json', import.meta.url);
  // nothing the painter reaches may use a function that browsers round in their own way
  const seen = new Set(), todo = [new URL('./square.mjs', import.meta.url).href]; let bad = 0; while (todo.length) { const u = todo.pop(); if (seen.has(u)) continue; seen.add(u); const t = fs.readFileSync(new URL(u), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''); const m = t.match(/Math\.(?!abs|floor|ceil|round|min|max|sqrt|imul|sign|trunc|PI)\w+|\*\*|Date\b|performance|localeCompare/g); if (m) { bad++; console.log('NOT ALLOWED in', u.split('/').pop(), [...new Set(m)].join(' ')); } for (const [, f] of t.matchAll(/from '([^']+)'/g)) todo.push(new URL(f, u).href); }
  console.log('files of the painter:', [...seen].map(u => u.split('/').pop()).sort().join(', '));
  if (process.argv[2] === '--write') {
    const { height, MAP } = await import('./mapview.mjs'), { pnoise } = await import('./core.mjs'), G = f => Array.from({ length: 60 }, (_, j) => Array.from({ length: 44 }, (_, i) => f(i - 14, j - 20)).join('')), list = [], hex = v => Math.max(0, Math.min(15, Math.floor(v))).toString(16);
    const add = (name, x0, y0, level, rock, rocks, more = {}) => list.push({ name, x0, y0, rows: G((x, y) => hex(level(x, y))), rock: G(rock), rocks, stairs: [], ...more }), isle = (name, x0, y0, k) => add(name, x0, y0, (x, y) => height(x + x0, y + y0), () => 'a', { a: k }, { stairs: MAP.transitions.filter(t => t.lowerTileX > x0 - 14 && t.lowerTileX < x0 + 30 && t.lowerTileY > y0 - 20 && t.lowerTileY < y0 + 40).map(t => ({ level: t.contourLevel, x: t.lowerTileX, y: t.lowerTileY })) });
    isle('green hill with stairs', 472, 407, 'layers'); isle('green hill, north side', 456, 391, 'layers'); isle('the same hill as tower rock', 472, 407, 'forest');
    const wild = (x, y) => pnoise((x + 50) / 7, (y + 50) / 7, 4096, 5) * pnoise((x + 50) / 2.5, (y + 50) / 2.5, 4096, 6) * 10; add('wild ground, single tiles and holes', 1000, 2000, wild, () => 'a', { a: 'mountain' });
    const cone = (x, y) => 11 - Math.sqrt((x - 8) * (x - 8) + (y - 12) * (y - 12)) * .9; add('high mountain, eleven steps', 640, 640, cone, () => 'a', { a: 'mountain' });
    add('one tall wall', 300, 900, (x, y) => (y < 14 && x > 2 && x < 13 ? 7 : x > 10 && y < 18 ? 2 : 0), () => 'a', { a: 'desert' }, { sand: true });
    add('all rocks beside each other', 2000, 100, (x, y) => ((y + 40) % 7 < 4 ? 1 + ((x + 30) >> 4) % 2 : 0), (x, y) => 'abcdefgh'[((x + 40) >> 2) % 8], { a: 'layers', b: 'mountain', c: 'forest', d: 'desert', e: 'basalt', f: 'sea', g: 'cave', h: 'crag' }, { sand: true });
    add('snow, swamp, jungle, mushrooms', 2600, 140, (x, y) => ((y + 40) % 9 < 5 ? 1 + ((x + 30) >> 4) % 3 : 0), (x, y) => 'abcd'[((x + 40) >> 2) % 4], { a: 'snow', b: 'swamp', c: 'jungle', d: 'mushroom' });
    add('two falls, one over two steps', 720, 480, (x, y) => (y < 6 ? 3 : y < 14 ? 1 : 0), () => 'a', { a: 'layers' }, { falls: [{ x: 723, y: 485, w: 2, from: 3, to: 1 }, { x: 726, y: 493, w: 3, from: 1, to: 0 }] });
    add('walls of three to eight steps', 300, 1300, (x, y) => (y < 14 + ((x + 14) >> 2) % 3 ? 3 + ((x + 14) >> 2) % 6 : 0), (x, y) => 'abcdef'[((x + 14) >> 3) % 6], { a: 'layers', b: 'forest', c: 'sea', d: 'snow', e: 'jungle', f: 'basalt' }, { sand: true });
    add('the three wild rocks, low and high', 2200, 700, (x, y) => (y < 3 ? 6 : y < 9 ? 5 : y < 12 ? 1 : 0), (x, y) => 'abc'[((x + 40) >> 3) % 3], { a: 'hither', b: 'clamour', c: 'yonder' });
    // one tile wide over three steps, two tiles wide over one: where the way is cut in, the hill lies lower
    const cut = (x, y) => (x === 4 && y > 9 && y < 12 ? 13 - y : y < 12 ? 4 : y < 15 ? 1 : 0); add('thin ramps', 1200, 800, cut, () => 'a', { a: 'mountain' }, { stairs: [...[2, 3, 4].map(l => ({ level: l, x: 1204, y: 814 - l, look: 'ramp' })), ...[0, 1].map(i => ({ level: 1, x: 1210 + i, y: 815, look: 'ramp' }))] });
    add('a way along the wall', 1500, 800, (x, y) => (y > 14 ? 0 : y > 11 ? (x < 2 ? 1 : x < 8 ? 2 : 3) : y > 8 ? (x < 6 ? 5 : 4) : 6), () => 'a', { a: 'desert' }, { ways: [{ kind: 'side', x: 1502, y: 814, deep: 3, level: 1, dir: 1, long: 4 }, { kind: 'side', x: 1508, y: 814, deep: 3, level: 2, dir: 1, long: 4, plain: true }, { kind: 'side', x: 1506, y: 811, deep: 3, level: 4, dir: -1, long: 4 }] });
    add('flat', 10, 10, () => 3, () => 'a', { a: 'layers' }); const r = run(list); fs.writeFileSync(file, JSON.stringify(list.map((s, i) => ({ ...s, ...r[i] })), null, 1)); console.log('written\n' + r.map((q, i) => `${list[i].name}: ${q.key} ${q.hash}`).join('\n'));
  } else { const list = JSON.parse(fs.readFileSync(file, 'utf8')), r = run(list); list.forEach((s, i) => { if (s.hash !== r[i].hash || s.key !== r[i].key) { bad++; console.log('CHANGED', s.name, s.hash, r[i].hash); } }); console.log(`${list.length} squares, ${bad} problems`); }
  process.exitCode = bad ? 1 : 0;
}
