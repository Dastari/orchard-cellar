import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error Plain programs of the trial, without types.
import { report, ticksOf } from './watching-cost-report.mjs';
// @ts-expect-error Plain programs of the trial, without types.
import { openSignIn, timedTick, timedWatching } from './watching-cost-timers.mjs';

const source = (name: string): string => readFileSync(new URL(`../packages/world/src/${name}`, import.meta.url), 'utf8');
describe('the trial of what watching costs', () => {
  it('still finds every seam of the module', () => {
    const owner = 'a'.repeat(64);
    expect(timedWatching(source('watching.ts'))).toContain("timed('watching.look', watch.look)");
    expect(timedTick(source('index.ts'), owner)).toContain('export const watchingTrial');
    expect(openSignIn(source('auth-policy.ts'), owner)).toContain(owner);
  });
  it('adds up the looks of a tick and takes the timers off', () => {
    const log = Array.from({ length: 50 }, (_, tick) => [
      ['Timing span "watching.empty": 1µs'], ['watching.people 2'], ['Timing span "watching.covers": 21µs'], ['Timing span "watching.look": 11µs'], ['Timing span "watching.look": 31µs'], ['Timing span "step_world.tick": 4ms'],
    ].map(([message]) => ({ ts: tick * 50_000, message }))).flat();
    const told = (report as (...given: unknown[]) => { watching: { p50: number }; oneLook: number; watchers: number; wholeTick: { p50: number } })((ticksOf as (lines: unknown) => unknown)(log), 2, 0, 1e9);
    expect(told.watching.p50).toBeCloseTo(.06, 6); expect(told.oneLook).toBeCloseTo(.02, 6); expect(told.watchers).toBe(2); expect(told.wholeTick.p50).toBe(4);
  });
});
