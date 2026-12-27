import { describe, expect, it } from 'vitest';
import { noiseReach } from './watching.js';
import { townAnswer } from './town-noise.js';

describe('how a town listens', () => {
  it('minds small noises only where somebody should not be, and by night', () => {
    const door = noiseReach('door');
    expect(townAnswer('open', door)).toEqual({ people: 'nothing', guard: 'nothing', wakes: false });
    expect(townAnswer('shut', door)).toEqual({ people: 'wonder', guard: 'nothing', wakes: false });
    expect(townAnswer('night', door)).toEqual({ people: 'nothing', guard: 'turn', wakes: false });
  });
  it('comes for a loud one everywhere', () => {
    for (const where of ['open', 'shut', 'night'] as const) expect(townAnswer(where, noiseReach('shout'))).toMatchObject({ guard: 'come', wakes: true });
    expect(townAnswer('open', noiseReach('shout')).people).toBe('turn');
  });
});
