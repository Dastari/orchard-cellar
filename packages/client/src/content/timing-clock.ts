import { calendarAt, type CalendarLead, type CalendarPace } from '@orchard/sim/calendar-pace';

/** Calendar offsets change seasons, never elapsed processing or job time. */
export interface TimingClockSnapshot {
  readonly clock: { readonly authorityTick: bigint } | null;
  readonly environment: {
    readonly cropCalendarOffset?: bigint;
    readonly calendarTick: bigint;
    /** How long a day has lasted since when, once somebody changed it. */
    readonly paces?: readonly CalendarPace[];
  } | null;
}

export function cropCalendarOffsetForSnapshot(snapshot: TimingClockSnapshot): CalendarLead {
  const paces = snapshot.environment?.paces;
  if (paces !== undefined && paces.length > 0) return paces;
  const authorityTick = snapshot.clock?.authorityTick ?? 0n;
  return snapshot.environment?.cropCalendarOffset
    ?? (snapshot.environment?.calendarTick ?? authorityTick) - authorityTick;
}

export function calendarTickForSnapshot(snapshot: TimingClockSnapshot): bigint {
  return calendarAt(cropCalendarOffsetForSnapshot(snapshot), snapshot.clock?.authorityTick ?? 0n);
}

/** Explicit domains prevent a calendar adjustment from completing a job. */
export function snapshotTimingClocks(snapshot: TimingClockSnapshot): {
  readonly authorityTick: bigint;
  readonly calendarTick: bigint;
  readonly lead: CalendarLead;
} {
  return {
    authorityTick: snapshot.clock?.authorityTick ?? 0n,
    calendarTick: calendarTickForSnapshot(snapshot),
    lead: cropCalendarOffsetForSnapshot(snapshot),
  };
}
