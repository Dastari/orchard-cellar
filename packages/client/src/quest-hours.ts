import { aboutRealTime, calendarAt, realTicksUntilHour, type CalendarLead } from '@orchard/sim/calendar-pace';
import { clockHoursAtCalendarTick } from '@orchard/sim/time';

const EVENING: Readonly<Record<string, number>> = { seven: 19, eight: 20, nine: 21, ten: 22, eleven: 23 };
/** What waits for the evening may wait until five in the morning. */
const MORNING = 5;
/** The goal of a quest that names an hour of the evening ("after nine in the evening") also says how long that still is in
 * real time, so one can do something else and come back. Once it is that late, the words stand alone. */
export function questGoalWords(label: string, lead: CalendarLead, tick: bigint): string {
  const named = /\bafter (seven|eight|nine|ten|eleven) in the evening\b/.exec(label), from = named === null ? undefined : EVENING[named[1]!];
  if (from === undefined) return label;
  const hour = clockHoursAtCalendarTick(calendarAt(lead, tick));
  return hour >= from || hour < MORNING ? label : `${label} (in ${aboutRealTime(Number(realTicksUntilHour(lead, tick, from)) / 1_200)})`;
}
