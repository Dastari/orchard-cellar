import { describe, expect, it } from 'vitest';
import { cellPartIsPainted, SURVIVAL_BIOMES, type CellPart } from '@orchard/sim';
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';
import { planTrail, windingLine } from '@orchard/sim/way-up';
import { fitGroundPictures, groundPicture, groundSquares, paintGround, TRAIL_SLOT, type GroundTerrain } from '@orchard/engine/map-painting/ground-pictures';
import { wallSquares, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';

const SIZE = 64, trodden: readonly CellPart[] = [{ slot: TRAIL_SLOT, family: 'any' }];
/** Meadow from shore to shore, with a trail on the named tiles. */
const meadow = (trail: readonly (readonly [number, number])[] = []): GroundTerrain => ({
  width: SIZE, height: SIZE, biomes: new Uint8Array(SIZE * SIZE).fill(SURVIVAL_BIOMES.indexOf('meadow')), elevations: new Int16Array(SIZE * SIZE), dirtTerraces: new Uint8Array(SIZE * SIZE),
  authoredFarmland: new Uint8Array(SIZE * SIZE), cellParts: new Map(trail.map(([x, y]) => [y * SIZE + x, trodden] as const)),
});
const names = (squares: readonly { readonly squareX: number; readonly squareY: number }[]): string[] => squares.map(({ squareX, squareY }) => `${squareX},${squareY}`);

describe('trodden trails of a map', () => {
  it('are a painted part of a tile', () => { expect(cellPartIsPainted(TRAIL_SLOT)).toBe(true); });

  it('ask for new pictures only where they run', () => {
    const pictures: TerrainPicture[] = groundSquares(meadow()).map(square => groundPicture(square, { pieces: [] }, { hash: 'a'.repeat(64), byteLength: 9, width: 512, height: 512 }));
    const near = (...trail: (readonly [number, number])[]): string[] => names(fitGroundPictures(meadow(trail), pictures).stale);
    expect(near([24, 24], [25, 24], [26, 24])).toEqual(['1,1']);
    // A trail that ends beside a border shows on the other side too.
    expect(near([30, 24], [31, 24])).toEqual(['1,1', '2,1']);
    // Taken away again: every picture fits.
    expect(near()).toEqual([]);
  });

  it('are painted over the ground of their tiles', () => {
    const at = (terrain: GroundTerrain) => paintGround(groundSquares(terrain).find(({ squareX, squareY }) => squareX === 1 && squareY === 1)!);
    const trail = Array.from({ length: 16 }, (_, x) => [16 + x, 24] as const), before = at(meadow()), after = at(meadow(trail));
    expect(after.key).not.toBe(before.key);
    expect(after.pieces).toEqual(before.pieces);
    const rows = new Set<number>();
    for (let i = 0; i < after.data.length; i += 1) if (after.data[i] !== before.data[i]) rows.add(Math.floor(i / 4 / 512 / 32));
    expect(rows.has(8)).toBe(true);
    expect([...rows].every(row => row >= 7 && row <= 9)).toBe(true);
  });

  it('take the worn edges off a winding way they run over, and give its cliffs a new picture', () => {
    const size = 48, cells = size * size, elevations = new Int16Array(cells), at = (x: number, y: number) => y * size + x;
    for (let y = 6; y < 33; y += 1) for (let x = 3; x < 46; x += 1) elevations[at(x, y)] = 4;
    const line = windingLine({ tileX: 22, tileY: 33 }, { steps: 4, across: 14 }), plan = planTrail({ width: size, height: size, elevationAt: (x, y) => elevations[at(x, y)] ?? 0 }, line);
    if ('refused' in plan) throw new Error(plan.refused);
    for (const { tileX, tileY, elevation } of plan.cells) elevations[at(tileX, tileY)] = elevation;
    const none = new Uint8Array(cells), terrain = (cellParts: ReadonlyMap<number, unknown>) => ({ cellParts, spaceId: 1, seed: 1, version: 1, width: size, height: size, biomes: new Uint8Array(cells).fill(SURVIVAL_BIOMES.indexOf('meadow')), blocked: none, horseJumpableTerrain: none, elevations,
      dirtTerraces: none, dirtCliffRoles: none, authoredFarmland: none, cliffFamilies: none, defaultCliffFamily: 'stone_1', terrainTransitions: plan.transitions }) as unknown as WallTerrain;
    // The trail runs in the middle row of the ledge, one row behind its front.
    const bare = wallSquares(terrain(new Map())), walked = wallSquares(terrain(new Map(line.map(({ tileX, tileY }) => [at(tileX, tileY - 1), [{ slot: TRAIL_SLOT, family: 'any' }]]))));
    const ways = (squares: typeof bare) => squares.flatMap(({ input }) => input.ways ?? []);
    expect(ways(bare).length).toBeGreaterThan(0);
    expect(ways(bare).some(({ plain }) => plain)).toBe(false);
    expect(ways(walked).every(({ plain }) => plain)).toBe(true);
    expect(ways(walked)).toHaveLength(ways(bare).length);
    const key = (squares: typeof bare) => squares.find(({ squareX, squareY }) => squareX === 1 && squareY === 1)!.key;
    expect(key(walked)).not.toBe(key(bare));
  }, 60_000);
});
