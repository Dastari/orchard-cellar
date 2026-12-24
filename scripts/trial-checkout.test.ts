import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..'), work = mkdtempSync(join(tmpdir(), 'orchard-trial-checkout-'));
const copy = (what: string, cwd: string) => execFileSync('bash', ['-c', 'set -euo pipefail; source "$root/scripts/trial-checkout.sh"; trial_checkout "$1"', 'bash', what], { cwd, env: { ...process.env, root, deps: join(root, 'node_modules') }, stdio: 'pipe' });
const shells = readdirSync(import.meta.dirname).filter(name => name.endsWith('.sh') && name !== 'trial-checkout.sh').map(name => ({ name, text: readFileSync(join(import.meta.dirname, name), 'utf8') }));
/** A trial that can play several checks names the usual one. */
const chosen = (text: string): string => text.replaceAll('$check', /^check=[$]\{\w+:-([\w-]+)\}$/mu.exec(text)?.[1] ?? '$check');
const trials = shells.filter(({ text }) => text.includes('trial_checkout '));

describe('what a throwaway world is built from', () => {
  // Four thousand files: seconds on a quiet computer, more on a busy one.
  beforeAll(() => { copy('checkout', work); }, 60_000);
  afterAll(() => { rmSync(work, { recursive: true, force: true }); });

  it('has every package there is', () => {
    const packages = readdirSync(join(root, 'packages')).filter(name => existsSync(join(root, 'packages', name, 'package.json')));
    expect(readdirSync(join(work, 'node_modules/@orchard')).sort()).toEqual(packages.sort());
    for (const name of packages) expect(existsSync(join(work, 'node_modules/@orchard', name, 'package.json')), name).toBe(true);
    expect(existsSync(join(work, 'packages/assets/characters'))).toBe(false);
  });
  it('is made by no trial on its own', () => {
    expect(trials.length).toBeGreaterThanOrEqual(9);
    for (const { name, text } of shells) expect(text, name).not.toMatch(/mkdir [^\n]*node_modules\/@orchard/u);
  });
  it('holds everything that the trials and the module import', async () => {
    const played = trials.flatMap(({ name, text }) => { const found = [...chosen(text).matchAll(/cli[.]mjs "?(scripts\/[\w-]+[.]ts)"? "[$]port"/gu)].map(([, file]) => file!); expect(found, name).not.toEqual([]); return found; });
    const { errors } = await build({ absWorkingDir: work, entryPoints: [...new Set(played), 'packages/world/src/index.ts'], bundle: true, write: false, outdir: 'out', platform: 'node', format: 'esm', external: ['spacetime:*'], logLevel: 'silent' });
    expect(errors).toEqual([]);
  });
  it('is never made on top of a checkout', () => { expect(() => copy('HEAD', root)).toThrow('trial_checkout_needs_its_own_directory'); });
});
