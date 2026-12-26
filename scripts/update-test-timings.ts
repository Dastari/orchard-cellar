import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Rewrites scripts/test-timings.json from the vitest reports of a CI run (kept for three days):
 * `npm run test:timings -- <run id>`. */
interface ReportFile { readonly name: string; readonly collectDuration?: number; readonly result?: { readonly duration?: number } }

/** Vitest writes its blob in the `flatted` format: a list in which every string is an index into the list. */
export function reportFiles(blob: string): ReportFile[] {
  const list = JSON.parse(blob) as unknown[];
  const seen = new Map<number, unknown>();
  const revive = (index: number): unknown => {
    const value = list[index];
    if (value === null || typeof value !== 'object') return value;
    if (seen.has(index)) return seen.get(index);
    const target: Record<string, unknown> = (Array.isArray(value) ? [] : {}) as Record<string, unknown>;
    seen.set(index, target);
    for (const [key, entry] of Object.entries(value)) target[key] = typeof entry === 'string' ? revive(Number(entry)) : entry;
    return target;
  };
  const report = revive(0) as unknown[];
  const files = report.find((part): part is ReportFile[] => Array.isArray(part) && typeof (part[0] as { filepath?: unknown } | undefined)?.filepath === 'string');
  if (files === undefined) throw new Error('This is not a vitest blob report with test files.');
  return files;
}

const duration = (file: ReportFile): number => (file.collectDuration ?? 0) + (file.result?.duration ?? 0);

/** Estimate relative runner speed from tests with enough history to time reliably.
 * A median keeps a new slow test or a single regression from rescaling its neighbours.
 * Only compare shards of the same suite. The coverage job runs separately. */
export function shardTimings(shards: readonly (readonly ReportFile[])[], previous: Readonly<Record<string, number>>): Record<string, number> {
  const ratios = shards.map(files => {
    const samples = files.flatMap(file => {
      const baseline = previous[file.name] ?? 0;
      return baseline >= 5 && duration(file) > 0 ? [duration(file) / (1000 * baseline)] : [];
    }).sort((a, b) => a - b);
    if (samples.length < 10) return 0;
    const middle = Math.floor(samples.length / 2);
    return (samples[middle]! + samples[samples.length - 1 - middle]!) / 2;
  });
  if (shards.length < 2 || ratios.includes(0)) return timingsOf(shards.flat());
  const mean = ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length;
  return Object.fromEntries(shards.flatMap((files, i) => Object.entries(timingsOf(files, mean / ratios[i]!))));
}

export function timingsOf(files: readonly ReportFile[], scale = 1): Record<string, number> {
  return Object.fromEntries(files
    .map((file) => [file.name, Math.round(duration(file) * scale / 100) / 10] as const)
    .filter(([, seconds]) => seconds >= 1));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const run = process.argv[2];
  if (run === undefined || !/^\d+$/.test(run)) throw new Error('Give the id of a finished CI run.');
  const directory = mkdtempSync(join(tmpdir(), 'orchard-test-timings-'));
  try {
    execFileSync('gh', ['run', 'download', run, '--pattern', 'vitest-blob-*', '--dir', directory], { stdio: 'inherit' });
    const target = new URL('./test-timings.json', import.meta.url);
    const previous = JSON.parse(readFileSync(target, 'utf8')) as Record<string, number>;
    const shards: ReportFile[][] = [], separate: ReportFile[] = [];
    for (const path of readdirSync(directory, { recursive: true, encoding: 'utf8' }).sort()) {
      if (!path.endsWith('.json')) continue;
      const files = reportFiles(readFileSync(join(directory, path), 'utf8'));
      if (/^vitest-blob-\d+[/\\]/u.test(path)) shards.push(files);
      else separate.push(...files);
    }
    const entries = Object.entries({ ...shardTimings(shards, previous), ...timingsOf(separate) });
    const timings = Object.fromEntries(entries.sort(([left], [right]) => left < right ? -1 : 1));
    writeFileSync(target, `${JSON.stringify(timings, null, 1)}\n`);
    console.log(`${shards.flat().length + separate.length} files, ${Object.keys(timings).length} of a second or more.`);
  } finally {
    rmSync(directory, { recursive: true });
  }
}
