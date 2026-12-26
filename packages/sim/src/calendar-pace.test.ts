import { expect, it } from 'vitest';
import { aboutRealTime, calendarAt, calendarAtSteady, calendarStepsBetween, changedPace, dayMinutesOf, eveningsAlike, leadBefore, steadyCalendarAt, realTicksWhile, tickAtCalendar, type CalendarLead } from './calendar-pace.js';
import { celestialLightingAtTick } from './celestial-lighting.js';
import { cropDefinition, cropGrowingTimeBetween, cropGrowthAt, cropSeasonalGrowthBetween, moonIsUpAt, realTicksUntilMoonlit, ticksUntilMoonlit } from './crops.js';
import { objectEnvironmentIntervals } from './object-lifecycle-environment.js';
import { nextFruitTick, type FruitHarvest } from './orchard-harvest.js';
import { nextSeasonTick, seasonAtCalendarTick } from './season-ticks.js';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON } from './time.js';
import { rainForWeatherMode, weatherVisualState } from './weather.js';

const DAY = BigInt(AUTHORITY_TICKS_PER_DAY), SEASON = DAY * BigInt(DAYS_PER_SEASON), LEAD = 1_234_567n;
/** The same 46 minutes, once as the one number of before and once as rows. */
const rows: CalendarLead = [{ atTick: 0n, calendarTick: LEAD, dayMinutes: 46 }];

it('is the calendar of before to the tick while nobody changed the length, over a hundred years of the game', () => {
  const definition = cropDefinition('parsnip') ?? cropDefinition('turnip')!, fruit = { item: 'item:apple', quantity: 6, cooldownTicks: 18_000, seasons: ['spring'] } as unknown as FruitHarvest;
  const tree = { kind: 'apple', tileX: 0, tileY: 0, depleted: false, health: 5, growthStage: 3, fruitReadyAtTick: 0n };
  for (let tick = 0n; tick < DAY * 1_200n; tick += 1_234_511n) {
    for (const lead of [LEAD, rows]) {
      expect(calendarAt(lead, tick)).toBe(tick + LEAD); expect(tickAtCalendar(lead, tick + LEAD)).toBe(tick);
      for (const [open, night] of [[false, false], [true, false], [false, true], [true, true]] as const) for (const long of [1n, 17_999n, 999_999n]) {
        expect(cropGrowingTimeBetween(lead, tick, tick + long, open, night)).toBe(cropSeasonalGrowthBetween(tick + LEAD, tick + long + LEAD, open, night));
      }
      expect(realTicksUntilMoonlit(lead, tick, 9_999n)).toBe(ticksUntilMoonlit(tick + LEAD, 9_999n));
      expect(nextFruitTick(tree, fruit, tick, lead)).toBe(seasonAtCalendarTick(tick + LEAD) === 'spring' ? null : nextSeasonTick(['spring'], tick + LEAD) - LEAD);
    }
    expect(cropGrowthAt(definition, 5n, tick, tick, tick + 9_000n, true, false, rows)).toEqual(cropGrowthAt(definition, 5n, tick, tick, tick + 9_000n, true, false, LEAD));
  }
});
it('makes a day exactly as long as it says', () => {
  for (const minutes of [20, 46, 190, 200, 450, 720]) {
    const one = [{ atTick: 5n, calendarTick: 77n, dayMinutes: minutes }];
    expect(calendarAt(one, 5n + BigInt(minutes) * 1_200n) - 77n).toBe(DAY);
    expect(tickAtCalendar(one, 77n + DAY)).toBe(5n + BigInt(minutes) * 1_200n);
    for (const ahead of [1n, 2n, 777n, 40_001n]) {
      const tick = tickAtCalendar(one, 77n + ahead);
      expect(calendarAt(one, tick) >= 77n + ahead && calendarAt(one, tick - 1n) < 77n + ahead).toBe(true);
    }
  }
});
it('changes back and forth without a jump, also at midnight, as a season begins and twice in one day', () => {
  // Just before, at and just after the first moment of a day (six o'clock), midnight and the first moment of summer.
  for (const moment of [DAY * 28n, DAY * 28n + DAY * 3n / 4n, SEASON * 8n]) for (const near of [-1n, 0n, 1n]) {
    let lead: CalendarLead = LEAD, tick = moment - LEAD + near;
    for (const minutes of [190, 450, 46, 200, 20, 720]) {
      const before = calendarAt(lead, tick); lead = changedPace(lead, tick, minutes);
      expect(calendarAt(lead, tick)).toBe(before); expect(dayMinutesOf(lead)).toBe(minutes);
      expect(calendarAt(lead, tick - 1n)).toBeLessThanOrEqual(before);
      expect(celestialLightingAtTick(calendarAt(lead, tick))).toEqual(celestialLightingAtTick(before));
      expect(weatherVisualState('auto_short', calendarAt(lead, tick))).toEqual(weatherVisualState('auto_short', before));
      let last = before; for (let ahead = 1n; ahead <= 1_500n; ahead += 1n) { const now = calendarAt(lead, tick + ahead), step = now - last; if (step < 0n || step > 3n) expect(step).toBe(1n); last = now; }
      tick += 3_457n;
    }
    // What was before the first change stays as it was: nothing that grew is counted anew.
    for (const past of [0n, 1n, moment - LEAD - 9n]) expect(calendarAt(lead, past)).toBe(past + LEAD);
  }
});
it('writes one row for each moment, also when somebody chooses twice in the same tick', () => {
  const lead = changedPace(changedPace(LEAD, 900n, 450), 900n, 190);
  expect(lead).toEqual([{ atTick: 0n, calendarTick: LEAD, dayMinutes: 46 }, { atTick: 900n, calendarTick: LEAD + 900n, dayMinutes: 190 }]);
});
it('counts real time for what grows, also across changes, as if every tick had been looked at', () => {
  const lead = changedPace(changedPace(LEAD, 60_000n, 200), 150_000n, 450);
  for (const [from, to] of [[0n, 40_000n], [30_000n, 130_000n], [100_000n, 420_000n]] as const) for (const [open, so] of [
    [true, moonIsUpAt], [false, (calendar: bigint) => calendar % (DAY * 12n) < DAY * 9n],
  ] as const) {
    let counted = 0n; for (let tick = from; tick < to; tick += 1n) if (so(calendarAt(lead, tick))) counted += 1n;
    const away = cropGrowingTimeBetween(lead, from, to, open, open) - counted;
    expect(away >= -30n && away <= 60n, `${from}-${to}: ${away}`).toBe(true);
  }
});
it('lets a crop grow just as fast by the real clock however long the day is, and never backwards', () => {
  const definition = cropDefinition('turnip')!, spring = DAY / 2n;
  for (const minutes of [20, 190, 450, 720]) {
    const lead = [{ atTick: 0n, calendarTick: spring, dayMinutes: minutes }];
    const grown = (tick: bigint) => cropGrowthAt(definition, 0n, 0n, 0n, tick, true, false, lead).growthTicks;
    expect(grown(7_001n)).toBe(7_001n);
    let last = 0n; for (let tick = 0n; tick < 4_000n; tick += 7n) { const now = grown(tick); expect(now >= last).toBe(true); last = now; }
    // A night crop is ripe when it says it will be.
    const until = realTicksUntilMoonlit(lead, 100n, 5_000n), night = cropGrowingTimeBetween(lead, 100n, 100n + until, true, true);
    expect(night >= 5_000n && night <= 5_060n, `${minutes}: ${night}`).toBe(true);
  }
});
it('knows the rain and the season of every moment that has gone by, for what grows while nobody looks', () => {
  const lead = changedPace(changedPace(LEAD, 40_000n, 190), 90_000n, 450) as Exclude<CalendarLead, bigint>;
  const epochs = [{ atTick: 0n, calendarOffset: LEAD, weatherMode: 'auto_short' as const }, { atTick: 70_000n, calendarOffset: LEAD, weatherMode: 'rain' as const }];
  const intervals = objectEnvironmentIntervals(epochs, 10n, 500_000n, {}, 5_000, lead); let from = 10n;
  for (const { throughTick, environment } of intervals) {
    for (const tick of [from + 1n, (from + throughTick + 1n) / 2n, throughTick]) {
      const calendar = calendarAt(lead, tick);
      expect([environment.raining, environment.season], `${tick}`).toEqual([rainForWeatherMode(tick < 70_000n ? 'auto_short' : 'rain', calendar), seasonAtCalendarTick(calendar)]);
    }
    from = throughTick;
  }
  expect(from).toBe(500_000n);
  expect(objectEnvironmentIntervals(epochs, 10n, 500_000n, {}, 5_000, [])).toEqual(objectEnvironmentIntervals(epochs, 10n, 500_000n, {}, 5_000));
});
it('asks nothing for no time', () => expect(realTicksWhile(changedPace(LEAD, 9n, 190), 20n, 20n, tick => tick)).toBe(0n));
it('counts the steps the calendar took by itself, across changes and without a turned clock, and keeps the marks of real time', () => {
  const lead = changedPace(changedPace(LEAD, 1_000n, 230), 6_000n, 46), turned = [...lead, { atTick: 7_000n, calendarTick: 5n, dayMinutes: 460 }];
  expect(calendarStepsBetween(LEAD, 10n, 990n)).toBe(980n); expect(calendarStepsBetween(lead, 10n, 990n)).toBe(980n);
  expect(calendarStepsBetween(lead, 900n, 6_100n)).toBe(100n + 1_000n + 100n); expect(calendarStepsBetween(lead, 900n, 6_100n)).toBe(calendarAt(lead, 6_100n) - calendarAt(lead, 900n));
  expect(calendarStepsBetween(turned, 6_900n, 7_100n)).toBe(100n + 10n); expect(calendarStepsBetween(turned, 7_100n, 7_100n)).toBe(0n);
  let sum = 0n; for (let tick = 0n; tick < 8_000n; tick += 1n) { const step = calendarStepsBetween(turned, tick, tick + 1n); expect(step === 0n || step === 1n).toBe(true); sum += step; }
  expect(sum).toBe(calendarStepsBetween(turned, 0n, 8_000n));
  for (const one of [LEAD, lead, turned]) expect(leadBefore(one)).toBe(LEAD);
});
it('knows the lengths that show the same hour every evening, or the same few moments of the year', () => {
  expect([46, 60, 120, 190, 250, 450, 700].map(eveningsAlike)).toEqual([null, null, null, null, null, null, null]);
  expect([180, 240, 241, 288, 360, 480, 720].map(eveningsAlike)).toEqual(['hour', 'hour', 'hour', 'hour', 'hour', 'hour', 'hour']);
  expect(eveningsAlike(200)).toBe('seasons');
});
it('lets a calendar of 46 minutes run on unseen beside a longer day, for all that keeps its real time', () => {
  const at = 9_000_000n, longer = changedPace(LEAD, at, 200);
  for (const lead of [LEAD, rows]) { expect(steadyCalendarAt(lead, at)).toBe(calendarAt(lead, at)); expect(calendarAtSteady(lead, at)).toBe(at); }
  expect(steadyCalendarAt(longer, at)).toBe(calendarAt(longer, at)); expect(steadyCalendarAt(longer, at + DAY) - steadyCalendarAt(longer, at)).toBe(DAY);
  expect(calendarAtSteady(longer, steadyCalendarAt(longer, at + 200n * 1_200n))).toBe(at + LEAD + DAY);
});
it('says in the words of a player how long something lasts', () => {
  expect([1, 21.1, 46, 92, 184, 274].map(aboutRealTime)).toEqual(['about 1 minute', 'about 21 minutes', 'about 45 minutes', 'about 1.5 hours', 'about 3 hours', 'about 4.5 hours']);
});
