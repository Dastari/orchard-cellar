import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WorldTimers } from './world-timers.js';

/** The console of the module kit over the timers of the host, as both behave in a world: the host closes what a failed
 * call left open, the console keeps the name. */
function host() {
  const spans = new Set<number>(), names = new Map<string, number>(), measured: string[] = []; let last = 0;
  const out = {
    time(label = 'default') { if (names.has(label)) return; last += 1; spans.add(last); names.set(label, last); },
    timeEnd(label = 'default') {
      const span = names.get(label); if (span === undefined) return;
      if (!spans.delete(span)) throw new Error('The provided console timer does not exist');
      names.delete(label); measured.push(label);
    },
  };
  /** One reducer, called by the host. */
  const call = (action: () => unknown): boolean => { try { action(); return true; } catch { return false; } finally { spans.clear(); } };
  return { out, call, measured };
}

describe('the timers of the world', () => {
  it('stop a world for good when a step fails in between, without the guard', () => {
    const { out, call } = host(); let fails = true;
    const step = () => { out.time('step'); if (fails) throw new Error('once'); out.timeEnd('step'); };
    expect(call(step)).toBe(false); fails = false;
    expect([call(step), call(step), call(step)]).toEqual([false, false, false]);
  });
  it('are closed by the step that fails, so that the next one goes on and is measured again', () => {
    const { out, call, measured } = host(), timers = new WorldTimers(() => out); let fails = true;
    const step = timers.closing(() => { timers.time('step'); timers.time('stage'); if (fails) throw new Error('once'); timers.timeEnd('stage'); timers.timeEnd('step'); });
    expect(() => step()).toThrow('once'); expect(call(step)).toBe(false);
    fails = false; measured.length = 0;
    expect([call(step), call(step)]).toEqual([true, true]);
    expect(measured).toEqual(['stage', 'step', 'stage', 'step']);
  });
  it('do not fail the call when the host ended the last one in the middle, where nothing can close them', () => {
    const { out, call } = host(), timers = new WorldTimers(() => out);
    call(() => { timers.time('step'); });
    expect(call(() => { timers.time('step'); timers.timeEnd('step'); })).toBe(true);
  });
  it('are the only ones the module uses, and the step is wrapped in them', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), chunks = readFileSync(new URL('./content/chunk-authority-dispatch.ts', import.meta.url), 'utf8');
    for (const text of [source, chunks]) expect(text).not.toMatch(/console\.time(End)?\(/u);
    const step = source.slice(source.indexOf('export const stepWorld = spacetimedb.reducer('));
    expect(step.slice(0, 250)).toContain('worldTimers.closing((ctx) => {');
  });
});
