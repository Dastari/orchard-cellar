import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodePng } from './png.js';

const DETAIL = new URL('../../../assets/detail/', import.meta.url);
/** The water of the pictures before the rivers were painted. */
const OLD_WATER = new Set(['35a6e0', 'b8f0fa', '1078c6', '64c6f4', '34a8ec', 'b4eafb']);
const RIPPLE = 'a8cdc0';

const swimmers = [
  ...readdirSync(new URL('creatures/', DETAIL)).filter(file => /^wildlife_cf_(duck|swan|capybara)_.*\.hd2\.png$/.test(file)).map(file => `creatures/${file}`),
  'structures/vehicle_cf_boat.hd2.png',
  ...['red', 'blue', 'green', 'black'].map(colour => `village/prop_village_rowboat_${colour}_slant.hd2.png`),
];

it('finds the pictures of whatever swims', () => { expect(swimmers).toHaveLength(26); });

it.each(swimmers)('%s lies in the painted river, not in a pool of its own', path => {
  const image = decodePng(readFileSync(new URL(path, DETAIL)));
  const colours = new Set<string>();
  for (let at = 0; at < image.rgba.length; at += 4) {
    if (image.rgba[at + 3] === 255) colours.add([...image.rgba.subarray(at, at + 3)].map(value => value.toString(16).padStart(2, '0')).join(''));
  }
  expect([...colours].filter(colour => OLD_WATER.has(colour))).toEqual([]);
  expect(colours).toContain(RIPPLE);
});
