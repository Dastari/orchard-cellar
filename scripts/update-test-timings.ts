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

export function timingsOf(files: readonly ReportFile[]): Record<string, number> {
  return Object.fromEntries(files
    .map((file) => [file.name, Math.round(((file.collectDuration ?? 0) + (file.result?.duration ?? 0)) / 100) / 10] as const)
    .filter(([, seconds]) => seconds >= 1)
    .sort(([left], [right]) => left < right ? -1 : 1));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const run = process.argv[2];
  if (run === undefined || !/^\d+$/.test(run)) throw new Error('Give the id of a finished CI run.');
  const directory = mkdtempSync(join(tmpdir(), 'orchard-test-timings-'));
  try {
    execFileSync('gh', ['run', 'download', run, '--pattern', 'vitest-blob-*', '--dir', directory], { stdio: 'inherit' });
    const files = readdirSync(directory, { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.json')).flatMap((path) => reportFiles(readFileSync(join(directory, path), 'utf8')));
    const timings = timingsOf(files);
    writeFileSync(new URL('./test-timings.json', import.meta.url), `${JSON.stringify(timings, null, 1)}\n`);
    console.log(`${files.length} files, ${Object.keys(timings).length} of a second or more.`);
  } finally {
    rmSync(directory, { recursive: true });
  }
}
