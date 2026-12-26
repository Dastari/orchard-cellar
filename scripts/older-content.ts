/**
 * Does the code of this checkout read the content of the last release? In a release the new module lives with the old content until the new content is
 * published. If it cannot read it, the world stands still, and takes no new content either: a publication reads what is there first.
 *
 *   tsx scripts/older-content.ts [commit] [--back]      without a commit: origin/main, which is what is live
 *
 * `--back` also asks the other way: whether the module of that commit would read the content of this checkout. That is only said, never a fault: it tells
 * what a way back needs. Files of the repository only; no world and no rows of players.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as here from '../packages/sim/src/index.js';

type Sim = Pick<typeof here, 'bootstrapContentRows' | 'buildContentRegistry'>;
export interface Fault { readonly id: string; readonly code: string; readonly message: string }
/** What of these rows this code cannot read. Each time the first fault of a definition; mended, the next one may come. */
export function unread(sim: Pick<Sim, 'buildContentRegistry'>, rows: ReturnType<Sim['bootstrapContentRows']>): readonly Fault[] {
  const { report } = sim.buildContentRegistry(rows); if (report.valid) return [];
  return report.errors.map(({ definitionId, code, message }) => ({ id: definitionId ?? '?', code, message }));
}

const byKind = (list: readonly Fault[]): ReadonlyMap<string, readonly Fault[]> => { const all = new Map<string, Fault[]>(); for (const fault of list) { const kind = fault.id.split(':')[0]!; all.set(kind, [...all.get(kind) ?? [], fault]); } return all; };
const root = resolve(import.meta.dirname, '..');
/** The rules and the content of another commit, each file as it was there. */
async function simOf(commit: string, folder: string): Promise<Sim> {
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const read = git('grep', '-hoE', "assets/[A-Za-z0-9_./-]+\\.json' with", commit, '--', 'packages/sim/src').split('\n').filter(line => line !== '').map(line => `packages/${line.replace(/' with$/u, '')}`);
  const there = new Set(git('ls-tree', '-r', '--name-only', commit, '--', 'packages/assets').split('\n')), files = [...new Set(read)].filter(file => there.has(file));
  const archive = execFileSync('git', ['archive', commit, '--', 'packages/sim', 'tsconfig.base.json', ...files], { cwd: root, maxBuffer: 1024 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', folder], { input: archive }); symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'));
  return await import(pathToFileURL(join(folder, 'packages/sim/src/index.ts')).href) as Sim;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), commit = args.find(arg => !arg.startsWith('--')) ?? 'origin/main', folder = mkdtempSync(join(tmpdir(), 'orchard-older-content-'));
  try {
    const older = await simOf(commit, folder), rows = older.bootstrapContentRows(), faults = unread(here, rows), kinds = new Set(rows.map(({ kind }) => kind));
    const said = (list: readonly Fault[]): void => { for (const [kind, some] of byKind(list)) { for (const { id, code, message } of some.slice(0, 5)) console.log(`  ${id}: ${code}: ${message}`); if (some.length > 5) console.log(`  … and ${some.length - 5} more of ${kind}`); } };
    console.log(faults.length === 0 ? `This code reads the content of ${commit}: ${rows.length} definitions of ${kinds.size} kinds.` : `This code does NOT read the content of ${commit}. With this module the world would stand still:`);
    said(faults); if (faults.length > 0) process.exitCode = 1;
    if (args.includes('--back')) {
      const back = unread(older, here.bootstrapContentRows());
      console.log(back.length === 0 ? `And ${commit} reads the content of this checkout.` : `${commit} does not read the content of this checkout (${back.length} faults), so its module needs its own content back first:`); said(back);
    }
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
