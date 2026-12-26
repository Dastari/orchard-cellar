import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../../ops/orchard-runtime/bin/world-archive.sh', import.meta.url));
const NAME = 'spacetime-data.tar.zst';

/** Small stand-ins for the world data: never the real folder, never a real backup. */
describe('the archive of the world data', () => {
  let root: string, world: string, backup: string, archive: string;
  const run = (args: readonly string[], env: Record<string, string> = {}): SpawnSyncReturns<string> =>
    spawnSync('bash', [script, ...args], { encoding: 'utf8', env: { ...process.env, TMPDIR: root, ...env } });
  const shell = (command: string): void => {
    const done = spawnSync('bash', ['-euo', 'pipefail', '-c', command], { cwd: root, encoding: 'utf8' });
    expect(done.status, done.stderr).toBe(0);
  };
  const record = (name: string): void => {
    const digest = createHash('sha256').update(readFileSync(join(backup, name))).digest('hex');
    writeFileSync(join(backup, 'SHA256SUMS'), `${digest}  ${name}\n`);
    writeFileSync(join(backup, 'MANIFEST'), 'database=orchard-cellar-world\n');
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'orchard-world-archive-test-'));
    world = join(root, '.spacetime-data'); backup = join(root, 'backup'); archive = join(backup, NAME);
    mkdirSync(join(world, 'program-bytes', 'ab'), { recursive: true }); mkdirSync(join(world, 'empty')); mkdirSync(backup);
    writeFileSync(join(world, 'log'), randomBytes(200_000));
    writeFileSync(join(world, 'a name with spaces'), 'rows');
    writeFileSync(join(world, 'program-bytes', 'ab', 'module'), 'bytes');
    linkSync(join(world, 'log'), join(world, 'log-again'));
  });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  it('packs, unpacks and compares, and what comes out is the same world', () => {
    const packed = run(['pack', root, '.spacetime-data', archive]);
    expect(packed.status, packed.stderr).toBe(0);
    expect(readdirSync(backup)).toEqual([NAME]);
    expect(statSync(archive).mode & 0o777).toBe(0o600);
    record(NAME);
    const found = run(['locate', backup]);
    expect(found.status, found.stderr).toBe(0); expect(found.stdout.trim()).toBe(archive);
    expect(run(['guard', archive]).status).toBe(0);
    mkdirSync(join(root, 'restored')); shell(`tar -C restored -xf "${archive}"`);
    shell('diff -r .spacetime-data restored/.spacetime-data');
    expect(readdirSync(root).filter((name) => name.startsWith('orchard-world-archive.')), 'nothing is left lying about').toEqual([]);
  });

  it.each([
    ['a changed byte of the same length and time', () => {
      const file = join(world, 'log'), was = statSync(file), bytes = readFileSync(file); bytes[1000] = bytes[1000]! ^ 1;
      writeFileSync(file, bytes); utimesSync(file, was.atime, was.mtime);
    }],
    ['a file that the archive lacks', () => { const at = statSync(world); writeFileSync(join(world, 'new'), ''); utimesSync(world, at.atime, at.mtime); }],
    ['a file that the original lacks', () => { rmSync(join(world, 'a name with spaces')); }],
    ['an archive cut short', () => { truncateSync(archive, 100_000); }],
    ['an archive with a damaged byte', () => { const bytes = readFileSync(archive); bytes[90_000] = bytes[90_000]! ^ 255; writeFileSync(archive, bytes); }],
    ['an empty archive', () => { truncateSync(archive, 0); }],
  ])('does not take for equal: %s', (_what, harm) => {
    expect(run(['pack', root, '.spacetime-data', archive]).status).toBe(0);
    expect(run(['compare', root, '.spacetime-data', archive]).status).toBe(0);
    harm();
    const compared = run(['compare', root, '.spacetime-data', archive]);
    expect(compared.status).toBe(65); expect(compared.stderr).toContain('does not match its original');
  });

  it('gives no archive its name when the comparison fails', () => {
    // A zstd that loses a byte on the way back: packing looks fine, only the comparison can tell.
    const tools = join(root, 'tools'); mkdirSync(tools);
    const zstd = spawnSync('bash', ['-c', 'command -v zstd'], { encoding: 'utf8' }).stdout.trim();
    writeFileSync(join(tools, 'zstd'), `#!/bin/bash\nif [[ " $* " = *" -dc "* ]]; then "${zstd}" "$@" | sed 's/rows/rowz/'; else exec "${zstd}" "$@"; fi\n`, { mode: 0o755 });
    const packed = run(['pack', root, '.spacetime-data', archive], { PATH: `${tools}:${process.env['PATH']}` });
    expect(packed.status).toBe(65); expect(packed.stderr).toContain('is not a backup');
    expect(existsSync(archive)).toBe(false);
    expect(run(['locate', backup]).status, 'the leftover is not taken for a backup').toBe(66);
  });

  it('refuses links in the world data and never writes over an archive', () => {
    symlinkSync('/etc/hostname', join(world, 'link'));
    const linked = run(['pack', root, '.spacetime-data', archive]);
    expect(linked.status).toBe(65); expect(linked.stderr).toContain('link or special file'); expect(readdirSync(backup)).toEqual([]);
    rmSync(join(world, 'link')); writeFileSync(archive, 'older');
    expect(run(['pack', root, '.spacetime-data', archive]).status).toBe(73);
    expect(readFileSync(archive, 'utf8')).toBe('older');
  });

  it('still finds and guards the gzip archives of earlier backups', () => {
    shell('tar --hard-dereference -czf backup/spacetime-data.tar.gz .spacetime-data'); record('spacetime-data.tar.gz');
    const found = run(['locate', backup]);
    expect(found.stdout.trim()).toBe(join(backup, 'spacetime-data.tar.gz'));
    expect(run(['guard', found.stdout.trim()]).status).toBe(0);
    writeFileSync(archive, 'second');
    expect(run(['locate', backup]).stderr).toContain('two world archives');
  });

  it('refuses a wrong checksum, and an archive with a link, a way out or no end', () => {
    expect(run(['pack', root, '.spacetime-data', archive]).status).toBe(0); record(NAME);
    writeFileSync(join(backup, 'SHA256SUMS'), `${'0'.repeat(64)}  ${NAME}\n`);
    expect(run(['locate', backup]).status).toBe(65);
    const bad = join(root, 'bad.tar.zst');
    shell('ln -s /etc/hostname link; tar -cf - link | zstd -q -o bad.tar.zst'); expect(run(['guard', bad]).status).toBe(65);
    shell("rm bad.tar.zst; tar -P --transform 's,^log,../log,' -C .spacetime-data -cf - log | zstd -q -o bad.tar.zst"); expect(run(['guard', bad]).status).toBe(65);
    truncateSync(archive, 100_000); expect(run(['guard', archive]).status).toBe(65);
  });
});
