import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const { frames: { base } } = JSON.parse(readFileSync(new URL('../../assets/tiles/tile_cf_cliff_waterfall.tile.json', import.meta.url), 'utf8')) as { frames: { base: readonly (readonly string[])[] } };
/** Five rows of three tiles for a moment: crest, first course, courses between, last course, foot. `raised-terrain-depth.ts` counts on it. */
const tile = (moment: number, row: number, column: number) => base[moment * 15 + row * 3 + column]!;

describe('the water that falls over a cliff', () => {
  it('has whole moments of fifteen tiles', () => { expect(base.length % 15).toBe(0); expect(base.length / 15).toBeGreaterThan(1); });

  it('covers the wall in the middle and leaves it to be seen beside the water', () => {
    for (let moment = 0; moment < base.length / 15; moment += 1) for (let row = 0; row < 4; row += 1) {
      expect(tile(moment, row, 1).join('')).not.toContain('.');
      for (const line of tile(moment, row, 0)) expect(line).toMatch(/^\.+[^.]+$/u);
      for (const line of tile(moment, row, 2)) expect(line).toMatch(/^[^.]+\.+$/u);
    }
  });
});
