/** Days of the world in minutes, on a COPY. Read README.md beside this file first. */
import { execFile, execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { patchPeople, patchWorld } from './patch.js';
import { summary, type Count, type Tables } from './summary.js';

const root = resolve(import.meta.dirname, '../..');
const { positionals: [what = ''], values } = parseArgs({ allowPositionals: true, options: {
  server: { type: 'string' }, database: { type: 'string' }, out: { type: 'string' }, minutes: { type: 'string', default: '200' }, days: { type: 'string', default: '36' },
  stride: { type: 'string', default: '4' }, batch: { type: 'string', default: '600' }, counts: { type: 'string', default: '12' }, before: { type: 'string' }, config: { type: 'string' }, 'this-is-a-copy': { type: 'boolean', default: false },
} });
const need = (name: 'server' | 'database' | 'out'): string => { const value = values[name]; if (value === undefined) throw new Error(`--${name} is missing`); return value; };
const whole = (name: 'minutes' | 'days' | 'stride' | 'batch' | 'counts', least: number, most: number): number => {
  const value = Number(values[name]); if (!Number.isInteger(value) || value < least || value > most) throw new Error(`--${name} must be ${least} to ${most}`); return value;
};
const server = need('server'), database = need('database'), url = new URL(server);
// Never the world of the players: it answers on port 3000, and nothing here goes to another computer.
if (!['127.0.0.1', 'localhost'].includes(url.hostname) || ['', '80', '443', '3000'].includes(url.port)) throw new Error('Only a server of your own on this computer, and never port 3000.');

const config = values.config === undefined ? [] : ['--config-path', values.config], later = promisify(execFile);
const spacetime = (...args: string[]): string => execFileSync('spacetime', [...config, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const call = (name: string, ...args: (string | number)[]): void => { spacetime('call', '--no-config', '-s', server, database, name, ...args.map(value => JSON.stringify(value))); };
const question = (query: string): string[] => ['sql', '--no-config', '--format', 'json', '-s', server, database, query];
const sql = (query: string): readonly Record<string, unknown>[] => rowsOf(JSON.parse(spacetime(...question(query))));
/** The client prints either rows as objects or a schema with rows as lists. */
function rowsOf(answer: unknown): readonly Record<string, unknown>[] {
  const first = Array.isArray(answer) ? answer[0] as { rows?: unknown[]; schema?: { elements: { name: { some?: string } }[] } } | undefined : undefined;
  if (first?.rows === undefined) return (answer ?? []) as Record<string, unknown>[];
  const names = first.schema?.elements.map(({ name }) => name.some ?? '') ?? [];
  return first.rows.map(row => Array.isArray(row) ? Object.fromEntries(row.map((value, index) => [names[index] ?? String(index), value])) : row as Record<string, unknown>);
}
/** How many rows each table has. Only the numbers. The server takes one question at a time, so eight are on their way together. */
async function tables(): Promise<Tables> {
  const { sections } = JSON.parse(spacetime('describe', '--no-config', '--json', '-s', server, database)) as { sections: { Tables?: { source_name: string }[] }[] };
  const names = sections.flatMap(({ Tables: some }) => some ?? []).map(({ source_name: name }) => name).filter(name => name !== 'rehearsal_report').sort(), counted: Record<string, number> = {};
  if (names.length === 0) throw new Error('No table found: is the database yours?');
  const open = [...names], one = async (): Promise<void> => {
    for (let name = open.pop(); name !== undefined; name = open.pop()) counted[name] = Number(Object.values(rowsOf(JSON.parse((await later('spacetime', [...config, ...question(`SELECT COUNT(*) AS n FROM ${name}`)], { maxBuffer: 1 << 24 })).stdout))[0]!)[0]);
  };
  await Promise.all(Array.from({ length: 8 }, one)); return Object.fromEntries(names.map(name => [name, counted[name]!]));
}
function publish(stride: number): void {
  const owner = /[0-9a-f]{64}/u.exec(spacetime('login', 'show'))?.[0]; if (owner === undefined) throw new Error('spacetime is not signed in on this computer');
  const work = mkdtempSync(join(tmpdir(), 'orchard-long-days-'));
  try {
    mkdirSync(join(work, 'packages')); cpSync(join(root, 'packages/world'), join(work, 'packages/world'), { recursive: true, filter: from => !from.endsWith('.test.ts') && !from.endsWith('node_modules') && !from.endsWith('/dist') });
    for (const name of readdirSync(join(root, 'packages'))) if (name !== 'world') symlinkSync(join(root, 'packages', name), join(work, 'packages', name));
    symlinkSync(join(root, 'node_modules'), join(work, 'node_modules')); for (const name of ['tsconfig.json', 'tsconfig.base.json']) if (existsSync(join(root, name))) cpSync(join(root, name), join(work, name));
    const index = join(work, 'packages/world/src/index.ts');
    writeFileSync(index, patchWorld(readFileSync(index, 'utf8'), readFileSync(join(import.meta.dirname, 'levers.txt'), 'utf8'), owner));
    for (const [file, change] of Object.entries(patchPeople)) writeFileSync(join(work, file), change(readFileSync(join(root, file), 'utf8'), stride));
    // Without `--delete-data`: should the tables of the copy not fit this checkout, it stops here.
    spacetime('publish', database, '--no-config', '--server', server, '--module-path', join(work, 'packages/world'), '--delete-data=never', '--yes=remote,migrate,break-clients');
  } finally { rmSync(work, { recursive: true, force: true }); }
}
function count(id: string): Count {
  call('rehearsal_count', id); return JSON.parse(String(sql(`SELECT json FROM rehearsal_report WHERE id = '${id}'`)[0]!['json'])) as Count;
}

if (what === 'tables') writeFileSync(need('out'), `${JSON.stringify(await tables(), null, 2)}\n`);
else if (what === 'days') {
  if (!values['this-is-a-copy']) throw new Error('This changes the world for good. Say --this-is-a-copy when it is one.');
  const out = need('out'), minutes = whole('minutes', 46, 700), days = whole('days', 1, 400), stride = whole('stride', 1, 20), counts = whole('counts', 1, 24), batch = whole('batch', 1, 100_000);
  if (20 % stride !== 0) throw new Error('--stride must be 1, 2, 4, 5, 10 or 20, or the world misses its seconds');
  mkdirSync(out, { recursive: true }); const before = values.before === undefined ? await tables() : JSON.parse(readFileSync(values.before, 'utf8')) as Tables;
  publish(stride); call('rehearsal_hold'); const log = join(out, 'counts.jsonl'); writeFileSync(log, '');
  const all: Count[] = [], keep = (id: string): void => { const one = count(id); all.push(one); appendFileSync(log, `${JSON.stringify(one)}\n`); };
  keep('start'); call('rehearsal_length', minutes);
  const steps = Math.round(days * minutes * 1_200 / stride), each = Math.round(steps / days / counts), began = Date.now(); let done = 0;
  for (let at = 1; done < steps; at += 1) {
    const until = Math.min(steps, at * each); while (done < until) { const now = Math.min(batch, until - done); call('rehearsal_turn', now, stride); done += now; }
    keep(`at-${String(at).padStart(5, '0')}`);
    if (at % counts === 0 || done === steps) console.log(`day ${Math.round(at / counts)} of ${days}; ${((Date.now() - began) / 60_000).toFixed(1)} min gone, about ${((Date.now() - began) / 60_000 * (steps / done - 1)).toFixed(0)} to go`);
  }
  const after = await tables(); writeFileSync(join(out, 'tables.json'), `${JSON.stringify({ before, after }, null, 2)}\n`);
  const text = summary(all, before, after, { minutes, days, stride, realMinutes: (Date.now() - began) / 60_000 }); writeFileSync(join(out, 'result.md'), text); console.log(text);
} else { console.error('Say `tables` or `days`. See scripts/long-days/README.md.'); process.exitCode = 64; }
