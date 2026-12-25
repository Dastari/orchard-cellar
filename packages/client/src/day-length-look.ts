import { AUTHORITY_TICKS_PER_DAY } from '@orchard/sim';
import type { UiDayLook } from '../../ui/src/kit/components/developer.js';
import { calendarAt, type CalendarLead, type CalendarPace } from '@orchard/sim/calendar-pace';

interface Clocks { readonly authorityTick: bigint; readonly calendarTick: bigint; /** What the calendar of the world is ahead. */ readonly lead: CalendarLead }
const HOUR = BigInt(AUTHORITY_TICKS_PER_DAY / 24);

/**
 * How a day of another length would look, on this screen only: a calendar beside the one of the world that moves the sun,
 * the moon, the lamps and the lit windows. Crops, shops, people, weather and the world itself never ask it, nothing of it is
 * sent, and nothing is kept: a reload ends it.
 */
export class DayLengthLook {
  private look: { readonly pace: CalendarPace; readonly lead: CalendarLead } | null = null;
  get minutes(): number | null { return this.look?.pace.dayMinutes ?? null; }
  /** The calendar tick the sky is drawn with. An administrator who turns the clock of the world turns this one along. */
  skyTick({ authorityTick, calendarTick, lead }: Clocks): bigint {
    if (this.look === null) return calendarTick;
    const turned = typeof lead === 'bigint' && typeof this.look.lead === 'bigint' ? lead - this.look.lead : 0n;
    return calendarAt([this.look.pace], authorityTick) + turned;
  }
  /** The sun goes on from where it stands on this screen, only faster or slower. */
  begin(clocks: Clocks, dayMinutes: number): void { this.from(clocks, this.skyTick(clocks), dayMinutes); }
  /** Whoever wants to see the evening need not wait three hours for it. */
  later(clocks: Clocks, hours: number): void {
    if (this.look !== null) this.from(clocks, this.skyTick(clocks) + BigInt(hours) * HOUR, this.look.pace.dayMinutes);
  }
  end(): void { this.look = null; }
  /** What Developer tools ask for, and the words that tell it. */
  show(clocks: Clocks, asked: Exclude<UiDayLook, { readonly everybody: number }>): string {
    if (asked === null) this.end();
    else if ('minutes' in asked) this.begin(clocks, asked.minutes);
    else this.later(clocks, asked.hoursLater);
    return this.minutes === null ? 'The look is over. You see the day of the world again' : `Only a look, on your screen: a day of ${this.minutes} minutes`;
  }
  private from({ authorityTick, lead }: Clocks, sky: bigint, dayMinutes: number): void {
    this.look = { pace: { atTick: authorityTick, calendarTick: sky, dayMinutes }, lead };
  }
}
