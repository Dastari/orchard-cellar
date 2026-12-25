import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { bootstrapContentRows } from '../packages/sim/src/index.js';
import { GONE_ON_PURPOSE, lostRows } from './content-gone-on-purpose.js';

const ours = bootstrapContentRows(), names = new Set(ours.map(({ id }) => id)), going = [...GONE_ON_PURPOSE.keys()], folder = mkdtempSync(join(tmpdir(), 'orchard-gone-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe('definitions that go on purpose', () => {
  it('are gone from this checkout, each with a reason, and nothing here names them', () => {
    const rows = ours.map(({ json }) => json).join('\n');
    for (const [id, why] of GONE_ON_PURPOSE) { expect(names.has(id), id).toBe(false); expect(rows.includes(`"${id}"`), id).toBe(false); expect(why.length, id).toBeGreaterThan(20); }
  });
  it('are the only ones that are not missed', () => {
    const world = [...ours, ...going.map((id) => ({ id })), { id: 'item:forgotten' }];
    expect(lostRows(world, names).map(({ id }) => id)).toEqual(['item:forgotten']);
  });
  it('let a rehearsal start without them, and stop it at every other one', () => {
    const state = join(folder, 'state.json'), rows = join(folder, 'rows.json'), out = join(folder, 'out');
    writeFileSync(rows, '{}');
    const start = (more: readonly string[]) => {
      writeFileSync(state, JSON.stringify({ mapRow: { revision: 7, contentHash: 'map' }, contentHead: { revision: '3' }, contentRows: [...ours, ...more.map((id) => ({ id, kind: id.split(':')[0], json: '{}' }))] }));
      return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/release-map/start.ts', out, '--state', state, '--rows', rows], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' });
    };
    const fine = start(going);
    expect(fine.stderr).toBe(''); expect(fine.status).toBe(0);
    expect(fine.stdout).toContain(`left out on purpose: ${going.join(', ')}`);
    const written = JSON.parse(readFileSync(join(out, 'live-state.json'), 'utf8')) as { contentRows: { id: string }[]; contentHead: { revision: string } };
    expect(written.contentRows.map(({ id }) => id)).toEqual(ours.map(({ id }) => id)); expect(written.contentHead.revision).toBe('4');
    const stopped = start([...going, 'item:forgotten']);
    expect(stopped.status).not.toBe(0); expect(stopped.stderr).toContain('1 content rows that this checkout does not have, such as item:forgotten');
  }, 60_000);
});
