import { expect, it } from 'vitest';
import { DayLengthLook } from './day-length-look.js';

const DAY = 55_200n, MINUTE = 1_200n;
const at = (authorityTick: bigint, offset = 900n) => ({ authorityTick, calendarTick: authorityTick + offset, lead: offset });

it('is the calendar of the world until somebody looks, and again after one press', () => {
  const look = new DayLengthLook();
  expect([look.minutes, look.skyTick(at(77n))]).toEqual([null, 977n]);
  look.later(at(77n), 1); expect(look.skyTick(at(77n))).toBe(977n);
  look.begin(at(77n), 450); look.end();
  expect([look.minutes, look.skyTick(at(50_000n))]).toEqual([null, 50_900n]);
});
it('goes on from the sun that stands there and makes the day as long as asked', () => {
  const look = new DayLengthLook();
  for (const [index, minutes] of [190, 450, 46, 10, 600].entries()) {
    const now = 1_000_000n * BigInt(index), before = look.skyTick(at(now)); look.begin(at(now), minutes);
    expect(look.minutes).toBe(minutes); expect(look.skyTick(at(now))).toBe(before);
    expect(look.skyTick(at(now + BigInt(minutes) * MINUTE)) - before).toBe(DAY);
  }
});
it('goes an hour on at a press and keeps its pace', () => {
  const look = new DayLengthLook(); look.begin(at(0n), 190); look.later(at(0n), 1);
  expect(look.skyTick(at(0n))).toBe(900n + DAY / 24n); expect(look.minutes).toBe(190);
});
it('says with every press that it is only a look, and when it is over', () => {
  const look = new DayLengthLook();
  expect(look.show(at(0n), { minutes: 190 })).toBe('Only a look, on your screen: a day of 190 minutes');
  expect(look.show(at(0n), { hoursLater: 2 })).toContain('Only a look'); expect(look.skyTick(at(0n))).toBe(900n + DAY / 12n);
  expect(look.show(at(0n), null)).toContain('over'); expect(look.skyTick(at(0n))).toBe(900n);
});
it('follows when the clock of the world is turned', () => {
  const look = new DayLengthLook(); look.begin(at(0n), 450);
  expect(look.skyTick(at(100n, 900n + DAY)) - look.skyTick(at(100n))).toBe(DAY);
});
