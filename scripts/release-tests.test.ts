import { describe, expect, it } from 'vitest';
import { allowanceReset, allowanceWait, ciState, dirtyPaths, installedDifferences, mainRun, type WorkflowJob, type WorkflowRun } from './release-tests.js';

const sha = 'a'.repeat(40);
const run = (changes: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id: 1, path: '.github/workflows/ci.yml', event: 'push', head_branch: 'main', head_sha: sha, run_number: 5,
  html_url: 'https://example.invalid/1', head_repository: { full_name: 'Dastari/orchard-cellar' }, ...changes });
const job = (changes: Partial<WorkflowJob> = {}): WorkflowJob => ({ name: 'check', status: 'completed', conclusion: 'success', head_sha: sha, ...changes });

describe('release tests', () => {
  it('accepts only the CI run of a push to main for this commit', () => {
    expect(mainRun([run()], sha)?.id).toBe(1);
    expect(mainRun([run(), run({ id: 2, run_number: 6 })], sha)?.id).toBe(2);
    for (const other of [
      { event: 'pull_request' }, { event: 'workflow_dispatch' }, { head_branch: 'feat/x' }, { head_branch: null },
      { head_sha: 'b'.repeat(40) }, { path: '.github/workflows/nightly.yml' },
      { head_repository: { full_name: 'someone/orchard-cellar' } }, { head_repository: null },
    ]) expect(mainRun([run(other)], sha), JSON.stringify(other)).toBeUndefined();
  });

  it('passes only on one finished, successful `check` job', () => {
    expect(ciState([job(), job({ name: 'static', conclusion: 'failure' })], sha)).toBe('passed');
    expect(ciState([job({ name: 'static' })], sha)).toBe('pending');
    expect(ciState([job({ status: 'in_progress', conclusion: null })], sha)).toBe('pending');
    expect(ciState([job({ head_sha: 'b'.repeat(40) })], sha)).toBe('pending');
    for (const conclusion of ['failure', 'cancelled', 'skipped', 'neutral', null]) expect(ciState([job({ conclusion })], sha)).toBe('failed');
    expect(ciState([job(), job()], sha)).toBe('failed');
  });

  it('waits only for a used-up allowance, until the reset GitHub names', () => {
    const answer = (status: string, headers: readonly string[], body = '{"message":"no"}'): string => [`HTTP/2.0 ${status}`, ...headers, '', body].join('\r\n');
    const used = ['X-Ratelimit-Limit: 5000', 'X-Ratelimit-Remaining: 0', 'X-Ratelimit-Reset: 1798243383'];
    expect(allowanceReset(answer('403 Forbidden', used))).toBe(1_798_243_383_000);
    expect(allowanceReset(answer('429 Too Many Requests', used).replaceAll('\r', ''))).toBe(1_798_243_383_000);
    for (const other of [
      '', answer('401 Unauthorized', used), answer('404 Not Found', used), answer('500 Internal Server Error', used), answer('200 OK', used),
      answer('403 Forbidden', ['X-Ratelimit-Remaining: 12', 'X-Ratelimit-Reset: 1798243383']), answer('403 Forbidden', ['X-Ratelimit-Remaining: 0']),
      answer('403 Forbidden', ['Retry-After: 60'], used.join('\r\n')),
    ]) expect(allowanceReset(other), other).toBeUndefined();
  });

  it('never waits past the deadline, and never asks again within a minute', () => {
    const now = 1_000_000_000, minute = 60_000;
    expect(allowanceWait(now + 10 * minute, now, now + 90 * minute)).toBe(10 * minute + 5_000);
    expect(allowanceWait(now - 5 * minute, now, now + 90 * minute)).toBe(minute);
    expect(allowanceWait(now + 10 * minute, now, now + 10 * minute)).toBeUndefined();
    expect(allowanceWait(now - minute, now, now + minute - 1)).toBeUndefined();
  });

  it('names every installed package that is not the locked one', () => {
    const lock = { packages: { '': {}, 'packages/sim': { version: '2.0.0' }, 'node_modules/a': { version: '1.0.0', integrity: 'x' },
      'node_modules/mac': { version: '1.0.0', optional: true }, 'node_modules/a/node_modules/b': { version: '1.0.0' } } };
    const installed = { packages: { 'packages/sim': { version: '1.0.0' }, 'node_modules/a': { version: '1.0.0', integrity: 'x' }, 'node_modules/a/node_modules/b': { version: '1.0.0' } } };
    expect(installedDifferences(lock, installed)).toEqual([]);
    expect(installedDifferences(lock, { packages: { 'node_modules/a': { version: '1.0.0', integrity: 'y' }, 'node_modules/c': {} } }))
      .toEqual(['node_modules/a', 'node_modules/a/node_modules/b', 'node_modules/c']);
  });

  it('refuses any changed or new file but the agents\' own skills', () => {
    expect(dirtyPaths('')).toEqual([]);
    expect(dirtyPaths(' M skills-lock.json\0?? .agents/skills/x/SKILL.md\0')).toEqual([]);
    expect(dirtyPaths(' M packages/sim/src/a.ts\0?? scripts/new.ts\0R  b.ts\0old.ts\0')).toEqual(['packages/sim/src/a.ts', 'scripts/new.ts', 'b.ts', 'old.ts']);
  });
});
