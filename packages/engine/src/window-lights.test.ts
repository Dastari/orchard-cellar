import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';
import { litHouseLights, litHousePicture, windowHour, windowsLitAt } from './window-lights.js';

const tick = (hour: number) => BigInt(Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY));

const TOWN_CLOCK_HOUSES = ['building_cf_farmhouse', 'building_cf_barn', 'building_country_house', 'building_country_house_rose', 'building_old_stone_gatehouse'];
const VILLAGE_HOUSES = ['building_willow_inn', 'building_willow_archive', 'building_willow_provisions', 'building_willow_fisher_house', 'building_willow_workshop',
  'building_cf_hearth_smith', 'building_cf_hearth_carpenter', 'building_cf_hearth_furnisher', 'building_cf_hearth_garden_cottage', 'building_cf_hearth_orchard_cottage', 'building_cf_windmill',
  'building_village_farmhouse', 'building_village_river_cottage', 'building_village_river_hut', 'building_willow_bakery', 'building_willow_school', 'building_willow_square', 'building_willow_river', 'building_willow_ropewalk', 'building_willow_tide'];
const HOUSES = [...TOWN_CLOCK_HOUSES, ...VILLAGE_HOUSES];

it('reads the hour from the time of day', () => {
  for (const hour of [0, 5, 12, 17.5, 23]) expect(windowHour(tick(hour))).toBeCloseTo(hour, 1);
});

it('lights the windows of a farm and country house from dusk to dawn, following seasonal daylight like the town lamps', () => {
  // Day 0 (early spring): daylight ~05:00..20:00 -> lit at 20:00..04:00, off at 07:00..19:00.
  for (const [hour, picture, lit] of [[7, 'base', false], [12, 'base', false], [19, 'base', false], [20, 'on', true], [22, 'on', true], [0, 'on', true], [4, 'on', true]] as const) {
    expect(windowsLitAt(tick(hour)), `${hour}:00`).toBe(lit);
    for (const name of TOWN_CLOCK_HOUSES) expect(litHousePicture(name, hour, tick(hour)), `${name} ${hour}:00`).toBe(picture);
  }
  expect(litHouseLights('building_cf_farmhouse', 100, 200, 12)).toEqual([]);
});

it('lets every house of the village go to bed at its own hour, and leaves the inn and nobody else awake before dawn', () => {
  const awake = (hour: number) => VILLAGE_HOUSES.filter(name => litHousePicture(name, hour) === 'on').length, all = VILLAGE_HOUSES.length;
  expect([awake(12), awake(16), awake(19.5), awake(4), awake(6.9)]).toEqual([0, 0, all, 1, 1]);
  const evening = [19.5, 21, 22, 23, 0.5, 1.5, 3].map(awake);
  expect(evening).toEqual([...evening].sort((a, b) => b - a)); expect(new Set(evening).size).toBeGreaterThan(5);
  expect([litHousePicture('building_willow_inn', 4), litHousePicture('building_willow_inn', 6)]).toEqual(['on', 'base']);
  // The general store serves until one.
  expect([litHousePicture('building_willow_provisions', 0.9), litHousePicture('building_willow_provisions', 1)]).toEqual(['on', 'base']);
  // The inn never closes, and only the baker is up before the sun.
  expect(VILLAGE_HOUSES.filter(name => litHousePicture(name, 5) === 'on')).toEqual(['building_willow_inn', 'building_willow_bakery']);
  expect([litHousePicture('building_willow_workshop', 17.5), litHousePicture('building_willow_workshop', 21)]).toEqual(['on', 'base']);
});

it('leaves a house with one drawing as it is', () => {
  for (const name of ['building_cf_shed', 'toString', undefined]) {
    expect(litHousePicture(name, 22)).toBeNull();
    expect(litHouseLights(name, 0, 0, 22)).toEqual([]);
  }
});

it.each(HOUSES.filter(name => name !== 'building_old_stone_gatehouse'))('%s: every light sits at a window that the evening drawing lights', name => {
  const sprite = JSON.parse(readFileSync(new URL(`../../assets/buildings/${name}.sprite.json`, import.meta.url), 'utf8')) as {
    anchor: [number, number]; frames: Record<string, string[][]> };
  const [day, night] = [sprite.frames['base']![0]!, sprite.frames['on']![0]!], [ax, ay] = sprite.anchor;
  const lights = litHouseLights(name, 0, 0, 19.5);
  expect(lights.length).toBeGreaterThan(0);
  const changed: [number, number][] = [];
  for (let y = 0; y < day.length; y += 1) for (let x = 0; x < day[y]!.length; x += 1) if (day[y]![x] !== night[y]![x]) changed.push([x - ax, y - ay]);
  // A light burns in a window or between neighbouring ones, never on a bare wall.
  for (const { worldX, worldY } of lights) {
    expect(Math.min(...changed.map(([x, y]) => Math.hypot(worldX - x, worldY - y))), `light ${worldX},${worldY}`).toBeLessThan(12);
  }
  // And every window and door lamp has its light near it.
  for (const [x, y] of changed) expect(Math.min(...lights.map(l => Math.hypot(l.worldX - x, l.worldY - y))), `${x},${y}`).toBeLessThan(26);
});

it('mirrors the lights with a mirrored house', () => {
  const [plain, mirrored] = [false, true].map(flip => litHouseLights('building_cf_farmhouse', 100, 200, 22, flip).map(l => l.worldX - 100));
  expect(mirrored).toEqual(plain!.map(x => -x));
});
