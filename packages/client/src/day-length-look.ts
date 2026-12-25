import { AUTHORITY_TICKS_PER_DAY } from '@orchard/sim';
import { calendarAt, type CalendarPace } from '../../sim/src/calendar-pace.js';

interface Clocks { readonly authorityTick: bigint; readonly calendarTick: bigint }
const HOUR = BigInt(AUTHORITY_TICKS_PER_DAY / 24);

/**
 * How a day of another length would look, on this screen only: a calendar beside the one of the world that moves the sun,
 * the moon, the lamps and the lit windows. Crops, shops, people, weather and the world itself never ask it, nothing of it is
 * sent, and nothing is kept: a reload ends it.
 */
export class DayLengthLook {
  private look: { readonly pace: CalendarPace; readonly offset: bigint } | null = null;
  get minutes(): number | null { return this.look?.pace.dayMinutes ?? null; }
  /** The calendar tick the sky is drawn with. An administrator who turns the clock of the world turns this one along. */
  skyTick({ authorityTick, calendarTick }: Clocks): bigint {
    return this.look === null ? calendarTick : calendarAt([this.look.pace], authorityTick) + calendarTick - authorityTick - this.look.offset;
  }
  /** The sun goes on from where it stands on this screen, only faster or slower. */
  begin(clocks: Clocks, dayMinutes: number): void { this.from(clocks, this.skyTick(clocks), dayMinutes); }
  /** Whoever wants to see the evening need not wait three hours for it. */
  later(clocks: Clocks, hours: number): void {
    if (this.look !== null) this.from(clocks, this.skyTick(clocks) + BigInt(hours) * HOUR, this.look.pace.dayMinutes);
  }
  end(): void { this.look = null; }
  private from({ authorityTick, calendarTick }: Clocks, sky: bigint, dayMinutes: number): void {
    this.look = { pace: { atTick: authorityTick, calendarTick: sky, dayMinutes }, offset: calendarTick - authorityTick };
  }
}
