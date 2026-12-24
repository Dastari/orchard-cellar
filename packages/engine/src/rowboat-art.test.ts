import { readFileSync } from 'node:fs';
import { itemDefinition } from '@orchard/sim/item-containers';
import { expect, it } from 'vitest';
import { boatRiderLayerMaximumRows, boatRiderOffset, boatStroke, boatTravelBob, horseFrameForDirection } from './overworld-art.js';

interface Sprite {
  readonly name: string;
  readonly size: readonly [number, number];
  readonly anchor: readonly [number, number];
  readonly frames: Readonly<Record<string, readonly (readonly string[])[]>>;
  readonly sourcePalette: Readonly<Record<string, string>>;
}

function sprite(path: string): Sprite {
  return JSON.parse(readFileSync(new URL(`../../assets/${path}.sprite.json`, import.meta.url), 'utf8')) as Sprite;
}

const boat = sprite('props/vehicle_cf_boat');
const rider = sprite('characters/rider_cf_base');
const facings = ['right', 'left', 'up', 'down'] as const;

/** First and last column of the longest unbroken row: the hull, without rings on the water, rope or oars. */
function hullWidth(grid: readonly string[]): number {
  return Math.max(...grid.flatMap(row => row.split(/\.+/).map(run => run.length)));
}
const pixels = (grid: readonly string[]): number => grid.join('').replaceAll('.', '').length;

it('has a whole boat for whoever leaves it, and two parts around whoever sits in it', () => {
  expect(itemDefinition('boat')?.iconKey).toBe(boat.name);
  // The boat turns round the middle of its picture, so the anchor has to be there.
  expect(boat.anchor).toEqual(boat.size.map(side => side / 2));
  for (const facing of facings) {
    expect(boat.frames[facing === 'right' ? 'base' : facing], facing).toHaveLength(4);
    for (const part of [`rest_${facing}`, `front_rest_${facing}`]) expect(boat.frames[part], part).toHaveLength(1);
    for (const part of [`row_${facing}`, `front_row_${facing}`]) expect(boat.frames[part], part).toHaveLength(6);
  }
});

it('is one boat: what lies at the quay is as long as what the player rows', () => {
  const length = hullWidth(boat.frames.base![0]!);
  // The boat is 39 long; its painter hangs over the bow.
  expect(length).toBeGreaterThan(36);
  expect(length).toBeLessThan(45);
  for (const [path, group] of [
    ['village/prop_village_rowboat_red', 'idle'], ['village/prop_village_rowboat_blue', 'idle'],
    ['village/prop_village_boat_ashore', 'base'], ['village/prop_village_boat_upturned', 'base'],
    ['prop_willow_black_boat', 'base'],
  ] as const) {
    expect(Math.abs(hullWidth(sprite(`props/${path}`).frames[group]![0]!) - length), path).toBeLessThanOrEqual(3);
  }
});

it('rows calmly: every picture of the stroke stays for two frames and the oars never jump', () => {
  expect(Array.from({ length: 13 }, (_, frame) => boatStroke(frame))).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 0]);
  expect(boatStroke(-1)).toBe(5);
  for (const facing of facings) {
    expect(new Set(boat.frames[`front_row_${facing}`]!.map(grid => grid.join('\n'))).size, facing).toBe(6);
  }
});

it.each(facings)('keeps the %s rider inside the boat through the whole stroke', facing => {
  const pose = rider.frames.mount![horseFrameForDirection(facing, false, 0, true)]!;
  const visible = pose.slice(0, boatRiderLayerMaximumRows(facing, false, 0));
  const bottom = visible.findLastIndex(row => /[^.]/.test(row));
  for (let frame = 0; frame < 12; frame += 1) {
    const offset = boatRiderOffset(facing, true, frame), stroke = boatStroke(frame);
    const behind = boat.frames[`row_${facing}`]![stroke]!, before = boat.frames[`front_row_${facing}`]![stroke]!;
    const seat = boat.anchor[1] + offset.y + bottom - rider.anchor[1], middle = boat.anchor[0] + offset.x;
    // Boat, not water, lies under the rider, and the near side comes after them.
    const under = (grid: readonly string[]): string => grid[seat]!.slice(middle - 2, middle + 3);
    const both = [...under(behind)].map((colour, at) => colour === '.' ? under(before)[at]! : colour).join('');
    expect(both, `frame ${frame}`).toMatch(/^[^.]{5}$/);
    expect(pixels(before)).toBeGreaterThan(100);
    // The rider goes up and down with the hull.
    expect(offset.y + boatTravelBob(true, frame)).toBe(boatRiderOffset(facing).y);
  }
});
