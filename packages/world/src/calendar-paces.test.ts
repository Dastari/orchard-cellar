vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { calendarAt } from '@orchard/sim/calendar-pace';
import { describe, expect, it, vi } from 'vitest';
import { calendarLead, calendarNow, chooseDayMinutes, turnCalendar } from './calendar-paces.js';

type Pace = { atTick: bigint; calendarTick: bigint; dayMinutes: number };
function world(offset: bigint | null = 354_191n) {
  const rows = new Map<bigint, Pace>(), clock = { authorityTick: 9_000_000n }; let clockRead = 0;
  const db = {
    calendar_pace: { iter: () => rows.values(), insert: (row: Pace) => { if (rows.has(row.atTick)) throw new Error('twice'); rows.set(row.atTick, row); },
      atTick: { find: (tick: bigint) => rows.get(tick) ?? null, update: (row: Pace) => { rows.set(row.atTick, row); } } },
    world_clock: { id: { find: () => { clockRead += 1; return clock; } } },
    world_environment: { id: { find: () => ({ calendarTick: 12n, ...(offset === null ? {} : { cropCalendarOffset: offset }) }) } },
  };
  return { db, rows, clock, clockRead: () => clockRead };
}
describe('the length of a day in the world', () => {
  it('is the offset of before while nobody chose one, over a long stretch, and a view need not read the clock for it', () => {
    const { db, clock, clockRead } = world();
    expect([calendarLead(db), clockRead()]).toEqual([354_191n, 0]);
    for (let step = 0; step < 5_000; step += 1) { clock.authorityTick += 12_347n; expect(calendarNow(db)).toBe(clock.authorityTick + 354_191n); }
    expect(calendarLead(world(null).db)).toBe(12n - 9_000_000n);
  });
  it('goes on from where the calendar stands, writes one row for a change, and goes back to 46', () => {
    const { db, rows, clock } = world(); let last = calendarNow(db);
    for (const minutes of [190, 450, 46, 700]) {
      expect(chooseDayMinutes(db, minutes)).toBe(true); expect(calendarNow(db)).toBe(last); expect(chooseDayMinutes(db, minutes)).toBe(false);
      clock.authorityTick += BigInt(minutes) * 1_200n; expect(calendarNow(db)).toBe(last + 55_200n); last = calendarNow(db);
    }
    expect(rows.size).toBe(5); expect(calendarAt(calendarLead(db), 77n)).toBe(77n + 354_191n);
    chooseDayMinutes(db, 190); chooseDayMinutes(db, 450); expect(rows.size).toBe(6); expect(calendarNow(db)).toBe(last);
  });
  it('refuses what is no sensible length and changes nothing', () => {
    const { db, rows } = world();
    for (const minutes of [0, 20, 45, 701, 65_535, 46.5, Number.NaN]) expect(() => chooseDayMinutes(db, minutes)).toThrow('day_length_out_of_range');
    expect(chooseDayMinutes(db, 46)).toBe(false); expect(rows.size).toBe(0);
    // Eight hours show the same hour every evening. Developer tools say so, but the world is the owner's.
    expect(chooseDayMinutes(db, 480)).toBe(true);
  });
  it('turns the clock of the world at any length and leaves the past alone; before the first change the offset does it', () => {
    const { db, rows, clock } = world(); turnCalendar(db, 5n); expect(rows.size).toBe(0);
    chooseDayMinutes(db, 190); const changed = clock.authorityTick, before = calendarNow(db); clock.authorityTick += 40_000n;
    turnCalendar(db, 700n); expect(calendarNow(db)).toBe(700n); expect(calendarAt(calendarLead(db), changed)).toBe(before);
    clock.authorityTick += 190n * 1_200n; expect(calendarNow(db)).toBe(700n + 55_200n);
  });
});
