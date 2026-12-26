import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';
import { soundMix, type WorldSound } from '@orchard/engine/audio/recorded';
import { ALARM_SECONDS, ALARM_STROKES, ALARM_SWING, alarmPicture, BELL_HOURS, BELL_STROKES, bellPicture, BellRhythm } from '@orchard/engine/town-bell';
import { describe, expect, it } from 'vitest';
import { TownAlarm, TownBell } from './town-bell.js';

const registry = { spaces: new Map([['space:willow_inn', { id: 'space:willow_inn', spaceId: 65520 }], ['space:castle_hall', { id: 'space:castle_hall', spaceId: 65500 }], ['space:fin_hut', { id: 'space:fin_hut', spaceId: 65510 }]]) } as unknown as NonNullable<Parameters<TownBell['hear']>[5]>;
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
    const castle = loud(12, 9, 65500); expect(castle).toBe(inn);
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

describe('the alarm of the town bell', () => {
  const line = { id: 9n, kind: 'bell', body: 'The watch rings the bell.', createdTick: 1000n }, green = { spaceId: 0, x: 176.5, y: 389.5, registry };
  const NOON = dayProgressAtClockTime(12), MORNING = dayProgressAtClockTime(9);
  /** All strokes one hears, in the seconds at which they sound, with `step` milliseconds from picture to picture. */
  function strokes({ tick = 1000n, step = 16, day = MORNING, listener = green as Parameters<TownAlarm['watch']>[3], alarm = new TownAlarm() } = {}) {
    const bell = new TownBell(new BellRhythm(), alarm), words = alarm.watch([line], tick, 0, listener), all: { at: number; sound: WorldSound }[] = [];
    for (let ms = 0; ms < 8000; ms += step) { const sound = bell.hear(ms, day, listener.spaceId, listener.x, listener.y, registry); if (sound !== null) all.push({ at: ms / 1000 + (sound.delay ?? 0), sound }); }
    return { words, all };
  }

  it('strikes eight times to and fro, each at its own time, also when the pictures come slowly', () => {
    for (const step of [16, 90, 230]) {
      const { words, all } = strokes({ step }); expect(words).toBe('The watch rings the bell.');
      expect(all.map(({ sound }) => [sound.recording, sound.take])).toEqual(ALARM_STROKES.map(({ recording, take }) => [recording, take]));
      for (const [index, { at }] of all.entries()) expect(at, `stroke ${index} with ${step} ms`).toBeCloseTo(ALARM_SWING + ALARM_STROKES[index]!.at, 5);
    }
    expect(ALARM_STROKES.map(({ recording }) => recording.slice(-4))).toEqual(Array.from({ length: 4 }, () => ['ding', 'dong']).flat());
  });
  it('rings once for each line of the world, and what is over is not made up for', () => {
    const alarm = new TownAlarm(); expect(strokes({ alarm }).all).toHaveLength(8);
    expect(alarm.watch([line], 1200n, 9000, green)).toBeNull(); expect(alarm.at(9000)).toBeNull();
    expect(alarm.watch([line, { ...line, id: 10n, createdTick: 5000n }], 5000n, 20_000, green)).toBe(line.body); expect(alarm.at(20_000)).toBe(-ALARM_SWING);
    // Two and a half seconds late one hears the rest, and a minute late nothing.
    expect(strokes({ tick: 1050n }).all.map(({ sound }) => sound.take)).toEqual(ALARM_STROKES.slice(4).map(({ take }) => take));
    expect(strokes({ tick: 2200n })).toEqual({ words: null, all: [] });
    expect(new TownAlarm().watch([{ ...line, kind: 'shout' }], 1000n, 0, green)).toBeNull();
  });
  it('is heard in the whole town and in its houses, and nowhere else', () => {
    const inn = strokes({ listener: { spaceId: 65520, x: 12, y: 9, registry } }), farm = strokes({ listener: { ...green, x: 300 } }), hut = strokes({ listener: { spaceId: 65510, x: 3, y: 3, registry } });
    expect(inn.words).toBe(line.body); expect(inn.all.every(({ sound }) => sound.occluded === true)).toBe(true); expect(inn.all[0]!.sound.gain).toBeCloseTo(.3); expect(inn.all).toHaveLength(8);
    for (const away of [farm, hut]) expect(away).toEqual({ words: null, all: [] });
  });
  it('does not tell the hour while it calls the town', () => {
    const day = (NOON * AUTHORITY_TICKS_PER_DAY - 20) / AUTHORITY_TICKS_PER_DAY, alarm = new TownAlarm(), bell = new TownBell(new BellRhythm(), alarm), heardThen: unknown[] = [];
    alarm.watch([line], 1000n, 0, green);
    for (let ms = 0; ms < 4000; ms += 16) heardThen.push(bell.hear(ms, day + ms / 50 / AUTHORITY_TICKS_PER_DAY, 0, 176, 389)?.recording);
    expect(heardThen).not.toContain('town_bell'); expect(heardThen).toContain('town_bell_dong');
  });
  it('swings from side to side with the strokes', () => {
    for (const [index, { at }] of ALARM_STROKES.entries()) expect(alarmPicture(at + .001), `stroke ${index}`).toBe(index % 2 === 0 ? 2 : 6);
    expect([-ALARM_SWING - .01, -ALARM_SWING, ALARM_SECONDS - .01, ALARM_SECONDS].map(alarmPicture)).toEqual([null, 0, 7, null]);
  });
});
