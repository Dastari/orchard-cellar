import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodePng } from './assets/png.js';
import { strawSheet } from './draw-bed-straw.js';

it('draws the straw of the game, pixel for pixel', () => {
  const file = decodePng(readFileSync(new URL('../../assets/detail/farm/prop_bed_straw.hd2.png', import.meta.url)));
  expect([file.width, file.height]).toEqual([128, 32]);
  expect(Buffer.from(file.rgba).equals(Buffer.from(strawSheet().buffer))).toBe(true);
});
