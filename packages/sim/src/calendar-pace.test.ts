import { expect, it } from 'vitest';
import { calendarAt, changedPace, realTicksWhile, tickAtCalendar, type CalendarPace } from './calendar-pace.js';
import { celestialLightingAtTick } from './celestial-lighting.js';
import { cropSeasonalGrowthBetween, moonIsUpAt } from './crops.js';
import { AUTHORITY_TICKS_PER_DAY } from './time.js';
import { weatherVisualState } from './weather.js';

const DAY = BigInt(AUTHORITY_TICKS_PER_DAY), begun: readonly CalendarPace[] = [{ atTick: 0n, calendarTick: 1_234_567n, dayMinutes: 46 }];
const season = (tick: bigint) => cropSeasonalGrowthBetween(0n, tick), moon = (tick: bigint) => cropSeasonalGrowthBetween(0n, tick, true, true);

it('is the calendar of today at 46 minutes, to the tick', () => {
  for (const tick of [0n, 1n, 999n, 55_200n, 7_654_321n]) expect(calendarAt(begun, tick)).toBe(tick + 1_234_567n);
  for (const [from, to] of [[0n, 18_000n], [400_000n, 700_000n], [1_000n, 9_000_000n]] as const) {
    expect(realTicksWhile(begun, from, to, season)).toBe(season(to + 1_234_567n) - season(from + 1_234_567n));
    expect(realTicksWhile(begun, from, to, moon)).toBe(moon(to + 1_234_567n) - moon(from + 1_234_567n));
  }
});
it('makes a day exactly as long as it says', () => {
  for (const minutes of [46, 200, 450, 480]) {
    const one = [{ atTick: 5n, calendarTick: 77n, dayMinutes: minutes }];
    expect(calendarAt(one, 5n + BigInt(minutes) * 1_200n) - 77n).toBe(DAY);
    expect(tickAtCalendar(one, 77n + DAY)).toBe(5n + BigInt(minutes) * 1_200n);
  }
});
it('changes back and forth without a jump: calendar, sun, wind and rain go on, and never run back', () => {
  let paces = begun, tick = 500_000n;
  for (const minutes of [200, 450, 46, 200, 30, 450]) {
    const before = calendarAt(paces, tick); paces = changedPace(paces, tick, minutes);
    expect(calendarAt(paces, tick)).toBe(before);
    expect(celestialLightingAtTick(calendarAt(paces, tick))).toEqual(celestialLightingAtTick(before));
    expect(weatherVisualState('auto_short', calendarAt(paces, tick))).toEqual(weatherVisualState('auto_short', before));
    let last = before; for (let ahead = 1n; ahead <= 4_000n; ahead += 1n) { const now = calendarAt(paces, tick + ahead); expect(now - last >= 0n && now - last <= 2n).toBe(true); last = now; }
    tick += 123_457n;
  }
  // What was before the change stays as it was: nothing that grew is counted anew.
  expect(calendarAt(paces, 400_000n)).toBe(calendarAt(begun, 400_000n));
});
it('counts real time for what grows, also across changes, as if every tick had been looked at', () => {
  const paces = changedPace(changedPace(begun, 60_000n, 200), 150_000n, 450);
  for (const [from, to] of [[0n, 40_000n], [30_000n, 130_000n], [100_000n, 420_000n]] as const) for (const [before, so] of [
    [moon, moonIsUpAt], [season, (calendar: bigint) => calendar % (DAY * 12n) < DAY * 9n],
  ] as const) {
    let counted = 0n; for (let tick = from; tick < to; tick += 1n) if (so(calendarAt(paces, tick))) counted += 1n;
    const away = realTicksWhile(paces, from, to, before) - counted;
    expect(away >= -30n && away <= 30n, `${from}-${to}: ${away}`).toBe(true);
  }
});
