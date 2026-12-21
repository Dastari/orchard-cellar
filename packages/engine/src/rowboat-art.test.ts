import { readFileSync } from 'node:fs';
import { itemDefinition } from '@orchard/sim/item-containers';
import { expect, it } from 'vitest';
import { boatRiderLayerMaximumRows, boatRiderOffset, boatTravelBob, horseFrameForDirection } from './overworld-art.js';

function sprite(path: string) {
  return JSON.parse(readFileSync(new URL(`../../assets/${path}.sprite.json`, import.meta.url), 'utf8')) as {
    name: string;
    size: [number, number];
    anchor: [number, number];
    fps: number;
    frames: Record<string, string[][]>;
  };
}

const boat = sprite('props/vehicle_cf_boat');
const rider = sprite('characters/rider_cf_base');

it('keeps the Wooden Boat preview and village prop on the playable hull', () => {
  expect(itemDefinition('boat')?.iconKey).toBe(boat.name);
  expect(boat.size).toEqual([48, 48]);
  expect(boat.anchor).toEqual([24, 24]);
  expect(boat.fps).toBe(8);
  expect(boat.frames.left).toEqual(boat.frames.base!.map(grid => grid.map(row => [...row].reverse().join(''))));
});

// Brass rowlock caps on the resting hull, before the travel bob.
for (const [facing, lockY, lockXs] of [
  ['right', 32, [19]], ['left', 32, [27]],
  ['up', 18, [13, 33]], ['down', 12, [13, 33]],
] as const) {
  it(`keeps the ${facing} rider seated through all four phases of the stroke`, () => {
    const frames = boat.frames[facing === 'right' ? 'base' : facing]!;
    expect(frames).toHaveLength(4);
    const pose = rider.frames.mount![horseFrameForDirection(facing, false, 0, true)]!;
    const visible = pose.slice(0, boatRiderLayerMaximumRows(facing, false, 0));
    const bottom = visible.findLastIndex(row => /[^.]/.test(row));
    const strokes = new Set<string>();
    for (const [tick, grid] of frames.entries()) {
      const offset = boatRiderOffset(facing, true, tick);
      const seat = boat.anchor[1] + offset.y + bottom - rider.anchor[1] + 1;
      // Exposed wood immediately below the boots (side) or cropped waist (end).
      const center = boat.anchor[0] + offset.x;
      expect(grid[seat]!.slice(center - 1, center + 1)).toMatch(/^[3-8]{2}$/);
      const bob = boatTravelBob(true, tick);
      for (const x of lockXs) expect(grid[lockY + bob]!.slice(x, x + 2)).toBe('rr');
      // Compare the blades outside the hull, ignoring foam and vertical travel.
      const blades = grid.slice(bob, bob + 45).map(row => row.slice(0, 12) + row.slice(-12));
      strokes.add(blades.join('').replace(/[wx]/g, '.'));
    }
    expect(strokes.size).toBe(4);
  });
}
