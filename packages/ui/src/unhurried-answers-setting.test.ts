import { expect, it } from 'vitest';
import { changeUnhurriedAnswers, readUnhurriedAnswers, UNHURRIED_ANSWERS_KEY } from './unhurried-answers-setting.js';

it('is off until chosen, is kept on the device and works without storage', () => {
  const values = new Map<string, string>(), storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  expect(readUnhurriedAnswers(storage)).toBe(false); changeUnhurriedAnswers(true, storage); expect([values.get(UNHURRIED_ANSWERS_KEY), readUnhurriedAnswers(storage)]).toEqual(['true', true]);
  changeUnhurriedAnswers(true); expect(readUnhurriedAnswers()).toBe(true); changeUnhurriedAnswers(false); expect(readUnhurriedAnswers()).toBe(false);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  changeUnhurriedAnswers(true, blocked); expect(readUnhurriedAnswers(blocked)).toBe(false);
});
