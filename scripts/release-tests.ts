/** The test gate of the release lanes (`npm run test:release`; owner decision Ops-D1). CI has already run nearly every
 * test on the released commit, so this accepts that result and runs here only what CI cannot or does not: the nightly
 * suite, the tests that need the licensed art, and the one that notices stale generated assets.
 *
 * It accepts nothing but the `check` job of a push run on `main` for exactly the checked out commit, on a checkout,
 * Node and node_modules equal to what CI used. If GitHub cannot be reached, the gate fails: there is no silent
 * fallback. `WORLD_RELEASE_TESTS=local` runs every test here instead. */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REPOSITORY = 'Dastari/orchard-cellar';
const WORKFLOW = '.github/workflows/ci.yml';
const POLL_MS = 60_000;
const WAIT_MS = 90 * 60_000;

export interface WorkflowRun {
  readonly id: number; readonly path: string; readonly event: string; readonly head_branch: string | null;
  readonly head_sha: string; readonly run_number: number; readonly html_url: string;
  readonly head_repository: { readonly full_name: string } | null;
}
export interface WorkflowJob { readonly name: string; readonly status: string; readonly conclusion: string | null; readonly head_sha: string }
export type CiState = 'passed' | 'pending' | 'failed';

/** The CI run of the push that put `sha` on main. A pull request, tag or manual run never counts. */
export function mainRun(runs: readonly WorkflowRun[], sha: string): WorkflowRun | undefined {
  return runs
    .filter((run) => run.path === WORKFLOW && run.event === 'push' && run.head_branch === 'main'
      && run.head_sha === sha && run.head_repository?.full_name === REPOSITORY)
    .sort((left, right) => right.run_number - left.run_number)[0];
}

/** `check` needs every other job, so it alone decides. It exists only once those have finished. */
export function ciState(jobs: readonly WorkflowJob[], sha: string): CiState {
  const checks = jobs.filter((job) => job.name === 'check' && job.head_sha === sha);
  if (checks.length === 0) return 'pending';
  if (checks.length > 1) return 'failed';
  if (checks[0]!.status !== 'completed') return 'pending';
  return checks[0]!.conclusion === 'success' ? 'passed' : 'failed';
}

interface Lock { readonly packages: Readonly<Record<string, { readonly version?: string; readonly integrity?: string; readonly optional?: boolean }>> }

/** Packages whose installed copy is not the one in package-lock.json. Optional ones may be absent: they are for other platforms. */
export function installedDifferences(lock: Lock, installed: Lock): string[] {
  const names = new Set([...Object.keys(lock.packages), ...Object.keys(installed.packages)].filter((name) => name.startsWith('node_modules/') || name.includes('/node_modules/')));
  return [...names].filter((name) => {
    const wanted = lock.packages[name], present = installed.packages[name];
    if (wanted === undefined) return true;
    if (present === undefined) return wanted.optional !== true;
    return wanted.version !== present.version || wanted.integrity !== present.integrity;
  }).sort();
}

/** Changed or untracked paths of `git status --porcelain=v1 -z`, without the agents' own skill files, which no build or test reads. */
export function dirtyPaths(status: string): string[] {
  return status.split('\0').filter((entry) => entry !== '')
    .map((entry) => /^[ MADRCUT?!]{2} /u.test(entry) ? entry.slice(3) : entry)
    .filter((path) => path !== 'skills-lock.json' && !path.startsWith('.agents/'));
}

function output(command: string, args: readonly string[]): string {
  return execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60_000 }).trimEnd();
}
function readLock(path: string): Lock { return JSON.parse(readFileSync(path, 'utf8')) as Lock; }

function assertSameInputsAsCi(): string {
  const dirty = dirtyPaths(output('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all']));
  if (dirty.length > 0) throw new Error(`The checkout differs from its commit, so CI has not tested it: ${dirty.slice(0, 5).join(', ')}`);
  const node = `v${readFileSync('.nvmrc', 'utf8').trim()}`;
  if (process.version !== node) throw new Error(`CI tested with Node ${node}; this is ${process.version}`);
  const differences = installedDifferences(readLock('package-lock.json'), readLock('node_modules/.package-lock.json'));
  if (differences.length > 0) throw new Error(`node_modules differs from package-lock.json (run npm ci): ${differences.slice(0, 5).join(', ')}`);
  return output('git', ['rev-parse', 'HEAD']);
}

function readCi(sha: string): { readonly state: CiState; readonly run?: WorkflowRun } {
  const { workflow_runs: runs } = JSON.parse(output('gh', ['api', `repos/${REPOSITORY}/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=100`])) as { workflow_runs: WorkflowRun[] };
  const run = mainRun(runs, sha);
  if (run === undefined) throw new Error(`No CI run of a push to main exists for ${sha}`);
  const { jobs } = JSON.parse(output('gh', ['api', `repos/${REPOSITORY}/actions/runs/${run.id}/jobs?per_page=100`])) as { jobs: WorkflowJob[] };
  return { state: ciState(jobs, sha), run };
}

function runTests(script: string): void {
  const { status } = spawnSync('npm', script === 'test' ? ['test'] : ['run', script], { stdio: 'inherit' });
  if (status !== 0) throw new Error(`npm run ${script} failed`);
}

async function main(): Promise<void> {
  const mode = process.env['WORLD_RELEASE_TESTS'] ?? 'ci';
  if (mode === 'local') return runTests('test');
  if (mode !== 'ci') throw new Error('WORLD_RELEASE_TESTS must be ci or local');
  const sha = assertSameInputsAsCi();
  if (readCi(sha).state === 'failed') throw new Error(`CI failed on ${sha}`);
  runTests('test:release:local');
  // A release may start straight after its merge; CI of that push then finishes while the local part runs, or soon after.
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const { state, run } = readCi(sha);
    if (state === 'failed') throw new Error(`CI failed on ${sha}: ${run!.html_url}`);
    if (state === 'passed') {
      if (assertSameInputsAsCi() !== sha) throw new Error('The checkout moved to another commit during the tests');
      console.log(`Release tests accepted: commit ${sha}, CI run ${run!.id} (${run!.html_url}), and the local release suite.`);
      return;
    }
    if (Date.now() > deadline) throw new Error(`CI has not finished on ${sha}: ${run!.html_url}`);
    console.log(`Waiting for CI: ${run!.html_url}`);
    await new Promise((resolve) => { setTimeout(resolve, POLL_MS); });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
