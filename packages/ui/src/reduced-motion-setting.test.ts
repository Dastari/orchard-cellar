import { expect, it } from 'vitest';
import { changeReducedMotion, readReducedMotion, REDUCED_MOTION_KEY } from './reduced-motion-setting.js';

it('is off until chosen, is kept on the device and works without storage', () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  expect(readReducedMotion(storage)).toBe(false);
  changeReducedMotion(true, storage);
  expect([values.get(REDUCED_MOTION_KEY), readReducedMotion(storage), readReducedMotion()]).toEqual(['true', true, true]);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  expect(readReducedMotion(blocked)).toBe(false);
  changeReducedMotion(false, blocked);
  expect(readReducedMotion()).toBe(false);
});
