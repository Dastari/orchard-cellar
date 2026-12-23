import { describe, expect, it } from 'vitest';
import { drawingTiming } from './bible-art-timing.js';

describe('the time of a drawing', () => {
  it('adds nothing for a drawing that says nothing', () => {
    expect(drawingTiming('made_up', { frames: { base: 1, sway: 4 } }, ['nature'])).toEqual({});
    expect(drawingTiming('made_up', { frames: { sway: 4 }, animationFps: {}, animationLoop: {} })).toEqual({});
  });

  it('keeps a speed for each group', () => {
    const animationFps = { idle_side: 2, sleep_side: 1.5 };
    expect(drawingTiming('made_up', { frames: { idle_side: 4, walk_side: 6, sleep_side: 4 }, animationFps })).toEqual({ animationFps });
  });

  it('marks a sprite whose hit plays once, and only that one', () => {
    const frames = { idle_side: 4, hit_side: 4, fall: 3 };
    expect(drawingTiming('made_up', { frames, animationLoop: { hit_side: false } }, ['creature'])).toEqual({
      animationLoop: { hit_side: false }, tags: ['creature', 'plays.hits'],
    });
    expect(drawingTiming('made_up', { frames, animationLoop: { hit_side: false } }, ['plays.hits'])).toEqual({ animationLoop: { hit_side: false } });
    expect(drawingTiming('made_up', { frames, animationLoop: { fall: false, hit_side: true } })).toEqual({ animationLoop: { fall: false, hit_side: true } });
  });

  it('refuses a group without pictures and a speed that stands still', () => {
    expect(() => drawingTiming('made_up', { frames: { idle: 2 }, animationFps: { walk: 8 } })).toThrow('made_up: walk');
    expect(() => drawingTiming('made_up', { frames: { idle: 2 }, animationLoop: { hit_side: false } })).toThrow('made_up: hit_side');
    for (const idle of [0, -1, Number.NaN]) expect(() => drawingTiming('made_up', { frames: { idle: 2 }, animationFps: { idle } })).toThrow('above 0');
  });
});
