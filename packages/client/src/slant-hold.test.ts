import { expect, it } from 'vitest';
import { SLANT_HOLD_MS, SlantHold } from './slant-hold.js';

it('keeps the slant of a boat when two keys are lifted one shortly after the other', () => {
  const hold = new SlantHold();
  expect(hold.steer('downRight', true, 1000)).toBe('downRight');
  expect(hold.steer('right', true, 1016)).toBe('downRight');
  expect(hold.steer('right', true, 1016 + SLANT_HOLD_MS - 1)).toBe('downRight');
  expect(hold.steer('idle', true, 1016 + SLANT_HOLD_MS)).toBe('idle');
  // The next stroke to the side is one to the side.
  expect(hold.steer('right', true, 1200)).toBe('right');
});

it('turns to the side when one key stays down, and at once to any other way', () => {
  const hold = new SlantHold();
  hold.steer('upLeft', true, 0);
  expect(hold.steer('up', true, 10)).toBe('upLeft');
  expect(hold.steer('up', true, 10 + SLANT_HOLD_MS)).toBe('up');
  expect(hold.steer('up', true, 11 + SLANT_HOLD_MS)).toBe('up');
  hold.steer('upLeft', true, 300);
  expect(hold.steer('down', true, 310)).toBe('down');
  hold.steer('upLeft', true, 400);
  expect(hold.steer('upRight', true, 410)).toBe('upRight');
});

it('leaves walkers alone', () => {
  const hold = new SlantHold();
  hold.steer('downRight', false, 0);
  expect(hold.steer('right', false, 5)).toBe('right');
  hold.steer('downRight', true, 10);
  expect(hold.steer('right', false, 15)).toBe('right');
});
