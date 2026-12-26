import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ClearRequest } from '../packages/world/src/content/old-land-chunks.js';
import { parseCli, run, type RunDeps } from './land-chunks-clear.js';
import { EXIT, PRODUCTION_DATABASE } from './world-chunks-publish.js';

const HOST = ['--host', 'http://127.0.0.1:3100', '--database', 'orchard-try'], ENV = { WORLD_CHUNKS_TOKEN_FILE: '/private/token' }, TOKEN = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJkZXYifQ.c2lnbmF0dXJl';
let folder: string, old: string[], asked: ClearRequest[], closed: number, stays: number, lines: string[], complaints: string[];
const answer = (removed = 0) => JSON.stringify({ lands: [{ spaceId: 7, old: old.length }], old: old.length, oldBytes: 0, unlisted: 0, confirm: old.join('') , removed });
const deps: RunDeps = {
  connect: async () => ({ lost: new Promise<never>(() => undefined), close: () => { closed += 1; }, manifest: space => space === 7n ? { revision: 3, manifestJson: '{"now":1}' } : null,
    clear: async request => { asked.push(request); if (request.confirm === '') return answer(); if (request.confirm !== old.join('')) throw new Error('old_chunks_changed'); const all = old.length; old = old.slice(0, stays); return answer(all - stays); } }),
  readToken: async () => TOKEN, refresh: async () => undefined, stdout: line => lines.push(line), stderr: line => complaints.push(line),
};
const go = (args: string[], env: Record<string, string> = {}) => run(parseCli([...args, ...HOST], { ...ENV, ...env }), deps);
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'land-chunks-')); old = ['a', 'b']; asked = []; closed = 0; stays = 0; lines = []; complaints = []; });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('land-chunks-clear', () => {
  it('plans without removing, and says which yes it would need', async () => {
    const file = join(folder, 'back.json'); writeFileSync(file, '{"before":1}'); expect(await go(['plan', '--way-back', file, '--without-way-back', '8'])).toBe(EXIT.ok);
    expect(asked).toEqual([{ wayBack: ['{"before":1}'], withoutWayBack: [8n], confirm: '' }]); expect(old).toHaveLength(2); expect(closed).toBe(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ old: 2, confirm: 'clear:ab:orchard-try' });
  });

  it('removes only with the yes to exactly this plan in this database', async () => {
    expect(await go(['remove'])).toBe(EXIT.confirm); expect(asked).toEqual([]);
    for (const yes of ['clear:ab:orchard-other', 'clear:a:orchard-try', 'ab']) expect(await go(['remove'], { LAND_CHUNKS_CLEAR_CONFIRM: yes })).toBe(EXIT.confirm);
    expect(asked.every(({ confirm }) => confirm === '')).toBe(true); expect(old).toHaveLength(2);
    expect(await go(['remove'], { LAND_CHUNKS_CLEAR_CONFIRM: 'clear:ab:orchard-try' })).toBe(EXIT.ok); expect(old).toEqual([]); expect(JSON.parse(lines.at(-1)!)).toMatchObject({ removed: 2, left: 0 });
  });

  it('fails when something old is left afterwards, and has nothing to do when there is nothing old', async () => {
    stays = 1; const yes = { LAND_CHUNKS_CLEAR_CONFIRM: 'clear:ab:orchard-try' }; expect(await go(['remove'], yes)).toBe(EXIT.failed);
    old = []; asked = []; expect(await go(['remove'], yes)).toBe(EXIT.ok); expect(asked).toHaveLength(1);
  });

  it('saves the ground that is shown, and never over a file', async () => {
    const out = join(folder, 'back.json'); expect(await go(['save', '--space', '7', '--out', out])).toBe(EXIT.ok); expect(readFileSync(out, 'utf8')).toBe('{"now":1}');
    writeFileSync(out, 'mine'); expect(await go(['save', '--space', '7', '--out', out])).not.toBe(EXIT.ok); expect(readFileSync(out, 'utf8')).toBe('mine');
    expect(await go(['save', '--space', '8', '--out', join(folder, 'none.json')])).toBe(EXIT.failed); expect(asked).toEqual([]);
  });

  it('does not take a way back it cannot read', async () => {
    expect(await go(['plan', '--way-back', join(folder, 'missing.json')])).not.toBe(EXIT.ok); expect(asked).toEqual([]);
  });

  it('refuses words it does not know, the island, secrets on the line and the game on another host', () => {
    const parse = (...args: string[]) => () => parseCli(args, ENV);
    for (const args of [['clear', ...HOST], ['plan'], ['plan', ...HOST, '--space', '7'], ['save', ...HOST, '--space', '7'], ['save', ...HOST, '--space', '7', '--out', 'here.json'], ['plan', ...HOST, '--without-way-back', '0'], ['save', ...HOST, '--space', '0', '--out', '/x'],
      ['remove', ...HOST, '--confirm', 'x'], ['plan', ...HOST, '--token', 'x'], ['plan', '--host', 'http://127.0.0.1:3100', '--database', PRODUCTION_DATABASE], ['plan', '--host', 'http://a:b@127.0.0.1', '--database', 'orchard-try']]) expect(parse(...args), args.join(' ')).toThrow();
    expect(() => parseCli(['plan', ...HOST], {})).toThrow();
  });
});
