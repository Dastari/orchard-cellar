import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('checks the world build log without ripgrep and fails closed on scan errors', () => {
  const bin = mkdtempSync(join(tmpdir(), 'orchard-checked-build-'));
  try {
    const stub = (name: string, body: string) =>
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    stub('rg', 'exit 127');
    stub('spacetime', 'echo "$DIAGNOSTIC" >&2; exit "$BUILD_STATUS"');
    const build = (message: string, status = 0) =>
      spawnSync('bash', ['scripts/spacetime-build-checked.sh'], {
        cwd: new URL('..', import.meta.url), encoding: 'utf8',
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, DIAGNOSTIC: message, BUILD_STATUS: String(status) },
      });
    expect(build('Build succeeded').status).toBe(0);
    expect(build('Command failed', 23).status).toBe(23);
    for (const message of ['Error: Uncaught exception', 'Error: Errors occurred:', 'could not extract schema', 'Build failed']) {
      const result = build(message);
      expect(result.status, message).toBe(1);
      expect(result.stderr).toContain('fatal build diagnostic');
    }
    stub('grep', 'exit 2');
    expect(build('Build succeeded').status).toBe(1);
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});
