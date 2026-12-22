import { dayProgressAtClockTime } from '@orchard/sim/time';
import { AUTHORITY_TICKS_PER_DAY } from '@orchard/sim';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { houseWindows, windowIsLit } from './house-windows.js';

const HOMES = ['building_village_river_hut', 'building_village_river_cottage', 'building_village_farmhouse', 'building_cf_hearth_inn',
  'building_cf_hearth_guild', 'building_cf_hearth_garden_cottage', 'building_cf_hearth_orchard_cottage', 'building_cf_hearth_general_store',
  'building_cf_hearth_furnisher', 'building_cf_hearth_smith', 'building_cf_hearth_carpenter', 'building_cf_fisherman_hut'];
const at = (hour: number, minute = 0) => BigInt(Math.round((3 + dayProgressAtClockTime(hour, minute)) * Number(AUTHORITY_TICKS_PER_DAY)));
const lit = (hour: number, minute = 0) => HOMES.flatMap((name, i) => houseWindows(name)!.panes.map((_, pane) => windowIsLit(name, 100 + i * 7, 380 + i * 5, pane, at(hour, minute))));
const share = (rows: readonly boolean[]) => rows.filter(Boolean).length / rows.length;

it('lights the windows one after another at dusk and lets them go out through the night', () => {
  expect(share(lit(12))).toBe(0);
  expect(share(lit(17, 30))).toBe(0);
  expect(share(lit(18, 20))).toBeGreaterThan(0.2);
  expect(share(lit(18, 20))).toBeLessThan(0.8);
  expect(share(lit(20))).toBe(1);
  expect(share(lit(22))).toBe(1);
  expect(share(lit(23, 45))).toBeGreaterThan(0.2);
  expect(share(lit(23, 45))).toBeLessThan(0.8);
  // Late guests at the inn are the last ones up.
  const late = HOMES.filter((name, i) => houseWindows(name)!.panes.some((_, pane) => windowIsLit(name, 100 + i * 7, 380 + i * 5, pane, at(1, 15))));
  expect(late).toEqual(['building_cf_hearth_inn']);
  expect(share(lit(4))).toBe(0);
});

it('keeps barns, sheds and greenhouses dark', () => {
  for (const name of ['building_cf_hearth_barn', 'building_cf_shed', 'building_cf_hearth_greenhouse', 'building_cf_windmill']) expect(houseWindows(name)).toBeUndefined();
});

it.each(HOMES)('has art for every window of %s, on the glass of the house', name => {
  const windows = houseWindows(name)!, read = (asset: string) => JSON.parse(readFileSync(new URL(`../../assets/buildings/${asset}.sprite.json`, import.meta.url), 'utf8')) as
    { size: [number, number]; sourcePalette: Record<string, string>; frames: { base: string[][] } };
  const house = read(name), art = read(windows.art), glass = new Set(['#0098dc', '#00cdf9']);
  let panes = 0;
  for (const [y, row] of art.frames.base[0]!.entries()) for (const [x, cell] of [...row].entries()) {
    if (cell === '.') continue;
    panes += 1;
    expect(glass).toContain(house.sourcePalette[house.frames.base[0]![windows.y + y]![windows.x + x]!]);
    expect(windows.panes.some(([left, top, width, height]) => windows.x + x >= left && windows.x + x < left + width && windows.y + y >= top && windows.y + y < top + height)).toBe(true);
  }
  expect(panes).toBeGreaterThan(8);
  for (const [left, top, width, height] of windows.panes) {
    expect(left - windows.x + width).toBeLessThanOrEqual(art.size[0]);
    expect(top - windows.y + height).toBeLessThanOrEqual(art.size[1]);
  }
});
