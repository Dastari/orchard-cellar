import { describe, expect, it } from 'vitest';
import { meeting, MEETINGS } from './cliffs/meet-proof.mjs';

// Every rock beside every other, and some threes: some seconds of work each, so three files share them.
describe('rocks that meet, part 3 of 3', () => {
  it.each(MEETINGS.map((names, index) => [names.join(' and '), index] as const).filter(([, index]) => index % 3 === 2))('%s', (_, index) => {
    const found = meeting(index);
    expect(found.faults).toEqual([]);
    expect(found.pieces).toBeGreaterThan(100);
  });
});
