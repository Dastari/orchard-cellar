import { calendarAt, changedPace, DAY_MINUTES_LIMITS, dayMinutesOf, eveningsAlike, type CalendarLead, type CalendarPace } from '@orchard/sim/calendar-pace';
import { SenderError, t, table } from 'spacetimedb/server';

/** How long a day has lasted since when. Empty: always 46 minutes, with the one offset in `world_environment`. Every screen
 * works out the sun from it, so it is public. The rule is in `@orchard/sim` (`calendar-pace.ts`). */
export const calendar_pace = table({ name: 'calendar_pace', public: true }, {
  atTick: t.u64().primaryKey(), calendarTick: t.i64(), dayMinutes: t.u16(),
});

interface PaceTable { iter(): Iterable<CalendarPace>; insert(row: CalendarPace): unknown; atTick: { find(tick: bigint): CalendarPace | null; update(row: CalendarPace): unknown } }
interface Reads {
  readonly calendar_pace: Pick<PaceTable, 'iter'>;
  readonly world_clock: { readonly id: { find(id: number): { readonly authorityTick: bigint } | null } };
  readonly world_environment: { readonly id: { find(id: number): { readonly calendarTick: bigint; readonly cropCalendarOffset?: bigint | undefined } | null } };
}
interface Writes extends Reads { readonly calendar_pace: PaceTable }

/** The one place that knows what the calendar is ahead of the clock. A view that asks must not read the clock: it would be
 * worked out again with every tick. */
export function calendarLead(db: Reads): CalendarLead {
  const paces = [...db.calendar_pace.iter()];
  if (paces.length > 0) return paces.sort((one, two) => one.atTick < two.atTick ? -1 : 1);
  const environment = db.world_environment.id.find(0);
  return environment === null ? 0n : environment.cropCalendarOffset ?? environment.calendarTick - (db.world_clock.id.find(0)?.authorityTick ?? 0n);
}

const nowOf = (db: Reads): bigint => db.world_clock.id.find(0)?.authorityTick ?? 0n;
function write(db: Writes, rows: readonly CalendarPace[]): void {
  for (const { atTick, calendarTick, dayMinutes } of rows) {
    const row = { atTick, calendarTick, dayMinutes }, old = db.calendar_pace.atTick.find(atTick);
    if (old === null) db.calendar_pace.insert(row);
    else if (old.calendarTick !== calendarTick || old.dayMinutes !== dayMinutes) db.calendar_pace.atTick.update(row);
  }
}

/** From now on a day lasts so many real minutes. The calendar goes on from where it stands. False: it lasts that long already. */
export function chooseDayMinutes(db: Writes, dayMinutes: number): boolean {
  if (!Number.isInteger(dayMinutes) || dayMinutes < DAY_MINUTES_LIMITS.least || dayMinutes > DAY_MINUTES_LIMITS.most) throw new SenderError('day_length_out_of_range');
  if (eveningsAlike(dayMinutes) === 'hour') throw new SenderError('day_length_same_hour_every_evening');
  const lead = calendarLead(db);
  if (dayMinutesOf(lead) === dayMinutes) return false;
  write(db, changedPace(lead, nowOf(db), dayMinutes));
  return true;
}
/** Somebody turned the clock of the world. While the day has its old length the offset alone says so, as before. */
export function turnCalendar(db: Writes, calendarTick: bigint): void {
  const lead = calendarLead(db);
  if (typeof lead !== 'bigint') write(db, [{ atTick: nowOf(db), calendarTick, dayMinutes: dayMinutesOf(lead) }]);
}
/** The calendar now. */
export const calendarNow = (db: Reads): bigint => calendarAt(calendarLead(db), nowOf(db));
