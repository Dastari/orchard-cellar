import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';
import { soundMix, type WorldSound } from '@orchard/engine/audio/recorded';
import { BELL_HOURS, BELL_STROKES, bellPicture, BellRhythm } from '@orchard/engine/town-bell';
import { describe, expect, it } from 'vitest';
import { TownBell } from './town-bell.js';

const registry = { spaces: new Map([['space:willow_inn', { id: 'space:willow_inn', spaceId: 65520 }], ['space:fin_hut', { id: 'space:fin_hut', spaceId: 65510 }]]) } as unknown as NonNullable<Parameters<TownBell['hear']>[5]>;
const tickAt = (hour: number, minute = 0): number => Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY);
const ownBell = () => new TownBell(new BellRhythm());
/** Everything one hears who stays in one place, with `step` ticks from picture to picture. */
function heard(from: number, until: number, { step = 1, space = 0, x = 176.5, y = 389.5, bell = ownBell() } = {}): { tick: number; sound: WorldSound }[] {
  const all: { tick: number; sound: WorldSound }[] = [];
  for (let tick = from; tick <= until; tick += step) { const sound = bell.hear(tick * 50, tick / AUTHORITY_TICKS_PER_DAY, space, x, y, registry); if (sound !== null) all.push({ tick, sound }); }
  return all;
}

describe('the bell of the town', () => {
  it('rings four times a day, each hour in its own way', () => {
    expect(BELL_HOURS.map(({ hour, strokes }) => [hour, strokes])).toEqual([[7, 3], [12, 6], [18, 3], [21, 1]]);
    expect(heard(0, AUTHORITY_TICKS_PER_DAY - 1).map(({ tick }) => tick)).toEqual(BELL_STROKES);
    expect(BELL_STROKES.filter(tick => [7, 12, 18, 21].some(hour => tick === tickAt(hour)))).toHaveLength(4);
  });

  it('strikes each time once, however fast the pictures come', () => {
    for (const step of [1, 3, 7]) expect(heard(tickAt(11, 50), tickAt(12, 50), { step })).toHaveLength(6);
    const bell = ownBell(), twice = [tickAt(18), tickAt(18), tickAt(18)].map(tick => bell.hear(tick * 50, tick / AUTHORITY_TICKS_PER_DAY, 0, 176, 389));
    expect(twice).toEqual([null, null, null]);
  });

  it('makes up for nothing: neither for somebody who comes late nor for a tab that slept', () => {
    expect(heard(tickAt(12, 30), tickAt(17, 50))).toEqual([]);
    const bell = ownBell();
    expect(heard(tickAt(11), tickAt(11), { bell })).toEqual([]);
    expect(heard(tickAt(12, 30), tickAt(12, 30), { bell })).toEqual([]);
    // Whoever wakes while it rings hears only what is still to come.
    const late = ownBell(); heard(tickAt(11), tickAt(11), { bell: late });
    expect(heard(tickAt(12) + 100, tickAt(13), { bell: late }).map(({ tick }) => tick)).toEqual(BELL_STROKES.filter(tick => tick > tickAt(12) + 100 && tick < tickAt(13)));
    // Nor does a calendar that is put back ring.
    expect(heard(tickAt(11, 50), tickAt(11, 50), { bell: late })).toEqual([]);
  });

  it('comes from the green, fades to the edge of the town and is not heard on a farm or at sea', () => {
    const noon = [tickAt(11, 59), tickAt(12)] as const, loud = (x: number, y: number, space = 0) => heard(...noon, { x, y, space }).map(({ sound }) => soundMix(sound).gain)[0] ?? 0;
    const green = loud(176.5, 389.5), harbour = loud(140, 455), farm = loud(300, 385);
    expect(green).toBeGreaterThan(harbour * 3); expect(harbour).toBeGreaterThan(0); expect(farm).toBe(0);
    expect(heard(...noon, { x: 200, y: 385 })[0]!.sound.x).toBeLessThan(0);
    const inn = loud(12, 9, 65520); expect(inn).toBeGreaterThan(0); expect(inn).toBeLessThan(green);
    expect(loud(12, 9, 65510)).toBe(0); expect(loud(176, 389, 4711)).toBe(0);
  });

  it('swings so that the clapper strikes when one hears it, and hangs still for the rest of the day', () => {
    for (const stroke of BELL_STROKES) expect([-9, -8, -4, 0, 4, 23, 24].map(after => bellPicture(stroke + after))).toEqual([null, 0, 1, 2, 3, 7, null]);
    expect(bellPicture(tickAt(9))).toBeNull();
  });

  it('keeps an even time when the world counts unevenly, and rings once all the same', () => {
    // A busy world: 12 ticks a second instead of 20, and in lumps of up to a second.
    const rhythm = new BellRhythm(), bell = new TownBell(rhythm), strokes: number[] = [], pictures: (number | null)[] = [];
    for (let ms = 0; ms < 60_000; ms += 16) {
      const calendar = tickAt(12) - 60 + Math.floor(Math.floor(ms / 700) * 700 * 12 / 1000);
      if (bell.hear(ms, calendar / AUTHORITY_TICKS_PER_DAY, 0, 176, 389) !== null) { strokes.push(ms); pictures.push(bellPicture(rhythm.at(ms, calendar))); }
    }
    expect(strokes).toHaveLength(6);
    for (const [index, ms] of strokes.slice(1).entries()) expect(Math.abs(ms - strokes[index]! - 2200)).toBeLessThan(20);
    expect(pictures).toEqual(Array.from({ length: 6 }, () => 2));
  });

  it('goes along when the calendar is moved while it rings', () => {
    const rhythm = new BellRhythm();
    expect(rhythm.at(0, tickAt(12))).toBe(tickAt(12)); expect(rhythm.at(1000, tickAt(12))).toBe(tickAt(12) + 20);
    expect(rhythm.at(1100, tickAt(18))).toBe(tickAt(18)); expect(rhythm.at(1200, tickAt(18) + 100)).toBe(tickAt(18) + 100);
    expect(rhythm.at(1300, tickAt(15))).toBe(tickAt(15));
  });
});
