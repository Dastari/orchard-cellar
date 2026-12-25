import { AUTHORITY_TICKS_PER_DAY } from './time.js';

/**
 * How fast the calendar runs beside the real clock. A day always has the same number of calendar ticks; a longer day is a
 * calendar that takes fewer steps. Whoever changes the pace begins a new row at the moment of the change, so the date, the
 * sun and the weather go on from where they are, and nothing that counts real ticks hears of it.
 */
export interface CalendarPace { readonly atTick: bigint; readonly calendarTick: bigint; /** Real minutes of a day. */ readonly dayMinutes: number }

const DAY = BigInt(AUTHORITY_TICKS_PER_DAY), REAL_TICKS_PER_MINUTE = 1_200n;
const down = (value: bigint, by: bigint) => value >= 0n ? value / by : -((-value + by - 1n) / by);
const real = (pace: CalendarPace) => BigInt(pace.dayMinutes) * REAL_TICKS_PER_MINUTE;

const inForce = (paces: readonly CalendarPace[], tick: bigint) => paces.findLast(({ atTick }) => atTick <= tick) ?? paces[0]!;
export function calendarAt(paces: readonly CalendarPace[], tick: bigint): bigint {
  const pace = inForce(paces, tick); return pace.calendarTick + down((tick - pace.atTick) * DAY, real(pace));
}
/** The first real tick at which the calendar has come so far, if the pace stays as it is now. */
export function tickAtCalendar(paces: readonly CalendarPace[], calendarTick: bigint): bigint {
  const pace = paces.at(-1)!; return pace.atTick - down(-(calendarTick - pace.calendarTick) * real(pace), DAY);
}
export const changedPace = (paces: readonly CalendarPace[], tick: bigint, dayMinutes: number): readonly CalendarPace[] =>
  [...paces, { atTick: tick, calendarTick: calendarAt(paces, tick), dayMinutes }];

/** Real ticks between two moments in which something of the calendar was so (a growing season, a moon that is up). `before`
 * counts such calendar ticks from the beginning, as `crops.ts` does. */
export function realTicksWhile(paces: readonly CalendarPace[], from: bigint, to: bigint, before: (calendarTick: bigint) => bigint): bigint {
  let sum = 0n;
  for (const [index, pace] of paces.entries()) {
    const start = index === 0 || from > pace.atTick ? from : pace.atTick, next = paces[index + 1]?.atTick ?? to, end = next < to ? next : to;
    if (end <= start) continue;
    const at = (tick: bigint) => before(pace.calendarTick + down((tick - pace.atTick) * DAY, real(pace)));
    const grown = down((at(end) - at(start)) * real(pace) + DAY / 2n, DAY); sum += grown < end - start ? grown : end - start;
  }
  return sum;
}
