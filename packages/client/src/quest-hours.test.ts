import { expect, it } from 'vitest';
import { changedPace } from '@orchard/sim/calendar-pace';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';
import { questGoalWords } from './quest-hours.js';

const at = (hour: number) => BigInt(Math.ceil(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY));
it('says how long the evening of a quest is still away, at any length of a day, and nothing once it is there', () => {
  const goal = 'Stand on the pier of Willowharbour after nine in the evening', long = changedPace(0n, 0n, 200);
  expect(questGoalWords(goal, 0n, at(9))).toBe(`${goal} (in about 23 minutes)`);
  expect(questGoalWords(goal, long, at(9) * 200n / 46n + 10n)).toBe(`${goal} (in about 1.5 hours)`);
  for (const hour of [21.1, 23.9, 1, 4.9]) expect(questGoalWords(goal, 0n, at(hour))).toBe(goal);
  expect(questGoalWords('Bring six apples', long, at(9))).toBe('Bring six apples');
});
