import { describe, expect, it } from 'vitest';
import { ALARM_MARK_MS, markedWatchers, WatchMarks } from './watch-marks.js';

const enemy = (wanderDirection: string, health = 10) => [{ id: 1n, health, wanderDirection }];

describe('the marks over a head', () => {
  it('asks while somebody wonders, and cries out once when they are sure', () => {
    const marks = new WatchMarks();
    expect(marks.observe(enemy('watching'), 0).size).toBe(0);
    expect(marks.observe(enemy('suspicious'), 10).get(1n)).toBe('ask');
    expect(marks.observe(enemy('approach'), 20).get(1n)).toBe('alarm');
    expect(marks.observe(enemy('tell'), 20 + ALARM_MARK_MS - 1).get(1n)).toBe('alarm');
    expect(marks.observe(enemy('tell'), 20 + ALARM_MARK_MS).size).toBe(0);
    expect(marks.observe(enemy('searching'), 9_000).get(1n)).toBe('ask');
    expect(marks.observe(enemy('approach'), 9_100).get(1n)).toBe('alarm');
  });
  it('says nothing over the dead, and does not cry out for a fight that was on before one came', () => {
    const marks = new WatchMarks();
    expect(marks.observe(enemy('approach'), 0).size).toBe(0);
    marks.observe(enemy('suspicious'), 10);
    expect(marks.observe(enemy('defeated', 0), 20).size).toBe(0);
    marks.observe(enemy('suspicious'), 30); marks.observe([], 40);
    expect(marks.observe(enemy('approach'), 50).size).toBe(0);
  });
  it('puts no sign over an animal, because a question mark over a frog reads as a quest', () => {
    const frog = { id: 5n, health: 5, wanderDirection: 'alert' }, bandit = { id: 6n, health: 9, wanderDirection: 'suspicious' };
    const watchers = markedWatchers([frog, bandit], new Map([[6n, {}]]));
    expect(watchers).toEqual([bandit]);
    expect([...new WatchMarks().observe(watchers, 0)]).toEqual([[6n, 'ask']]);
    expect(markedWatchers([frog, bandit], undefined)).toEqual([]);
  });
});
