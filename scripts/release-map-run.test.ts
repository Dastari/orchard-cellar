import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });

/** run.sh with an `npx` that only writes down what it is asked for, and gives a report where one is wanted. */
function asked(mode: string, ...notes: string[]): string[] {
  const folder = mkdtempSync(join(tmpdir(), 'release-map-run-')), bin = join(folder, 'bin'), log = join(folder, 'asked'); folders.push(folder);
  mkdirSync(bin); mkdirSync(join(folder, 'day')); for (const note of notes) writeFileSync(join(folder, 'day', note), '{}');
  writeFileSync(join(folder, 'day/live-state.json'), '{"contentRows":[]}');
  writeFileSync(join(bin, 'npx'), `#!/usr/bin/env bash\necho "$*" >>"${log}"\nwhile (($#)); do if [[ $1 == --report ]]; then echo '{"pictures":{"stale":[]},"confirmation":"yes"}' >"$2"; fi; shift; done\n`, { mode: 0o755 });
  execFileSync('bash', [resolve(import.meta.dirname, 'release-map/run.sh'), folder, mode], { stdio: 'pipe', env: { ...process.env, PATH: `${bin}${delimiter}${process.env['PATH'] ?? ''}`, RELEASE_MAP_HEAVY: '', WORLD_REJOIN_TOKENS_FILE: '',
    RELEASE_MAP_HOST: 'http://127.0.0.1:9', RELEASE_MAP_DATABASE: 'none', RELEASE_MAP_ORIGIN: 'http://127.0.0.1:9', ORCHARD_WORLD_CHUNK_DIR: folder, WORLD_CHUNKS_TOKEN_FILE: join(folder, 'none') } });
  return readFileSync(log, 'utf8').trim().split('\n').map(line => /publish\.ts \S+\/day .*/u.test(line) ? `map${line.includes('--undo') ? ' back' : line.includes('--dry-run') ? ' dry' : ''}` : (/world-chunks-publish\.ts (\w+)/u.exec(line)?.[1] ?? /(paint)\.ts/u.exec(line)?.[1] ?? line));
}

describe('run.sh, started again', () => {
  const ground = ['install', 'paint', 'plan', 'publish', 'check', 'paint'];
  it('takes the map back and then paints, and after a stop goes on with the ground alone', () => {
    expect(asked('undo', 'published.json')).toEqual(['map back', ...ground]);
    expect(asked('undo', 'published.json', 'undone.json')).toEqual(ground);
  });
  it('does not publish a map twice', () => {
    expect(asked('live', 'published.json')).toEqual(ground);
    expect(asked('live')).toEqual(['map dry', 'paint', 'map', ...ground]);
  });
});
