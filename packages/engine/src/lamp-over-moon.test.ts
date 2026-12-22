import { expect, it } from 'vitest';
import { moonBlueUnderLamps } from './lamp-over-moon.js';

it('takes the blue of the moon out of the middle of a lamp pool and leaves the dusk around it alone', () => {
  const night = moonBlueUnderLamps(70, 170)!;
  for (let red = 0; red <= 70; red += 1) expect(night[red]).toBe(170);
  for (let red = 71; red < 256; red += 1) expect(night[red]!).toBeLessThanOrEqual(night[red - 1]!);
  expect(night[255]).toBe(56);
});

it('does nothing by day, at dusk or in a cave without blue light', () => {
  for (const [red, blue] of [[255, 255], [222, 126], [40, 40]] as const) expect(moonBlueUnderLamps(red, blue)).toBeNull();
});
