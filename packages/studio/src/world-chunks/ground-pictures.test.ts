import { describe, expect, it } from 'vitest';
import { SURVIVAL_BIOMES, type SurvivalBiome } from '@orchard/sim';
import { terrainPictureRecord, type TerrainPicture } from '@orchard/sim/terrain-pictures';
import { fitGroundPictures, groundPicture, groundSquareReader, groundSquares, type GroundSquare, type GroundTerrain } from './ground-pictures.js';
import { mapPicturesIn, withMapPictures } from './map-pictures.js';
import { groundSquareKey } from '@orchard/terrain-painter';
import type { WorldChunkSnapshot } from './materialize.js';

type Tile = readonly [x: number, y: number];
const SIZE = 64, code = (biome: SurvivalBiome): number => SURVIVAL_BIOMES.indexOf(biome);
/** An island of meadow in the sea, 40 x 40 tiles, with whatever `change` puts on it. */
function island(change: (at: { biome(tile: Tile, name: SurvivalBiome): void; level(tile: Tile, value: number): void; field(tile: Tile): void }) => void = () => undefined): GroundTerrain {
  const cells = SIZE * SIZE, biomes = new Uint8Array(cells).fill(code('water')), elevations = new Int16Array(cells), authoredFarmland = new Uint8Array(cells);
  for (let y = 12; y < 52; y += 1) for (let x = 12; x < 52; x += 1) biomes[y * SIZE + x] = code('meadow');
  change({ biome: ([x, y], name) => { biomes[y * SIZE + x] = code(name); }, level: ([x, y], value) => { elevations[y * SIZE + x] = value; }, field: ([x, y]) => { authoredFarmland[y * SIZE + x] = 1; } });
  return { width: SIZE, height: SIZE, biomes, elevations, dirtTerraces: new Uint8Array(cells), authoredFarmland };
}
/** A record for a square without painting it: what counts here is the key. */
const painted = (square: GroundSquare): TerrainPicture => groundPicture(square, { pieces: [{ layer: 'ground', level: 0, x: 0, y: 0, w: 16, h: 16, sheetX: 0, sheetY: 0 }] }, { hash: 'a'.repeat(64), byteLength: 9, width: 512, height: 512 });
const names = (squares: readonly { readonly squareX: number; readonly squareY: number }[]): string[] => squares.map(({ squareX, squareY }) => `${squareX},${squareY}`);

describe('painted ground of a map', () => {
  it('has a square for land and its shore, none for the open sea or beside ash and lava', () => {
    expect(names(groundSquares(island()))).toHaveLength(16);
    const small = island(({ biome }) => { for (let y = 12; y < 52; y += 1) for (let x = 12; x < 52; x += 1) if (x >= 28 || y >= 28) biome([x, y], 'water'); });
    expect(names(groundSquares(small))).toEqual(['0,0', '1,0', '0,1', '1,1']);
    // Five tiles away the painter still sees the ash.
    const ash = groundSquareReader(island(({ biome }) => { biome([36, 24], 'volcanic_ash'); }));
    expect([ash(1, 1), ash(2, 1), ash(0, 1)?.key === undefined]).toEqual([null, null, false]);
  });

  it('keeps the green of today below cliffs, and no water in the air at a rim', () => {
    const reader = groundSquareReader(island(({ biome, level }) => { biome([20, 20], 'highland'); level([20, 20], 1); biome([24, 24], 'freshwater'); level([24, 24], 1); biome([28, 28], 'freshwater'); }));
    const { kind } = reader(1, 1)!.input;
    expect([kind(20, 20), kind(24, 24), kind(28, 28), kind(0, 0)]).toEqual(['grass', 'grass', 'fresh', 'sea']);
  });

  it('lets the sea run on under a quay and a pier, and paints no beach round them', () => {
    const family = (id: string) => [{ slot: 'surface', family: id }] as never, tiles: [number, number, string | null][] = [];
    // A quay three deep on the west shore with a pier into the sea, a yard beside the sea, and old paving without a family on posts.
    for (let y = 20; y < 26; y += 1) for (let x = 12; x < 15; x += 1) tiles.push([x, y, 'village_worn']);
    for (let x = 6; x < 12; x += 1) tiles.push([x, 22, 'village_deck']);
    tiles.push([12, 40, 'village_yard'], [6, 30, null]);
    const terrain = { ...island(({ biome }) => { for (const [x, y] of tiles) biome([x, y], 'paving'); biome([12, 19], 'beach'); }),
      cellParts: new Map(tiles.flatMap(([x, y, id]) => id === null ? [] : [[y * SIZE + x, family(id)] as const])) };
    const { kind } = groundSquareReader(terrain)(0, 1)!.input;
    expect([kind(8, 22), kind(12, 22), kind(13, 23), kind(6, 30)]).toEqual(['sea', 'sea', 'sea', 'sea']);
    // Beside dry land: that land's ground. Out of reach of the sea, or not made for it: the grass of the place, as before.
    expect([kind(12, 20), kind(14, 24), kind(12, 40)]).toEqual(['sand', 'grass', 'grass']);
  });

  it('lets a brook run on under planks', () => {
    const planks = 22 * SIZE + 41, terrain = { ...island(({ biome }) => { for (let y = 20; y < 25; y += 1) biome([41, y], y === 22 ? 'paving' : 'freshwater'); biome([44, 22], 'paving'); }),
      cellParts: new Map([[planks, [{ slot: 'water', exact: { frame: 4 } }] as never], [planks + 3, [{ slot: 'water', exact: { frame: 4 } }] as never]]) };
    const { kind } = groundSquareReader(terrain)(2, 1)!.input;
    // The second tile has no water beside it to run on from.
    expect([kind(41, 21), kind(41, 22), kind(41, 23), kind(44, 22)]).toEqual(['fresh', 'fresh', 'fresh', 'grass']);
  });

  it('keeps every picture while the map stays, and only loses those near a change', () => {
    const before = island(), pictures = groundSquares(before).map(painted);
    expect(fitGroundPictures(before, pictures)).toEqual({ pictures, older: [], stale: [] });
    const { pictures: kept, stale } = fitGroundPictures(island(({ biome }) => { biome([40, 24], 'beach'); }), pictures);
    expect(names(stale)).toEqual(['2,1']); expect(kept).toHaveLength(15);
    // One tile beside the border of two squares belongs to both, and so does a field.
    expect(names(fitGroundPictures(island(({ field }) => { field([33, 24]); }), pictures).stale)).toEqual(['1,1', '2,1']);
    // Undone: the old pictures fit again.
    expect(fitGroundPictures(island(), kept).stale).toHaveLength(1);
  });

  it('keeps the picture of an older painter as long as the map under it is the same, and prefers a new one', () => {
    const terrain = island(), squares = groundSquares(terrain), before = squares.map(square => ({ ...painted(square), version: 1, key: groundSquareKey(square.input, 1)! }));
    expect(before[0]!.key).not.toBe(squares[0]!.key);
    const same = fitGroundPictures(terrain, before);
    expect([same.pictures, names(same.older), same.stale]).toEqual([before, names(squares), []]);
    const changed = fitGroundPictures(island(({ biome }) => { biome([40, 24], 'beach'); }), before);
    expect([names(changed.stale), changed.pictures.length, changed.older.length]).toEqual([['2,1'], 15, 15]);
    const first = painted(squares[0]!), mixed = fitGroundPictures(terrain, [...before, first]);
    expect([mixed.pictures[0], mixed.older.length]).toEqual([first, 15]);
  });

  it('says nothing about a map that has no pictures', () => {
    expect(fitGroundPictures(island(), [])).toEqual({ pictures: [], older: [], stale: [] });
    const snapshot = { terrain: island(), records: [] } as unknown as WorldChunkSnapshot;
    expect(withMapPictures(snapshot, []).snapshot).toBe(snapshot);
  });

  it('goes into the records of the map and comes back out of them', () => {
    const terrain = island(), pictures = groundSquares(terrain).map(painted), other = { kind: 'transition', ordinal: 0, tileX: 0, tileY: 0, value: {} };
    const { snapshot, fit } = withMapPictures({ terrain, records: [other] } as unknown as WorldChunkSnapshot, pictures);
    expect(snapshot.records).toEqual([other, ...pictures.map(terrainPictureRecord)]); expect(fit.stale).toEqual([]);
    expect(mapPicturesIn([{ records: snapshot.records }])).toEqual(pictures);
    // Pictures of an unknown painter and records of a later form are left out.
    const other_ = terrainPictureRecord({ ...pictures[0]!, painter: 'clouds' }, 0), later = { ...other_, value: { ...(other_.value as object), schema: 2 } };
    expect(mapPicturesIn([{ records: [other_, later] }])).toEqual([]);
  });
});
