import { paintSeaSquare } from '@orchard/terrain-painter';
import { describe, expect, it } from 'vitest';
import { DEEP_SEA_COLOR } from '@orchard/engine/ground-pictures';
import { SURVIVAL_BIOMES, type SurvivalBiome } from '@orchard/sim';
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';
import type { GroundTerrain } from '@orchard/engine/map-painting/ground-pictures';
import { fitMapPictures, mapPicturesIn, withMapPictures } from './map-pictures.js';
import type { WorldChunkSnapshot } from './materialize.js';
import { fitSeaPictures, seaPicture, seaPictureAt, seaSquareReader, seaSquares, type SeaSquare } from '@orchard/engine/map-painting/sea-pictures';
import type { WallTerrain } from '@orchard/engine/map-painting/wall-pictures';

const SIZE = 208, code = (biome: SurvivalBiome): number => SURVIVAL_BIOMES.indexOf(biome), image = { hash: 'a'.repeat(64), byteLength: 9, width: 512, height: 512 };
/** Open sea with an island of 8 x 8 tiles at 20..27. */
function island(change: (put: (x: number, y: number, biome: SurvivalBiome) => void) => void = () => undefined): WallTerrain {
  const biomes = new Uint8Array(SIZE * SIZE).fill(code('water')), put = (x: number, y: number, biome: SurvivalBiome): void => { biomes[y * SIZE + x] = code(biome); };
  for (let y = 20; y < 28; y += 1) for (let x = 20; x < 28; x += 1) put(x, y, y > 25 ? 'beach' : 'meadow');
  change(put);
  return { width: SIZE, height: SIZE, biomes, elevations: new Int16Array(SIZE * SIZE), dirtTerraces: new Uint8Array(SIZE * SIZE), authoredFarmland: new Uint8Array(SIZE * SIZE) } as unknown as WallTerrain;
}
/** Records without painting: what counts here is the key. */
const record = (square: SeaSquare): TerrainPicture => seaPicture(square, { sea: { pieces: [{ layer: 'sea', level: 0, x: 0, y: 0, w: 16, h: 16, sheetX: 0, sheetY: 0, solid: true }] } as never, shore: null }, [image]);
const all = (terrain: GroundTerrain): TerrainPicture[] => seaSquares(terrain, true).map(record);
const names = (squares: readonly { readonly squareX: number; readonly squareY: number }[]): string[] => squares.map(({ squareX, squareY }) => `${squareX},${squareY}`);

describe('painted sea of a map', () => {
  it('has a square everywhere there is water, and few names far out', () => {
    const squares = seaSquares(island()), deep = squares.filter(({ squareX, squareY }) => squareX > 5 || squareY > 5);
    expect(squares.length).toBe(13 * 13);
    expect(new Set(deep.map(({ key }) => key)).size).toBe(16);
    expect(seaSquareReader(island(put => { for (let y = 0; y < 64; y += 1) for (let x = 0; x < 64; x += 1) put(x, y, 'meadow'); }))(1, 1)).toBeNull();
  });

  it('has the colour far out that the fog of the game counts on', () => {
    const { sea } = paintSeaSquare(seaSquareReader(island())(10, 10)!.input)!, count = new Map<string, number>(), data = sea.data;
    for (let at = 0; at < data.length; at += 4) if (data[at + 3] === 255) { const colour = `#${[0, 1, 2].map(i => data[at + i]!.toString(16).padStart(2, '0')).join('')}`; count.set(colour, (count.get(colour) ?? 0) + 1); }
    expect([...count].sort((a, b) => b[1] - a[1])[0]![0]).toBe(DEEP_SEA_COLOR);
  });

  it('ends along the tiles beside land with a look of its own, and takes its climate', () => {
    const ash = island(put => { for (let y = 20; y < 28; y += 1) for (let x = 20; x < 28; x += 1) put(x, y, 'volcanic_ash'); }), square = seaSquareReader(ash)(1, 1)!;
    expect(square.input.own?.(0, 0)).toBe(true);
    expect(square.input.climate(30, 24)[3]).toBeGreaterThan(4);
    expect(seaSquareReader(island())(1, 1)!.input.own).toBeUndefined();
  });

  it('breaks on a cliff of stamps that stands in the water, and only there', () => {
    const cliffStamps = new Uint8Array(SIZE * SIZE), terrain = { ...island(), cliffStamps }, before = seaSquareReader(island())(1, 1)!, far = seaSquareReader(island())(8, 8)!;
    cliffStamps[28 * SIZE + 24] = cliffStamps[24 * SIZE + 24] = 1;
    const square = seaSquareReader(terrain)(1, 1)!;
    expect([square.input.standing?.(24, 28), square.input.standing?.(24, 24), square.input.standing?.(-1, 0)]).toEqual([true, false, false]);
    expect(square.key).not.toBe(before.key);
    expect(seaSquareReader(terrain)(8, 8)!.key).toBe(far.key);
  });

  it('stays while the map stays, one picture for many places', () => {
    const terrain = island(), pictures = all(terrain), few = [...new Map(pictures.map(picture => [picture.key, picture])).values()];
    expect(fitSeaPictures(terrain, few, true)).toEqual({ pictures, older: [], stale: [] });
    expect(few.length).toBeLessThan(80);
    expect(seaPictureAt(few[0]!, few[0]!)).toBe(few[0]);
    // Without any painted sea the map keeps its water tiles, and nobody is told to paint.
    expect(fitMapPictures(terrain, []).sea).toEqual({ pictures: [], older: [], stale: [] });
  });

  it('keeps the water round a change, out of date in its depth, and only loses the square whose shore changed', () => {
    const before = island(), fit = fitSeaPictures(island(put => { put(40, 40, 'beach'); }), all(before), true);
    expect(names(fit.stale)).toEqual(['2,2']);
    expect(names(fit.older)).toEqual(expect.arrayContaining(['1,2', '2,1', '3,3']));
    expect(fit.pictures.length).toBe(13 * 13 - 1);
  });

  it('misses a picture beside the water only where the painter has one', () => {
    // Low ground has a rim of the water; a high bank keeps it away from the ground behind.
    const land = island(put => { for (let y = 0; y < 32; y += 1) for (let x = 0; x < 32; x += 1) put(x, y, 'meadow'); });
    const high = { ...land, elevations: new Int16Array(SIZE * SIZE).map((_, at) => at < SIZE * 32 && at % SIZE < 32 && (at % SIZE > 27 || at >= SIZE * 28) ? 2 : 0) };
    const missed = (terrain: WallTerrain, x: number, y: number): readonly unknown[] => fitSeaPictures(terrain, all(terrain).filter(({ squareX, squareY }) => squareX !== x || squareY !== y), true).stale;
    expect([land, high].map(terrain => seaSquareReader(terrain, true)(1, 1)?.certain)).toEqual([false, false]);
    expect([missed(land, 1, 1), missed(high, 1, 1), missed(high, 2, 1)]).toEqual([[{ squareX: 1, squareY: 1 }], [], [{ squareX: 2, squareY: 1 }]]);
  });

  it('goes through a publication', () => {
    const terrain = island(), pictures = all(terrain), { snapshot, fit } = withMapPictures({ terrain, records: [] } as unknown as WorldChunkSnapshot, pictures);
    expect(fit.sea.pictures.length).toBe(pictures.length);
    expect(mapPicturesIn([snapshot]).filter(({ painter }) => painter === 'sea')).toEqual(pictures);
  });
});
