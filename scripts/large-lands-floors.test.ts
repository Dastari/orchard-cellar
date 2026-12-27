import { describe, expect, it } from 'vitest';
import type { MapDocumentV3 } from '@orchard/sim';
import { LAND_GROUNDS } from '@orchard/terrain-painter';
import { curvedWays } from './large-lands/curves.js';
import { floorOf, HARD } from './large-lands/floors.js';
import { noiseField, type Corner } from './large-lands/plan.js';
import { thingsOnLand } from './large-lands/things.js';
import { wildOnLand } from './large-lands/wild.js';

const far = ([ax, ay]: Corner, [bx, by]: Corner): number => Math.hypot(ax - bx, ay - by), nearest = (line: readonly Corner[], at: Corner): number => Math.min(...line.map((point) => far(point, at)));
/** The sharpest turn of a line, in degrees, seen over three tiles each way. */
const turn = (line: readonly Corner[]): number => Math.max(...line.slice(3, -3).map((at, n) => { const before = line[n]!, after = line[n + 6]!, a = Math.atan2(at[1] - before[1], at[0] - before[0]), b = Math.atan2(after[1] - at[1], after[0] - at[0]), one = Math.abs(a - b); return Math.min(one, 2 * Math.PI - one) * 180 / Math.PI; }));

describe('a way of the draft', () => {
  const road: readonly Corner[] = [[0, 0], [30, 0], [50, 20], [50, 60], [80, 60]], side: readonly Corner[] = [[40, 10], [40, 40]];
  it('has no hard corner, and stays near its planned line and at its ends', () => {
    const [soft] = curvedWays([road]) as [Corner[]]; expect(turn(soft)).toBeLessThan(40); expect(soft[0]).toEqual([0, 0]); expect(far(soft.at(-1)!, [80, 60])).toBeLessThan(1e-6);
    const [plain] = curvedWays([[[0, 0], [30, 0], [50, 20]]]) as [Corner[]]; expect(turn(plain)).toBeLessThan(25);
    for (const corner of road) expect(nearest(soft, corner)).toBeLessThan(2.7);
  });
  it('still meets the way it ended on', () => { // Lines have a point on every tile, so half a tile is the nearest one can ask for.
    const [soft, other] = curvedWays([[[0, 0], [30, 0], [30, 40]], [[30, 0], [60, 0]]]) as [Corner[], Corner[]]; expect(nearest(soft, [30, 0])).toBeGreaterThan(.8); expect(nearest(soft, other[0]!)).toBeLessThan(.6); expect(nearest(curvedWays([road, side])[0]!, curvedWays([road, side])[1]![0]!)).toBeLessThan(.6); });
  it('comes back to a place it has to hit', () => { expect(nearest(curvedWays([road], [[50, 60]])[0]!, [50, 60])).toBeLessThan(.3); });
});

describe('the ground of a drafted land', () => {
  const noise = noiseField(1225), kinds = (biome: string): Map<string | null, number> => { const count = new Map<string | null, number>(); for (let y = 0; y < 200; y += 2) for (let x = 0; x < 200; x += 2) { const floor = floorOf(biome, { x, y, water: 30, way: 30, wood: 30, noise }); count.set(floor, (count.get(floor) ?? 0) + 1); } return count; };
  it('is known to the painter', () => { for (const biome of ['tall forest', 'moor', 'green', 'swamp', 'jungle', 'mushroom', 'desert', 'snow', 'volcanic', 'ethereal', 'desolate']) for (const floor of kinds(biome).keys()) if (floor !== null) expect(LAND_GROUNDS).toContain(floor); for (const biome of ['swamp', 'jungle', 'mushroom', 'desert', 'snow', 'volcanic', 'ethereal', 'desolate']) { const own = kinds(biome).get(null)! / 10_000; expect(own, biome).toBeGreaterThan(.3); expect(own, biome).toBeLessThan(.95); }
    for (const floor of HARD) expect(LAND_GROUNDS).toContain(floor); });
  it('is dark in the old wood, with light in few places only', () => { const count = kinds('tall forest'), all = 10_000; expect(count.get('leaffloor')! / all).toBeGreaterThan(.35); expect(count.get('sunny')! / all).toBeLessThan(.15); expect(count.get('sunny')).toBeGreaterThan(0); });
  it('stays as the biome has it where nothing is said', () => { expect(floorOf('nowhere', { x: 1, y: 1, water: 9, way: 9, wood: 9, noise })).toBeNull(); });
});

/** Forty tiles of each ground side by side, with the sea in the south. */
const WIDTH = 160, HEIGHT = 70, SEA = 60, FLOORS = ['leaffloor', 'sunny', 'lawn', 'dry'] as const;
const land = (biome: 'forest' | 'meadow'): MapDocumentV3 => {
  const cells: Record<string, MapDocumentV3['cells'][string]> = {};
  for (let y = 0; y < SEA; y += 1) for (let x = 0; x < WIDTH; x += 1) cells[`${x},${y}`] = { surface: y >= SEA - 3 ? 'sand' : 'grass', biome: y >= SEA - 3 ? 'beach' : biome, parts: [{ slot: 'land', family: 'green' }, ...(y >= SEA - 3 ? [] : [{ slot: 'ground', family: FLOORS[Math.floor(x / 40)]! }])] } as MapDocumentV3['cells'][string];
  return { width: WIDTH, height: HEIGHT, cells, transitions: [], objects: [], prefabs: [] } as unknown as MapDocumentV3;
};
describe('what grows', () => {
  const inStrip = (x: number, n: number): boolean => x >= n * 40 + 3 && x < n * 40 + 37;
  it('goes by the ground: old trees and fallen trunks on leaves, none in a clearing', () => {
    const wood = wildOnLand(land('forest'), () => 'wood', []), trees = (n: number): number => wood.filter(({ piece: { asset, tileX, tileY } }) => tileY < SEA - 3 && asset.startsWith('prop_north_tree_') && inStrip(tileX, n)).length;
    expect(trees(0)).toBeGreaterThan(40); expect(trees(1)).toBe(0); expect(wood.some(({ piece: { asset, tileX } }) => inStrip(tileX, 0) && asset === 'prop_north_trunk')).toBe(true);
  });
  it('keeps driftwood on the beach, and reaches the meadow in drifts of one kind', () => {
    const shore = wildOnLand(land('meadow'), () => 'shore', []), drift = shore.filter(({ piece: { asset } }) => asset === 'prop_north_drift'); expect(drift.length).toBeGreaterThan(0); for (const { piece: { tileY } } of drift) expect(tileY).toBeGreaterThanOrEqual(SEA - 3);
    const plants = shore.filter(({ piece: { solid, tileY } }) => !solid && tileY < SEA - 20); expect(plants.length).toBeGreaterThan(100);
    const alike = plants.filter(({ piece }) => plants.some(({ piece: other }) => other !== piece && other.asset === piece.asset && Math.hypot(other.tileX - piece.tileX, other.tileY - piece.tileY) < 3)); expect(alike.length / plants.length).toBeGreaterThan(.6);
  });
  it('stands in rows in an orchard', () => {
    const apples = thingsOnLand(land('meadow'), 1, () => true, []).filter(({ tileX, kind }) => inStrip(tileX, 2) && kind.startsWith('tree')); expect(apples.length).toBeGreaterThan(40);
    for (const { kind, tileY } of apples) { expect(kind).toBe('tree_apple'); expect(tileY % 4).toBe(0); }
  });
});
