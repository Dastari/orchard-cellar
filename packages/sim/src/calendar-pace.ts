import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime, DAYS_PER_SEASON } from './time.js';

/**
 * How fast the calendar runs beside the real clock. A day always has the same number of calendar ticks; a longer day is a
 * calendar that takes fewer steps. Whoever changes the pace begins a new row at the moment of the change, so the date, the
 * sun and the weather go on from where they are, and nothing that counts real ticks hears of it.
 */
export interface CalendarPace { readonly atTick: bigint; readonly calendarTick: bigint; /** Real minutes of a day. */ readonly dayMinutes: number }
/** What the calendar is ahead of the real clock: one number while a day lasts 46 minutes, as it always did, or the rows of a
 * world whose day has had another length. Every rule that needs both clocks takes this. */
export type CalendarLead = bigint | readonly CalendarPace[];

export const DAY_MINUTES = 46;
/** What the owner may choose. Never shorter than the day of before: then the calendar takes at most one step for each step of
 * the clock, and the villagers' pay, which counts them one by one, misses none. Longer, and most people never see a night. */
export const DAY_MINUTES_LIMITS = { least: 46, most: 700 } as const;
/** Whoever plays each evening at the same time wants to meet other hours of the day, and in time every season. `hour`: such a
 * day shows (nearly) the same hour every evening. `seasons`: after at most five days the same moments of the year come again. */
export function eveningsAlike(dayMinutes: number): 'hour' | 'seasons' | null {
  // Two hours of play see the whole of a shorter day.
  if (dayMinutes <= 120) return null;
  const days = 24 * 60 / dayMinutes, near = (value: number, by: number) => value >= 0.5 && Math.abs(value - Math.round(value)) < by;
  if (near(days, 0.04)) return 'hour';
  return [1, 2, 3, 4, 5].some((evenings) => near(evenings * days / (DAYS_PER_SEASON * 4), 0.01)) ? 'seasons' : null;
}

const DAY = BigInt(AUTHORITY_TICKS_PER_DAY), REAL_TICKS_PER_MINUTE = 1_200n;
const down = (value: bigint, by: bigint) => value >= 0n ? value / by : -((-value + by - 1n) / by);
const up = (value: bigint, by: bigint) => -down(-value, by);
const real = (pace: CalendarPace) => BigInt(pace.dayMinutes) * REAL_TICKS_PER_MINUTE;
const along = (pace: CalendarPace, tick: bigint) => pace.calendarTick + down((tick - pace.atTick) * DAY, real(pace));

function inForce(paces: readonly CalendarPace[], tick: bigint): CalendarPace {
  for (let at = paces.length - 1; at > 0; at -= 1) if (paces[at]!.atTick <= tick) return paces[at]!;
  return paces[0]!;
}
export function calendarAt(lead: CalendarLead, tick: bigint): bigint {
  return typeof lead === 'bigint' ? tick + lead : along(inForce(lead, tick), tick);
}
/** The first real tick at which the calendar has come so far, if the pace stays as it is now. */
export function tickAtCalendar(lead: CalendarLead, calendarTick: bigint): bigint {
  if (typeof lead === 'bigint') return calendarTick - lead;
  const pace = lead.at(-1)!; return pace.atTick + up((calendarTick - pace.calendarTick) * real(pace), DAY);
}
export const dayMinutesOf = (lead: CalendarLead): number => typeof lead === 'bigint' ? DAY_MINUTES : lead.at(-1)!.dayMinutes;
/** So many real ticks, as steps of a calendar that keeps the pace of now; at least one for any time at all. */
export const calendarTicksIn = (lead: CalendarLead, realTicks: bigint): bigint =>
  typeof lead === 'bigint' ? realTicks : up(realTicks * DAY, real(lead.at(-1)!));

/** What the calendar was ahead before anybody changed the length. With it a mark can go on to count real quarters of an hour,
 * at the same moments as before. */
export const leadBefore = (lead: CalendarLead): bigint => typeof lead === 'bigint' ? lead : lead[0]!.calendarTick - lead[0]!.atTick;

/** The calendar as if a day still lasted 46 minutes. It runs on unseen, and what should come round as often in real time as it
 * always did is counted by it: a day of the farm animals, an hour of a farmhand's wage. At 46 minutes it is the calendar. */
export const steadyCalendarAt = (lead: CalendarLead, tick: bigint): bigint => tick + leadBefore(lead);
/** How long something lasts in the words of a player: "about 45 minutes", "about 3.5 hours". */
export const aboutRealTime = (minutes: number): string => {
  if (minutes < 55) { const said = minutes < 30 ? Math.max(1, Math.round(minutes)) : Math.round(minutes / 5) * 5; return `about ${said} minute${said === 1 ? '' : 's'}`; }
  const hours = Math.round(minutes / 30) / 2; return `about ${hours} hour${hours === 1 ? '' : 's'}`;
};
/** What the calendar itself says at a moment of that other one. */
export const calendarAtSteady = (lead: CalendarLead, steadyTick: bigint): bigint => calendarAt(lead, steadyTick - leadBefore(lead));

/** Real ticks until a clock of the game next shows this hour. */
export function realTicksUntilHour(lead: CalendarLead, tick: bigint, hour: number): bigint {
  const now = calendarAt(lead, tick), at = BigInt(Math.ceil(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY)), wait = ((at - now) % DAY + DAY) % DAY;
  return tickAtCalendar(lead, now + (wait === 0n ? DAY : wait)) - tick;
}

/** Steps the calendar took by itself between two moments. A clock that somebody turned counts for nothing: whoever lives by
 * the calendar neither grows hungry nor earns by that. */
export function calendarStepsBetween(lead: CalendarLead, from: bigint, to: bigint): bigint {
  if (to <= from) return 0n;
  if (typeof lead === 'bigint') return to - from;
  let sum = 0n;
  for (const [index, pace] of lead.entries()) {
    const start = index === 0 || from > pace.atTick ? from : pace.atTick, next = lead[index + 1]?.atTick ?? to, end = next < to ? next : to;
    if (end > start) sum += along(pace, end) - along(pace, start);
  }
  return sum;
}

/** The rows after the length changes at this tick. The first change also writes down how the calendar ran before it. */
export function changedPace(lead: CalendarLead, tick: bigint, dayMinutes: number): readonly CalendarPace[] {
  const before = typeof lead === 'bigint' ? [{ atTick: 0n, calendarTick: lead, dayMinutes: DAY_MINUTES }] : lead;
  return [...before.filter(({ atTick }) => atTick !== tick), { atTick: tick, calendarTick: calendarAt(before, tick), dayMinutes }];
}

/** Real ticks between two moments in which something of the calendar was so (a growing season, a moon that is up). `before`
 * counts such calendar ticks from the beginning, as `crops.ts` does. At any other pace than that of 46 minutes a stretch that
 * begins or ends within may come out longer by the length of two calendar ticks, never longer than the whole time. */
export function realTicksWhile(lead: CalendarLead, from: bigint, to: bigint, before: (calendarTick: bigint) => bigint): bigint {
  if (to <= from) return 0n;
  if (typeof lead === 'bigint') return before(to + lead) - before(from + lead);
  let sum = 0n;
  for (const [index, pace] of lead.entries()) {
    const start = index === 0 || from > pace.atTick ? from : pace.atTick, next = lead[index + 1]?.atTick ?? to, end = next < to ? next : to;
    if (end <= start) continue;
    const grown = before(along(pace, end)) - before(along(pace, start));
    if (pace.dayMinutes === DAY_MINUTES || grown <= 0n) { sum += grown; continue; }
    const most = up((grown + 1n) * real(pace), DAY); sum += most < end - start ? most : end - start;
  }
  return sum;
}
