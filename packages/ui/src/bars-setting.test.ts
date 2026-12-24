import { expect, it } from 'vitest';
import { changeTwoBars, readTwoBars, TWO_BARS_KEY } from './bars-setting.js';

it('shows one bar until the player asks for two, and remembers it', () => {
  const kept = new Map<string, string>(), storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
  expect(readTwoBars(storage)).toBe(false); changeTwoBars(true, storage); expect(kept.get(TWO_BARS_KEY)).toBe('true'); expect(readTwoBars(storage)).toBe(true);
  changeTwoBars(false, storage); expect(readTwoBars(storage)).toBe(false);
});
it('still works for the page when the browser keeps nothing', () => {
  const closed = { getItem: () => { throw new Error('closed'); }, setItem: () => { throw new Error('closed'); } };
  expect(readTwoBars(closed)).toBe(false); expect(() => changeTwoBars(true, closed)).not.toThrow();
});
