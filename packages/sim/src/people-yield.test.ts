import { expect, it } from 'vitest';
import { finishingBlow } from './people-yield.js';

it('ends the fight with the blow that takes somebody below their limit', () => {
  expect(finishingBlow(100, 100, 30, 250)).toEqual({ applied: 30, gaveUp: false });
  expect(finishingBlow(55, 100, 30, 250)).toEqual({ applied: 30, gaveUp: false });
  expect(finishingBlow(54, 100, 30, 250)).toEqual({ applied: 54, gaveUp: true });
  expect(finishingBlow(20, 100, 300, 250)).toEqual({ applied: 20, gaveUp: true });
});
it('leaves everybody else to fall', () => {
  expect(finishingBlow(20, 100, 19)).toEqual({ applied: 19, gaveUp: false });
  expect(finishingBlow(20, 100, 300)).toEqual({ applied: 20, gaveUp: false });
});
it('lets a strong one stand after a blow out of nowhere, and give up with the next', () => {
  expect(finishingBlow(54, 100, 53, 250, true)).toEqual({ applied: 53, gaveUp: false });
  expect(finishingBlow(1, 100, 30, 250)).toEqual({ applied: 1, gaveUp: true });
});
