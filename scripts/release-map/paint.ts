/**
 * Paints all ground, cliffs, forest and sea of a map with several painters side by side. Offline; a stopped run goes on where it was.
 *   npx tsx scripts/release-map/paint.ts --map map.json --content-rows rows.json --out <folder> [--shares 2] [--jobs 3]
 * The map is cut into strips of 64 rows. Each share takes the next strip that nobody has, in a folder of its own (<folder>/.share-1 and so on), because
 * two painters cannot write one list. Then the shares are put together, and one run over the whole map paints what is left and writes `pictures.json`.
 * RELEASE_MAP_HEAVY=<command> goes before every painter, for a computer that hands out turns. Exit code 0: no square is without its picture.
 */
import { spawn } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const STRIP = 64, FEW = 60;
const { values } = parseArgs({ args: process.argv.slice(2), options: { map: { type: 'string' }, 'content-rows': { type: 'string' }, out: { type: 'string' }, shares: { type: 'string', default: '2' }, jobs: { type: 'string', default: '3' } } });
if (values.map === undefined || values.out === undefined) throw new Error('--map and --out are needed');
const root = fileURLToPath(new URL('../../', import.meta.url)), out = resolve(values.out), map = resolve(values.map), rows = values['content-rows'], started = Date.now();
const say = (line: string) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(5)} s  ${line}`);
const paint = (folder: string, ...rest: string[]) => new Promise<{ code: number; last: string }>((done, fail) => {
  const command = [...(process.env['RELEASE_MAP_HEAVY'] ?? '').split(' ').filter(Boolean), process.execPath, join(root, 'node_modules/tsx/dist/cli.mjs'), join(root, 'scripts/ground-pictures/paint.ts'), '--map', map, ...(rows === undefined ? [] : ['--content-rows', resolve(rows)]), '--out', folder, '--cliffs', '--sea', '--jobs', values.jobs, ...rest];
  const child = spawn(command[0]!, command.slice(1), { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] }); let text = '';
  child.stdout.on('data', (part: Buffer) => { text += part.toString(); }); child.on('error', fail); child.on('exit', code => done({ code: code ?? 1, last: text.trim().split('\n').findLast(line => line.startsWith('{"squares')) ?? text.trim().slice(-300) }));
});
const must = async (folder: string, ...rest: string[]) => { const { code, last } = await paint(folder, ...rest); if (code !== 0) throw new Error(`the painter ended with ${code}: ${last}`); return last; };
const read = <T>(folder: string, name: string, none: T): T => existsSync(join(folder, name)) ? JSON.parse(readFileSync(join(folder, name), 'utf8')) as T : none;
/** Adds what one folder has painted to another: the pictures, the empty squares, and what the forest painter said about its edges. */
function add(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) if (name.endsWith('.png') && !existsSync(join(to, name))) linkSync(join(from, name), join(to, name));
  const painted = new Map([...read<{ key: string }[]>(to, 'painted.json', []), ...read<{ key: string }[]>(from, 'painted.json', [])].map(one => [one.key, one]));
  writeFileSync(join(to, 'painted.json'), JSON.stringify([...painted.values()])); writeFileSync(join(to, 'empty.json'), JSON.stringify([...new Set([...read<string[]>(to, 'empty.json', []), ...read<string[]>(from, 'empty.json', [])])]));
  writeFileSync(join(to, 'forest-edges.json'), JSON.stringify({ ...read(to, 'forest-edges.json', {}), ...read(from, 'forest-edges.json', {}) }));
}

mkdirSync(out, { recursive: true });
const share = (nth: number) => join(out, `.share-${nth + 1}`), shares = Array.from({ length: Number(values.shares) }, (_, nth) => nth);
for (const nth of shares) if (existsSync(share(nth))) add(share(nth), out);
const { last: list } = await paint(out, '--list'), old = Number(/"old":(\d+)/u.exec(list)?.[1] ?? NaN); if (Number.isNaN(old)) throw new Error(`the painter cannot read the map: ${list}`);
say(`${old} squares have no picture yet`);
if (old > FEW) {
  const { width, height } = JSON.parse(readFileSync(map, 'utf8')) as { width: number; height: number }, strips = Array.from({ length: Math.ceil(height / STRIP) }, (_, nth) => nth * STRIP);
  await Promise.all(shares.map(async nth => {
    add(out, share(nth));
    for (let top = strips.shift(); top !== undefined; top = strips.shift()) { const from = Date.now(), last = await must(share(nth), '--only', [0, top, width, Math.min(height, top + STRIP)].join()); say(`share ${nth + 1}, rows ${top}: ${Math.round((Date.now() - from) / 1000)} s, ${last}`); }
  }));
  for (const nth of shares) add(share(nth), out);
}
say(await must(out)); const { code, last } = await paint(out, '--list'); say(last); process.exitCode = code;
