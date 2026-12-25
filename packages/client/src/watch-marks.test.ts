import { describe, expect, it } from 'vitest';
import { ALARM_MARK_MS, CALL_MS, hiddenEye, markedWatchers, WatchCalls, WatchMarks } from './watch-marks.js';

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

describe('the words over a head', () => {
  const words = { wonders: ['What was that?', 'Who is there?'], sure: ['I see you!'], calms: ['Nothing.'] };
  const heard = (steps: readonly (readonly [activity: string, now: number])[], calls: typeof words | null = words) => {
    const marks = new WatchMarks(), said = new WatchCalls();
    return steps.map(([wanderDirection, now]) => { const one = [{ id: 7n, health: 9, wanderDirection, x: 0, y: 0 }]; return said.observe(one, marks.observe(one, now), () => calls ?? undefined, now).map(({ text }) => text).join(); });
  };
  it('are said once each time the mood changes, and are gone after two seconds', () => {
    expect(heard([['watching', 0], ['suspicious', 100], ['suspicious', 100 + CALL_MS - 1], ['suspicious', 100 + CALL_MS], ['strolling', 5_000], ['suspicious', 9_000]]))
      .toEqual(['', 'What was that?', 'What was that?', '', 'Nothing.', 'What was that?']);
    expect(heard([['suspicious', 0], ['approach', 10], ['tell', 10 + ALARM_MARK_MS + 1]])).toEqual(['', 'I see you!', 'I see you!']);
  });
  it('are never said by what has none, by the dead, or for a fight that was on before', () => {
    expect(heard([['watching', 0], ['suspicious', 100]], null)).toEqual(['', '']);
    expect(heard([['approach', 0], ['tell', 100]])).toEqual(['', '']);
    const said = new WatchCalls(); said.observe([{ id: 1n, health: 5, wanderDirection: 'watching', x: 0, y: 0 }], new Map(), () => words, 0);
    expect(said.observe([{ id: 1n, health: 0, wanderDirection: 'suspicious', x: 0, y: 0 }], new Map([[1n, 'ask']]), () => words, 1)).toEqual([]);
  });
});

describe('the eye over the own head', () => {
  it('needs the dark lens and the low walk, and shuts as the cover grows', () => {
    const never = () => { throw new Error('the bag is not asked while one walks upright'); };
    expect(hiddenEye({ low: false, shroud: 3 }, never)).toBeNull();
    expect(hiddenEye({ low: true, shroud: 2 }, () => false)).toBeNull();
    expect([0, 1, 2, 3, 9].map((shroud) => hiddenEye({ low: true, shroud }, () => true)!.icon)).toEqual(['watch_eye_0', 'watch_eye_1', 'watch_eye_2', 'watch_eye_3', 'watch_eye_3']);
  });
});
