import { expect, it } from 'vitest';
import { changeShipSteering, readShipSteering, SHIP_STEERING_KEY } from './ship-steering-setting.js';

it('is off until chosen, is kept on the device and works without storage', () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  expect(readShipSteering(storage)).toBe(false);
  changeShipSteering(true, storage);
  expect([values.get(SHIP_STEERING_KEY), readShipSteering(storage), readShipSteering()]).toEqual(['true', true, true]);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  expect(readShipSteering(blocked)).toBe(false);
  changeShipSteering(false, blocked);
  expect(readShipSteering()).toBe(false);
});
