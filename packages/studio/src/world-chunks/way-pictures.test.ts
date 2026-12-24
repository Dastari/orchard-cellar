import { describe, expect, it } from 'vitest';
import { cellPartIsPainted, MADE_WAY_LAND, MADE_WAYS, SURVIVAL_BIOMES, type CellPart } from '@orchard/sim';
import { GROUND_WAYS } from '@orchard/terrain-painter';
import { groundSquares, groundTiles, paintGround, type GroundTerrain } from '@orchard/engine/map-painting/ground-pictures';
import { PAINT_SETS } from '../tools/paint/sets.js';

const SIZE = 48, biome = (name: string) => SURVIVAL_BIOMES.indexOf(name as (typeof SURVIVAL_BIOMES)[number]), at = (x: number, y: number) => y * SIZE + x;
const land = (name: string, ways: readonly (readonly [x: number, y: number, way: string])[] = [], other: readonly (readonly [number, string])[] = []): GroundTerrain => {
  const biomes = new Uint8Array(SIZE * SIZE).fill(biome(name)); for (const [x, own] of other) for (let y = 0; y < SIZE; y += 1) biomes[at(x, y)] = biome(own);
  return { width: SIZE, height: SIZE, biomes, elevations: new Int16Array(SIZE * SIZE), dirtTerraces: new Uint8Array(SIZE * SIZE), authoredFarmland: new Uint8Array(SIZE * SIZE),
    cellParts: new Map(ways.map(([x, y, way]) => [at(x, y), [{ slot: `path:${way}`, family: MADE_WAY_LAND }] as readonly CellPart[]] as const)) };
};
const middle = (terrain: GroundTerrain) => groundSquares(terrain).find(({ squareX, squareY }) => squareX === 1 && squareY === 1)!;

describe('ways of basalt and ash on a map', () => {
  it('are painted parts, known to painter, map and brush by the same names', () => {
    const names = MADE_WAYS.map(({ id }) => id);
    expect(names).toEqual([...GROUND_WAYS]);
    for (const name of names) { expect(cellPartIsPainted(`path:${name}`), name).toBe(true); expect(PAINT_SETS.find(({ id }) => id === name)).toMatchObject({ job: 'path', sample: { way: name } }); }
  });

  it('reach the painter on ash and on meadow, and never on water or lava', () => {
    const row = Array.from({ length: SIZE }, (_, x) => [x, 24, 'ashway'] as const);
    for (const name of ['volcanic_ash', 'meadow']) {
      const bare = middle(land(name)), laid = middle(land(name, row)); expect(laid.key, name).not.toBe(bare.key);
      const before = paintGround(bare), after = paintGround(laid); expect(after.pieces).toEqual(before.pieces); expect(Buffer.compare(Buffer.from(after.data.buffer), Buffer.from(before.data.buffer)), name).not.toBe(0);
    }
    const tiles = groundTiles(land('volcanic_ash', row, [[20, 'lava'], [28, 'water'], [36, 'freshwater']]), true);
    expect([19, 20, 28, 36, 40].map(x => tiles.way(x, 24))).toEqual(['ashway', null, null, null, 'ashway']); expect(tiles.way(19, 25)).toBeNull();
  }, 60_000);
});
