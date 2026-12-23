import { describe, expect, it } from 'vitest';
import { FARM_BLOCK as B, farmLand, type FarmIsland } from '@orchard/sim/farm-land';
import { FARM_PLOT } from '@orchard/sim/farm-land-plots';
import { FARM_LAND_BIOMES } from '@orchard/sim/farm-land-rules';
import { FARM_SURVEY_LARGE, FARM_SURVEY_SMALL, farmLandTones, surveyFarmLand } from './farm-land-picture.js';

const plot = { tileX: 10, tileY: 10 };
const draw = (island: Partial<FarmIsland>, cell?: number) => surveyFarmLand(farmLand({ kind: () => 'meadow', level: () => 0, stairs: [], tree: () => null, ...island }, plot.tileX * B - 1, plot.tileY * B - 1, FARM_PLOT * B + 2, FARM_PLOT * B + 2), plot, cell);
/** Red, green and blue in the middle of a farm tile. */
const at = ({ rgba, width }: ReturnType<typeof draw>, x: number, y: number): readonly number[] => { const cell = width / (FARM_PLOT * B), o = (Math.floor((y + .5) * cell) * width + Math.floor((x + .5) * cell)) * 4; return [...rgba.subarray(o, o + 3)]; };
const inked = ({ rgba }: ReturnType<typeof draw>): number => { let n = 0; for (let i = 0; i < rgba.length; i += 4) if (rgba[i]! < 90) n += 1; return n; };

describe('the survey drawing of a farm', () => {
  it('has colours for every land of the map', () => {
    for (const kind of FARM_LAND_BIOMES) expect(farmLandTones(kind), kind).not.toBeNull();
    expect(farmLandTones('no_such_land')).toBeNull();
  });
  it('fills the whole square in both sizes', () => {
    for (const cell of [FARM_SURVEY_LARGE, FARM_SURVEY_SMALL]) {
      const { width, height, rgba } = draw({ level: (_, y) => y < 12 ? 2 : 0 }, cell);
      expect([width, height]).toEqual([FARM_PLOT * B * cell, FARM_PLOT * B * cell]);
      for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) throw new Error(`hole at ${i >> 2}`);
    }
  });
  it('washes water blue, and draws its shore, a cliff and every tree in ink', () => {
    const open = draw({}), river = draw({ kind: x => x === 14 ? 'freshwater' : 'meadow' }), [red, , blue] = at(river, 36, 20) as [number, number, number], [landRed, , landBlue] = at(river, 10, 20) as [number, number, number];
    expect(blue).toBeGreaterThan(red); expect(landRed).toBeGreaterThan(landBlue);
    expect(inked(open)).toBe(0);
    expect(inked(river)).toBeGreaterThan(200);
    expect(inked(draw({ level: (_, y) => y < 12 ? 1 : 0 }))).toBeGreaterThan(200);
    expect(inked(draw({ tree: (x, y) => x === 12 && y === 12 ? 'oak' : null }))).toBeGreaterThan(5);
  });
  it('draws the same place the same way', () => { expect(draw({ kind: x => x === 14 ? 'freshwater' : 'meadow' }).rgba).toEqual(draw({ kind: x => x === 14 ? 'freshwater' : 'meadow' }).rgba); });
});
