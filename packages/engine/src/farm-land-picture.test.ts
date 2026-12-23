import { describe, expect, it } from 'vitest';
import { FARM_BLOCK as B, farmLand, type FarmIsland } from '@orchard/sim/farm-land';
import { FARM_PLOT } from '@orchard/sim/farm-land-plots';
import { FARM_LAND_BIOMES } from '@orchard/sim/farm-land-rules';
import { FARM_LAND_CELL as C, farmLandTones, paintFarmLand } from './farm-land-picture.js';

const plot = { tileX: 10, tileY: 10 }, SIDE = FARM_PLOT * B * C;
const paint = (island: Partial<FarmIsland>, trees: Parameters<typeof paintFarmLand>[2] = []) => {
  const land = farmLand({ kind: () => 'meadow', level: () => 0, stairs: [], tree: () => null, ...island }, plot.tileX * B - 1, plot.tileY * B - 1, FARM_PLOT * B + 2, FARM_PLOT * B + 2);
  return paintFarmLand(land, plot, trees);
};

describe('the small picture of a farm', () => {
  it('has colours for every land of the map', () => {
    for (const kind of FARM_LAND_BIOMES) expect(farmLandTones(kind), kind).not.toBeNull();
    expect(farmLandTones('no_such_land')).toBeNull();
  });
  it('fills the whole square, and grows at the top with the height of the land', () => {
    const flat = paint({}), hill = paint({ level: (_, y) => y < 12 ? 2 : 0 });
    expect([flat.width, flat.height - flat.head]).toEqual([SIDE, SIDE]);
    expect([flat.head, hill.head]).toEqual([0, 2 * C]);
    for (const { rgba, head, width } of [flat, hill]) for (let i = (head * width) * 4 + 3; i < rgba.length; i += 4) expect(rgba[i]).toBe(255);
  });
  it('shows water where the water is, and a tree where one stands', () => {
    const blue = ({ rgba, width, head }: ReturnType<typeof paint>, x: number, y: number): boolean => { const o = ((head + Math.floor(y * C)) * width + Math.floor(x * C)) * 4; return rgba[o + 2]! > rgba[o]! * 2 && rgba[o + 2]! > rgba[o + 1]!; };
    const river = paint({ kind: x => x === 14 ? 'freshwater' : 'meadow' });
    expect([blue(river, 36, 20), blue(river, 10, 20)]).toEqual([true, false]);
    const red = new Uint8ClampedArray([255, 0, 0, 255]), picture = { width: 1, height: 1, left: 0, top: -1, rgba: red };
    const tree = paint({}, [{ picture, x: plot.tileX * B + 20, y: plot.tileY * B + 20 }]);
    let found = 0;
    for (let i = 0; i < tree.rgba.length; i += 4) if (tree.rgba[i] === 255 && tree.rgba[i + 1] === 0) found += 1;
    expect(found).toBe(1);
  });
});
