import { describe, expect, it } from 'vitest';
import { celestialLightingAtTick, daylightHoursAtTick } from './celestial-lighting.js';
import { authoredCampfireSchedule, authoredCampfireShouldBeLit } from './campfire.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { cropDefinition, cropGrowthAt, CROP_WATERING_TICKS, EMPTY_TOPSIDE_SOIL_DECAY_TICKS } from './crops.js';
import { ANIMAL_PRODUCE_TICKS, firstHarvestOfDay } from './farming-skills.js';
import { workHours } from './living/harbour.js';
import { activeMealWindow, mealWindowForDay } from './living/inn-service.js';
import { calendarHourTicks, hourTicks, initialWellbeing, settleNeeds } from './living/needs.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { streetlampState } from './streetlamp.js';
import {
  AUTHORITY_TICKS_PER_DAY,
  DAYS_PER_SEASON,
  LUNAR_CYCLE_DAYS_DENOMINATOR,
  LUNAR_CYCLE_DAYS_NUMERATOR,
  REAL_MINUTES_PER_GAME_DAY,
  REAL_QUARTER_TICKS,
  TICKS_PER_DAY,
  dayProgressAtClockTime,
  lunarPhaseAtAuthorityTick,
} from './time.js';
import { TREE_REGROWTH_PROGRESS_MAX, TREE_REGROWTH_SWEEP_TICKS, treeRegrowthProgressAtSweep } from './tree-regrowth.js';
import { forecastForTomorrow } from './weather-forecast.js';
import { shortSeasonRainDays, weatherModeAtTick, windVectorAtTick } from './weather.js';

/** The real-time numbers in this file are those of Vespertine 0.107, when a game day was 15 real minutes.
 * They are written as real seconds and not derived from the length of the day: changing day length must not change them (World-D4). */
const seconds = (ticks: bigint | number) => Number(ticks) / AUTHORITY_HZ;

describe('World-D4: what keeps its real time however long the day is', () => {
  it('waters, dries, and produces animal goods in the exact same real seconds as 0.107', () => {
    expect(seconds(REAL_QUARTER_TICKS)).toBe(900);
    expect(seconds(CROP_WATERING_TICKS)).toBe(900);
    expect(seconds(EMPTY_TOPSIDE_SOIL_DECAY_TICKS)).toBe(6300);
    expect(seconds(ANIMAL_PRODUCE_TICKS)).toBe(900);
  });

  it('regrows a felled tree in the exact same 900 real seconds (15 min) as 0.107', () => {
    expect(seconds(TREE_REGROWTH_SWEEP_TICKS)).toBe(37.5);
    let progress = 0;
    let tick = 0n;
    while (progress < TREE_REGROWTH_PROGRESS_MAX) {
      tick += BigInt(TREE_REGROWTH_SWEEP_TICKS);
      progress = treeRegrowthProgressAtSweep(progress, tick, false);
    }
    expect(seconds(tick)).toBe(900);
  });

  it('ripens every open-field crop in the exact same real seconds as 0.107 when kept watered', () => {
    const ripeSeconds = (kind: string) => {
      const crop = cropDefinition(kind)!;
      let low = 0n;
      let high = 1_000_000n;
      while (low < high) {
        const mid = (low + high) / 2n;
        if (cropGrowthAt(crop, 0n, 0n, 0n, mid, true, true).mature) high = mid;
        else low = mid + 1n;
      }
      return seconds(low);
    };
    expect(Object.fromEntries(['turnip', 'carrot', 'potato', 'parsley', 'garlic'].map((k) => [k, ripeSeconds(k)])))
      .toEqual({
        turnip: 720,
        carrot: 900,
        potato: 900,
        parsley: 480,
        garlic: 900,
      });
  });

  it('resets player per-quarter limits (first harvest, engineer boost) every 900 real seconds, not every 46-min game day', () => {
    expect(firstHarvestOfDay(17_999n, 0n)).toBe(false);
    expect(firstHarvestOfDay(18_000n, 17_999n)).toBe(true);
    expect(firstHarvestOfDay(35_999n, 18_000n)).toBe(false);
    expect(firstHarvestOfDay(36_000n, 18_000n)).toBe(true);
  });

  it('regrows wild night herbs in 300 real seconds (5 min) and keeps Harvest Moon for the whole 3-day season', () => {
    const registry = bootstrapContentRegistry();
    expect(seconds(registry.resources.get('resource:wild_moonwort')!.wild!.regrowTicks)).toBe(300);
    expect(seconds(registry.resources.get('resource:wild_graveroot')!.wild!.regrowTicks)).toBe(300);
    expect(seconds(registry.resources.get('resource:wild_fireleaf')!.wild!.regrowTicks)).toBe(900);
    expect(registry.spells.get('spell:harvest_moon')!.numbers.durationTicks).toBe(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON);
  });
});

describe('World-D4: slow day (46 min), 3-day seasons, daylight, moon, wind, and village rhythm', () => {
  it('sets day length to 46 real minutes, seasons to 3 days, and lunar cycle to 9.5 days', () => {
    expect(REAL_MINUTES_PER_GAME_DAY).toBe(46);
    expect(AUTHORITY_TICKS_PER_DAY).toBe(55_200);
    expect(TICKS_PER_DAY).toBe(165_600);
    expect(DAYS_PER_SEASON).toBe(3);
    expect(LUNAR_CYCLE_DAYS_NUMERATOR / LUNAR_CYCLE_DAYS_DENOMINATOR).toBe(9.5);
    // Half a lunar cycle reaches new moon (full -> new in 4.75 days).
    const halfCycleTick = BigInt(Math.round(AUTHORITY_TICKS_PER_DAY * 4.75));
    expect(lunarPhaseAtAuthorityTick(0n)).toBe('full_moon');
    expect(lunarPhaseAtAuthorityTick(halfCycleTick)).toBe('new_moon');
  });

  it('gives more daylight in spring, autumn and winter while keeping nights identically dark', () => {
    const day = BigInt(AUTHORITY_TICKS_PER_DAY);
    const midSeason = (seasonIndex: number) => BigInt(seasonIndex * DAYS_PER_SEASON) * day + day + day / 2n;
    expect(daylightHoursAtTick(midSeason(0))).toEqual({ sunrise: 5, sunset: 20 });
    expect(daylightHoursAtTick(midSeason(1))).toEqual({ sunrise: 5, sunset: 21 });
    expect(daylightHoursAtTick(midSeason(2))).toEqual({ sunrise: 5, sunset: 20 });
    expect(daylightHoursAtTick(midSeason(3))).toEqual({ sunrise: 7, sunset: 19 });
    // Deep new-moon night stays at the exact nightFloor {20, 20, 32}.
    const newMoonDay = 4n * day + BigInt(Math.round(dayProgressAtClockTime(2) * AUTHORITY_TICKS_PER_DAY));
    const dark = celestialLightingAtTick(newMoonDay);
    expect(dark.diffuse).toEqual({ r: 20, g: 20, b: 32 });
  });

  it('switches streetlamps, windows, and campfires by seasonal sunrise and sunset', () => {
    const day = BigInt(AUTHORITY_TICKS_PER_DAY);
    const at = (dayIdx: number, hour: number, minute = 0) =>
      BigInt(dayIdx) * day + BigInt(Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY));
    // Mid-spring (day 1): sunrise 5, sunset 20.
    expect(streetlampState('{}', at(1, 5, 30)).lit).toBe(false);
    expect(streetlampState('{}', at(1, 19, 30)).lit).toBe(false);
    expect(streetlampState('{}', at(1, 20, 15)).lit).toBe(true);
    expect(streetlampState('{}', at(1, 4, 30)).lit).toBe(true);
    // Mid-winter (day 10): sunrise 7, sunset 19.
    expect(streetlampState('{}', at(10, 6, 30)).lit).toBe(true);
    expect(streetlampState('{}', at(10, 7, 30)).lit).toBe(false);
    expect(streetlampState('{}', at(10, 18, 30)).lit).toBe(false);
    expect(streetlampState('{}', at(10, 19, 15)).lit).toBe(true);

    // Campfire follows sunrise/sunset without wrapping bugs when sunrise < 06:00.
    const automation = {
      actor: 'npc:marlow' as const,
      lightMinute: 1110, // 18:30 (+30m from 18:00)
      extinguishMinute: 390, // 06:30 (+30m from 06:00)
      jitterMinutes: 0,
      lightSalt: '1',
      extinguishSalt: '2',
    };
    const springSchedule = authoredCampfireSchedule(1n, automation);
    expect(springSchedule.lightMinute).toBe(20 * 60 + 30);
    expect(springSchedule.extinguishMinute).toBe(5 * 60 + 30);
    expect(authoredCampfireShouldBeLit(at(1, 12, 0), automation)).toBe(false);
    expect(authoredCampfireShouldBeLit(at(1, 21, 0), automation)).toBe(true);
    expect(authoredCampfireShouldBeLit(at(1, 5, 0), automation)).toBe(true);
    expect(authoredCampfireShouldBeLit(at(1, 6, 0), automation)).toBe(false);
  });

  it('turns the wind at 06:00, 14:00, and 22:00 and forecasts all three turns', () => {
    const day = BigInt(AUTHORITY_TICKS_PER_DAY);
    const t6 = day;
    const t14 = day + BigInt(Math.round(dayProgressAtClockTime(14) * AUTHORITY_TICKS_PER_DAY));
    const t22 = day + BigInt(Math.round(dayProgressAtClockTime(22) * AUTHORITY_TICKS_PER_DAY));
    const v6 = windVectorAtTick(t6);
    const v14 = windVectorAtTick(t14);
    const v22 = windVectorAtTick(t22);
    expect(v14).not.toEqual(v6);
    expect(v22).not.toEqual(v14);
    expect(v22).not.toEqual(v6);
    const forecast = forecastForTomorrow('auto_short', 0n, 'auto');
    expect(forecast.winds).toHaveLength(3);
    expect(new Set(forecast.winds).size).toBe(3);
    expect(forecast.wind).toBe(forecast.winds[0]);
  });

  it('schedules 5 rain days per 12-day year in auto_short with no consecutive rain days in a season', () => {
    for (let year = 0; year < 40; year += 1) {
      const days = [0, 1, 2, 3].map((s) => shortSeasonRainDays(year, s));
      const total = days.reduce((sum, list) => sum + list.length, 0);
      expect(total).toBe(5);
      for (const list of days) {
        for (const d of list) expect(d >= 0 && d < 3).toBe(true);
        if (list.length === 2) expect(list[1]! - list[0]!).toBeGreaterThan(1);
      }
    }
    expect(weatherModeAtTick('auto', 0n)).toBe('auto_short');
    expect(weatherModeAtTick('auto_varied', 0n)).toBe('auto_short');
    expect(weatherModeAtTick('auto_varied', BigInt(AUTHORITY_TICKS_PER_DAY / 2))).toBe('auto_varied');
  });

  it('splits resident needs: energy follows the slow calendar hour while satiety/hydration stay real time', () => {
    expect(hourTicks).toBe(750);
    expect(calendarHourTicks).toBe(2300);
    let state = initialWellbeing({ satiety: 800, hydration: 800, energy: 800 });
    for (let i = 0; i < hourTicks; i += 1) {
      state = settleNeeds(state, {}, false, false, {});
    }
    // After 1 real quarter-hour (750 ticks): satiety drops 42, hydration drops 65, energy drops ~15 (48 * 750 / 2300 = 15).
    expect(state.levels.satiety).toBe(800 - 42);
    expect(state.levels.hydration).toBe(800 - 65);
    expect(state.levels.energy).toBe(800 - Math.trunc((48 * hourTicks) / calendarHourTicks));
  });

  it('opens shops 7 to 21 and schedules three inn meals per day', () => {
    const registry = bootstrapContentRegistry();
    for (const id of ['npc:willow_storekeeper', 'npc:willow_carpenter', 'npc:willow_furnisher', 'npc:willow_smith', 'npc:willow_archivist', 'npc:willow_innkeeper', 'npc:willow_cook']) {
      const hours = workHours(registry, registry.npcs.get(id)!);
      expect([hours.from, hours.to]).toEqual([7, 21]);
    }
    const w0 = mealWindowForDay(0, 0);
    const w1 = mealWindowForDay(0, 1);
    const w2 = mealWindowForDay(0, 2);
    expect(w0.serviceEndTick).toBeLessThan(w1.openTick);
    expect(w1.serviceEndTick).toBeLessThan(w2.openTick);
    expect(activeMealWindow(w0.serviceStartTick)?.meal).toBe('breakfast');
    expect(activeMealWindow(w1.serviceStartTick)?.meal).toBe('midday');
    expect(activeMealWindow(w2.serviceStartTick)?.meal).toBe('supper');
  });
});
