import { expect, it } from 'vitest';
import { changeReducedFlashes, readReducedFlashes, REDUCED_FLASHES_KEY } from './reduced-flashes-setting.js';

it('is off until chosen, is kept on the device and works without storage', () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  expect(readReducedFlashes(storage)).toBe(false);
  changeReducedFlashes(true, storage);
  expect([values.get(REDUCED_FLASHES_KEY), readReducedFlashes(storage), readReducedFlashes()]).toEqual(['true', true, true]);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  expect(readReducedFlashes(blocked)).toBe(false);
  changeReducedFlashes(false, blocked);
  expect(readReducedFlashes()).toBe(false);
});
