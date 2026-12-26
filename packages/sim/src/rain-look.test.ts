import { describe, expect, it } from 'vitest';
import { DRY, ShownRain, rainForceName, rainLookAt, rainOfShower, type RainLook } from './rain-look.js';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON, GAME_HOURS_PER_DAY } from './time.js';
import { showersOfDay } from './showers.js';
import { scheduledRainAtTick } from './weather.js';

const DAY = BigInt(AUTHORITY_TICKS_PER_DAY), at = (day: number, progress: number): bigint => BigInt(day) * DAY + BigInt(Math.round(AUTHORITY_TICKS_PER_DAY * progress));
const rainDays = Array.from({ length: 400 }, (_, day) => day).filter(day => scheduledRainAtTick(at(day, .3), 'auto_short'));
const showersOn = (day: number, minutes?: number) => showersOfDay(Math.floor(day / DAYS_PER_SEASON) % 4, minutes).map(({ from, until }) => [from / AUTHORITY_TICKS_PER_DAY, until / AUTHORITY_TICKS_PER_DAY] as const);
const windowOf = (day: number) => showersOn(day)[0]!;

describe('how hard it rains', () => {
  it('rains exactly while the weather says so', () => {
    for (let day = 0; day < 48; day += 1) for (let n = 1; n < 96; n += 1) {
      const tick = at(day, n / 96 + .0003);
      for (const mode of ['auto', 'auto_varied', 'auto_short'] as const) expect(rainLookAt(mode, tick).amount > 0, `${mode} ${day} ${n}`).toBe(scheduledRainAtTick(tick, mode));
    }
  });

  it('has light, steady and heavy days, about one, two and one in four', () => {
    const count = { light: 0, steady: 0, downpour: 0 };
    for (const day of rainDays) count[rainOfShower(BigInt(day))] += 1;
    expect(rainDays.length).toBeGreaterThan(150);
    expect(count.light / rainDays.length).toBeGreaterThan(.15); expect(count.light / rainDays.length).toBeLessThan(.35);
    expect(count.steady / rainDays.length).toBeGreaterThan(.4); expect(count.steady / rainDays.length).toBeLessThan(.6);
    expect(count.downpour / rainDays.length).toBeGreaterThan(.15);
  });

  it('begins and ends light and has its downpour in the middle', () => {
    const day = rainDays.find(d => rainOfShower(BigInt(d)) === 'downpour')!, [from, to] = windowOf(day);
    const names = [.05, .28, .5, .75, .95].map(part => rainForceName(rainLookAt('auto_short', at(day, from + (to - from) * part))));
    expect(names).toEqual(['light', 'steady', 'downpour', 'steady', 'light']);
  });

  it('never jumps', () => {
    for (const day of rainDays.slice(0, 12)) {
      let before: RainLook = DRY;
      for (let n = 0; n <= 1440; n += 1) {
        const look = rainLookAt('auto_short', at(day, n / 1441));
        expect(Math.abs(look.wet - before.wet)).toBeLessThan(.05); expect(Math.abs(look.pools - before.pools)).toBeLessThan(.05); expect(Math.abs(look.force - before.force)).toBeLessThan(.12);
        before = look;
      }
    }
  });
});

describe('the wet ground', () => {
  it('gets wet in the first hour, stays wet, and is dry again before the evening is over', () => {
    for (const day of rainDays.slice(0, 40)) {
      const [from, to] = windowOf(day), hour = 1 / GAME_HOURS_PER_DAY;
      expect(rainLookAt('auto_short', at(day, from - hour))).toEqual(DRY);
      expect(rainLookAt('auto_short', at(day, from + hour / 2)).wet).toBeCloseTo(.5, 1);
      expect(rainLookAt('auto_short', at(day, to)).wet).toBe(1);
      const after = rainLookAt('auto_short', at(day, to + hour));
      expect(after.amount).toBe(0); expect(after.wet).toBeGreaterThan(.5); expect(after.wet).toBeLessThan(.7);
      expect(rainLookAt('auto_short', at(day, to + hour * 3.2))).toMatchObject({ wet: 0, pools: 0, amount: 0 });
    }
  });

  it('fills the puddles further the harder it rains', () => {
    const full = (kind: string): number => { const day = rainDays.find(d => rainOfShower(BigInt(d)) === kind && d % 12 < 3)!, [from, to] = windowOf(day); return rainLookAt('auto_short', at(day, from + (to - from) * .7)).pools; };
    expect(full('light')).toBeLessThan(full('steady')); expect(full('steady')).toBeLessThan(full('downpour'));
  });

  it('is dry in every weather without rain, and wet in rain that is switched on', () => {
    for (const mode of ['clear', 'cloudy', 'wind'] as const) expect(rainLookAt(mode, at(1, .3))).toBe(DRY);
    const forces = new Set<string>();
    for (let n = 0; n < 60; n += 1) { const look = rainLookAt('rain', at(0, n / 24)); expect(look).toMatchObject({ wet: 1, amount: 1 }); forces.add(rainForceName(look)); }
    expect([...forces].sort()).toEqual(['downpour', 'light', 'steady']);
  });
});

describe('what a client shows', () => {
  const RAIN = rainLookAt('rain', 5n);
  it('starts with how it is, and then wets and dries the land slowly', () => {
    const shown = new ShownRain();
    expect(shown.follow(RAIN, 10)).toBe(RAIN);
    const soon = shown.follow(DRY, 10.5);
    expect(soon.amount).toBe(0); expect(soon.wet).toBeCloseTo(.75, 5);
    expect(shown.follow(DRY, 11.4).wet).toBeCloseTo(.3, 5);
    expect(shown.follow(DRY, 12.3).wet).toBe(0);
  });
  it('is at once how it is after a skipped night, and takes no notice of a clock that is put right by a little', () => {
    const shown = new ShownRain(); shown.follow(RAIN, 10);
    expect(shown.follow(DRY, 17)).toBe(DRY); expect(shown.follow(RAIN, 3)).toBe(RAIN);
    const soon = shown.follow(DRY, 3.5); expect(shown.follow(DRY, 3.45)).toEqual(soon); expect(shown.follow(DRY, 3.5)).toEqual(soon);
  });
  it('keeps up with the clock', () => {
    const shown = new ShownRain(), day = rainDays[0]!;
    for (let n = 0; n <= 2000; n += 1) {
      const tick = at(day, n / 2001), look = rainLookAt('auto_short', tick), seen = shown.follow(look, Number(tick) / AUTHORITY_TICKS_PER_DAY * GAME_HOURS_PER_DAY);
      expect(Math.abs(seen.wet - look.wet)).toBeLessThan(.02); expect(Math.abs(seen.pools - look.pools)).toBeLessThan(.02);
    }
  });
});

describe('a day of 200 minutes', () => {
  /** A real minute as a part of that day. */
  const MINUTE = 1 / 200, look = (day: number, progress: number): RainLook => rainLookAt('auto_short', at(day, progress), 200);
  const spring = rainDays.filter(day => day % 12 < 3);

  it('rains exactly while the weather says so, and each shower begins and ends light', () => {
    for (const day of rainDays.slice(0, 12)) {
      for (let n = 1; n < 400; n += 1) { const tick = at(day, n / 400 + .0003); expect(rainLookAt('auto_short', tick, 200).amount > 0, `${day} ${n}`).toBe(scheduledRainAtTick(tick, 'auto_short', DAYS_PER_SEASON, 200)); }
      for (const [from, to] of showersOn(day, 200)) for (const edge of [from + MINUTE / 4, to - MINUTE / 4]) { expect(rainForceName(look(day, edge))).toBe('light'); expect(look(day, edge).amount).toBeLessThan(.5); }
    }
  });

  it('draws the force for each shower', () => {
    const days = spring.map(day => [0, 1, 2].map(shower => rainOfShower(BigInt(day), shower)));
    expect(days.some(forces => new Set(forces).size > 1)).toBe(true);
    for (const [index, day] of spring.entries()) showersOn(day, 200).forEach(([from, to], shower) => {
      expect(rainForceName(look(day, (from + to) / 2))).toBe(days[index]![shower]);
    });
  });

  it('is wet after two real minutes, stays wet between two showers, and dries by the sun', () => {
    for (const day of spring) {
      const showers = showersOn(day, 200), [first, second] = showers, last = showers.at(-1)!;
      expect(look(day, first![0] + MINUTE).wet).toBeCloseTo(.5, 1); expect(look(day, first![0] + 2.1 * MINUTE).wet).toBe(1);
      const between = look(day, second![0] - MINUTE / 10); expect(between.amount).toBe(0); expect(between.wet).toBeGreaterThan(.45); expect(between.wet).toBeLessThan(.6);
      expect(look(day, last[1] + 15 * MINUTE).wet).toBeGreaterThan(.2); expect(look(day, last[1] + 26 * MINUTE)).toMatchObject({ wet: 0, pools: 0 });
    }
  });

  it('is followed by what a client shows, and a turned clock is no slow drying', () => {
    const shown = new ShownRain(), day = spring[0]!, hours = (tick: bigint): number => Number(tick) / AUTHORITY_TICKS_PER_DAY * GAME_HOURS_PER_DAY;
    for (let n = 0; n <= 6000; n += 1) {
      const tick = at(day, n / 6001), target = rainLookAt('auto_short', tick, 200), seen = shown.follow(target, hours(tick), hours(tick) * 200 / 46);
      for (const part of ['wet', 'pools'] as const) expect(Math.abs(seen[part] - target[part]), `${n} ${part}`).toBeLessThan(.03);
    }
    // The calendar was turned by five hours while the real clock went on.
    shown.follow(DRY, 100, 500); shown.follow(RAIN_ON, 100.01, 500.05); expect(shown.follow(RAIN_ON, 105, 500.1)).toBe(RAIN_ON);
  });
});
const RAIN_ON = rainLookAt('rain', 5n);
