import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';
import { litHouseLights, litHousePicture, windowsLitAt } from './window-lights.js';

const tick = (hour: number) => BigInt(Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY));

it('lights the windows from dusk to dawn, following seasonal daylight like the town lamps', () => {
  // Day 0 (early spring): sunrise ~06:00, sunset ~19:30 -> lit at 20:00..05:00, off at 07:00..19:00.
  for (const [hour, lit] of [[7, false], [12, false], [19, false], [20, true], [22, true], [0, true], [4, true]] as const) {
    expect(windowsLitAt(tick(hour)), `${hour}:00`).toBe(lit);
  }
  expect([litHousePicture('building_cf_farmhouse', true), litHousePicture('building_cf_barn', false)]).toEqual(['on', 'base']);
  expect(litHouseLights('building_cf_farmhouse', 100, 200, false)).toEqual([]);
});

it('leaves a house with one drawing as it is', () => {
  for (const name of ['building_cf_shed', 'toString', undefined]) {
    expect(litHousePicture(name, true)).toBeNull();
    expect(litHouseLights(name, 0, 0, true)).toEqual([]);
  }
});

it.each(['building_cf_farmhouse', 'building_cf_barn', 'building_country_house', 'building_country_house_rose'])('%s: every light sits in a window that the evening drawing lights', name => {
  const sprite = JSON.parse(readFileSync(new URL(`../../assets/buildings/${name}.sprite.json`, import.meta.url), 'utf8')) as {
    anchor: [number, number]; frames: Record<string, string[][]> };
  const [day, night] = [sprite.frames['base']![0]!, sprite.frames['on']![0]!], [ax, ay] = sprite.anchor;
  const lights = litHouseLights(name, 0, 0, true);
  expect(lights.length).toBeGreaterThan(0);
  for (const light of lights) {
    const x = ax + light.worldX, y = ay + light.worldY;
    // The bars of a window stay dark, so look at the pixel and its neighbours.
    const changed = [-1, 0, 1].some(dy => [-1, 0, 1].some(dx => day[y + dy]![x + dx] !== night[y + dy]![x + dx]));
    expect(changed, `${light.worldX},${light.worldY}`).toBe(true);
  }
  // Every window has its light: none of the changed pixels is far from all of them.
  for (let y = 0; y < day.length; y += 1) for (let x = 0; x < day[y]!.length; x += 1) {
    if (day[y]![x] !== night[y]![x]) expect(Math.min(...lights.map(l => Math.hypot(ax + l.worldX - x, ay + l.worldY - y))), `${x - ax},${y - ay}`).toBeLessThan(10);
  }
});

it('mirrors the lights with a mirrored house', () => {
  const [plain, mirrored] = [false, true].map(flip => litHouseLights('building_cf_farmhouse', 100, 200, true, flip).map(l => l.worldX - 100));
  expect(mirrored).toEqual(plain!.map(x => -x));
});
