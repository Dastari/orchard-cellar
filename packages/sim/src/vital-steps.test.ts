import { expect, it } from 'vitest';
import { VITAL_STEPS, vitalStep } from './vital-steps.js';

it('is whole only when nothing is missing, and empty only when nothing is left', () => {
  expect([vitalStep(100, 100), vitalStep(140, 100), vitalStep(9_999, 10_000), vitalStep(1, 10_000), vitalStep(0, 10_000)]).toEqual([VITAL_STEPS, VITAL_STEPS, 15, 1, 0]);
  expect(vitalStep(50, 100)).toBe(8);
  // Somebody without any mana at all.
  expect(vitalStep(0, 0)).toBe(0);
});
