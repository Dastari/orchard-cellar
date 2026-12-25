import { describe, expect, it } from 'vitest';
import { SURVIVAL_BIOMES, cliffFamilyIndex, type SurvivalBiome, type TerrainTransition } from '@orchard/sim';
import { terrainPictureRecord, type TerrainPicture } from '@orchard/sim/terrain-pictures';
import { groundPicture, groundSquares } from '@orchard/engine/map-painting/ground-pictures';
import { fitMapPictures, mapPicturesIn, withMapPictures } from './map-pictures.js';
import type { WorldChunkSnapshot } from './materialize.js';
import { wallPainter, wallPicture, wallSquareReader, wallSquares, type WallSquare, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';
import { wallStrips } from '@orchard/engine/wall-pictures';

const SIZE = 96, code = (biome: SurvivalBiome): number => SURVIVAL_BIOMES.indexOf(biome), image = { hash: 'a'.repeat(64), byteLength: 9, width: 512, height: 512 };
interface Pen { biome(x: number, y: number, name: SurvivalBiome): void; level(x: number, y: number, value: number): void; family(x: number, y: number, name: string): void; field(x: number, y: number): void }
/** Meadow with a hill of 10 x 6 tiles (map tiles 36..45 by 37..42), drawn one row further north, and a stair in the middle of its south side. */
function hill(change: (pen: Pen) => void = () => undefined, more: Partial<TerrainTransition>[] = []): WallTerrain {
  const cells = SIZE * SIZE, biomes = new Uint8Array(cells).fill(code('meadow')), elevations = new Int16Array(cells), cliffFamilies = new Uint8Array(cells), authoredFarmland = new Uint8Array(cells), at = (x: number, y: number) => y * SIZE + x;
  for (let y = 37; y < 43; y += 1) for (let x = 36; x < 46; x += 1) elevations[at(x, y)] = 1;
  change({ biome: (x, y, name) => { biomes[at(x, y)] = code(name); }, level: (x, y, value) => { elevations[at(x, y)] = value; },
    family: (x, y, name) => { cliffFamilies[at(x, y)] = cliffFamilyIndex(name as never); }, field: (x, y) => { authoredFarmland[at(x, y)] = 1; } });
  const stair = { contourLevel: 1, kind: 'slope', direction: 'up', lowerTileX: 40, lowerTileY: 43, upperTileX: 40, upperTileY: 42 };
  return { width: SIZE, height: SIZE, biomes, elevations, dirtTerraces: new Uint8Array(cells), authoredFarmland, cliffFamilies, defaultCliffFamily: 'stone_1', terrainTransitions: [stair, ...more.map(part => ({ ...stair, ...part }))] as TerrainTransition[] };
}
const names = (squares: readonly { readonly squareX: number; readonly squareY: number }[]): string[] => squares.map(({ squareX, squareY }) => `${squareX},${squareY}`);
/** A record without painting: what counts here is the key. */
const walls = (square: WallSquare): TerrainPicture => wallPicture(square, { pieces: [{ layer: 'cap', level: 1, x: 0, y: 0, w: 1, h: 1, sheetX: 0, sheetY: 0 }] }, image);
const everything = (terrain: WallTerrain): TerrainPicture[] => [
  ...groundSquares(terrain, true).map(square => groundPicture(square, { pieces: [{ layer: 'ground', level: 0, x: 0, y: 0, w: 16, h: 16, sheetX: 0, sheetY: 0 }] }, image)), ...wallSquares(terrain).map(walls)];

describe('painted cliffs of a map', () => {
  it('knows the squares near a hill on the screen grid, and which of them surely hold a wall', () => {
    const squares = wallSquares(hill());
    expect(names(squares)).toEqual(['1,1', '2,1', '3,1', '1,2', '2,2', '3,2', '1,3', '2,3', '3,3']);
    expect(names(squares.filter(({ certain }) => certain))).toEqual(['2,2']);
    expect(squares.find(({ squareX, squareY }) => squareX === 2 && squareY === 2)!.input.stairs).toEqual([{ level: 1, x: 40, y: 43 }]);
    expect(wallSquares(hill(({ level }) => { for (let y = 37; y < 43; y += 1) for (let x = 36; x < 46; x += 1) level(x, y, 0); }))).toEqual([]);
  });

  it('tells the painter which steps are a ramp, and gives such a square another name', () => {
    const steps = hill(), ramp = { ...steps, terrainTransitions: steps.terrainTransitions!.map(step => ({ ...step, look: 'ramp' as const })) }, read = (terrain: WallTerrain) => wallSquareReader(terrain)(2, 2)!;
    expect(read(ramp).input.stairs).toEqual([{ level: 1, x: 40, y: 43, look: 'ramp' }]);
    expect(read(ramp).key).not.toBe(read(steps).key);
  });

  it('gives the painter every step of a winding way as one slope, in both directions', () => {
    // Two terraces: the left half of the hill lies one step lower than its right half, or the other way round.
    const trail = (dir: 1 | -1, rows: readonly number[], more: Partial<TerrainTransition> = {}): WallTerrain => ({ ...hill(({ level }) => { for (let y = 37; y < 43; y += 1) for (let x = 36; x < 46; x += 1) if (dir === 1 ? x > 40 : x < 41) level(x, y, 2); }),
      terrainTransitions: rows.map((y): TerrainTransition => ({ contourLevel: 2, kind: 'slope', look: 'trail', direction: dir === 1 ? 'right' : 'left', lowerTileX: dir === 1 ? 40 : 41, upperTileX: dir === 1 ? 41 : 40, lowerTileY: y, upperTileY: y, ...more })) });
    const read = (terrain: WallTerrain) => wallSquareReader(terrain)(2, 2)!, right = trail(1, [40, 42, 41]);
    expect(read(right).input).toMatchObject({ stairs: [], ways: [{ kind: 'side', x: 41, y: 42, deep: 3, level: 1, dir: 1, long: 4 }] });
    expect(read(trail(-1, [42, 41], { long: 2 })).input.ways).toEqual([{ kind: 'side', x: 41, y: 42, deep: 2, level: 1, dir: -1, long: 2 }]);
    expect(read(trail(1, [42, 40])).input.ways).toHaveLength(2);
    const pictures = [right, trail(1, []), trail(1, [42, 41]), trail(1, [40, 41, 42], { long: 6 })].map(read);
    expect(new Set(pictures.map(({ key }) => key)).size).toBe(4);
    // And the painter makes something of it.
    const paint = wallPainter(right), [way, sheer] = pictures.slice(0, 2).map(square => Buffer.from(paint(square)!.data));
    expect(way!.equals(sheer!)).toBe(false);
  });

  it('leaves cliffs with a look of their own alone, and steps the painter does not have', () => {
    expect(wallSquareReader(hill(({ family }) => { family(40, 40, 'volcanic_interior'); }))(2, 2)).toBeNull();
    // On flat ground the name of a cliff says nothing.
    expect(wallSquareReader(hill(({ family }) => { family(40, 30, 'volcanic_interior'); }))(2, 2)).not.toBeNull();
    expect(wallSquareReader(hill(undefined, [{ direction: 'left', lowerTileX: 35, upperTileX: 36, lowerTileY: 39, upperTileY: 39 }]))(2, 2)).toBeNull();
    expect(wallSquareReader(hill(undefined, [{ kind: 'ladder', lowerTileX: 38, upperTileX: 38 }]))(2, 2)).not.toBeNull();
  });

  it('keeps ground and cliffs while the map stays, and only loses those near a change', () => {
    const before = hill(), pictures = everything(before);
    expect(fitMapPictures(before, pictures)).toMatchObject({ pictures, older: [], stale: [] });
    // Far away: only that piece of ground. At the foot of the wall: the cliff too, because it brings the ground along.
    expect(fitMapPictures(hill(({ field }) => { field(80, 80); }), pictures)).toMatchObject({ stale: [{ squareX: 4, squareY: 4 }, { squareX: 5, squareY: 4 }, { squareX: 4, squareY: 5 }, { squareX: 5, squareY: 5 }], walls: { stale: [] } });
    const near = fitMapPictures(hill(({ field }) => { field(41, 46); }), pictures);
    expect(names(near.walls.stale)).toEqual(['2,2']);
    expect(near.pictures.some(({ painter, squareX, squareY }) => painter === 'wall' && squareX === 2 && squareY === 2)).toBe(false);
    // Squares beside the hill may be empty, so nobody is told to paint them.
    expect(fitMapPictures(before, pictures.filter(({ painter, squareX }) => painter === 'ground' || squareX === 2)).stale).toEqual([]);
  });

  it('keeps cliffs of an older painter as long as the map under them is the same', () => {
    const terrain = hill(), old = everything(terrain).map(picture => picture.painter === 'wall' ? { ...picture, version: 1, key: picture.key.replace(/^\d+\.\d+/u, '1.1') } : picture);
    const { walls: fit } = fitMapPictures(terrain, old);
    expect([fit.pictures.length, fit.older.length, fit.stale]).toEqual([9, 9, []]);
    expect(names(fitMapPictures(hill(({ level }) => { level(46, 40, 1); }), old).walls.stale)).toEqual(['2,2']);
  });

  it('finds water that falls over an edge, and says for the people below which height it falls to', () => {
    const brook = hill(({ biome, level }) => {
      for (let y = 37; y < 43; y += 1) for (let x = 36; x < 46; x += 1) level(x, y, 2);
      for (let y = 40; y < 47; y += 1) for (let x = 42; x < 45; x += 1) biome(x, y, y === 42 ? 'waterfall' : 'freshwater');
    }), square = wallSquareReader(brook)(2, 2)!;
    expect(square.input.falls).toEqual([{ x: 42, y: 42, w: 3, from: 2, to: 0 }]);
    // The water of the brook reaches the edge; other water at an edge would hang in the air.
    expect([42, 43, 44, 41].map(x => square.input.soil!(x, 42))).toEqual(['fresh', 'fresh', 'fresh', 'grass']);
    const painted = wallPainter(brook)(square)!, picture = wallPicture(square, painted, { ...image, height: painted.height });
    const water = picture.pieces.filter(({ layer }) => layer === 'fall');
    expect([picture.fps, new Set(water.map(({ level }) => level)), new Set(water.map(({ frames }) => frames))]).toEqual([5, new Set([3, 1]), new Set([6])]);
    // The edge lies in screen row 40. What the river draws out above it lies on the high ground, over the water there; all else on the ground below.
    expect(water.filter(({ y, h, level }) => level === 3 ? y + h > 8 : y < 8)).toEqual([]);
    const strips = wallStrips(picture).filter(({ layer }) => layer === 'fall');
    expect(strips.map(({ top, elevationLayer }) => [top / 16 < 41, elevationLayer === 2]).filter(([high, onTop]) => high !== onTop)).toEqual([]);
    expect(fitMapPictures(brook, everything(brook)).stale).toEqual([]);
  });

  it('gives high ground its own colour only on a map with painted cliffs', () => {
    const terrain = hill(({ biome }) => { for (let y = 37; y < 43; y += 1) for (let x = 36; x < 46; x += 1) biome(x, y, 'highland'); });
    const kindOf = (cliffs: boolean): string => groundSquares(terrain, cliffs).find(({ squareX, squareY }) => squareX === 2 && squareY === 2)!.input.kind(40, 40);
    expect(kindOf(false)).toBe('grass'); expect(kindOf(true)).not.toBe('grass');
    const all = everything(terrain);
    expect(fitMapPictures(terrain, all).stale).toEqual([]);
    // Without its cliffs the same ground would be the wrong one beside today's green rims.
    expect(names(fitMapPictures(terrain, all.filter(({ painter }) => painter === 'ground')).stale)).toContain('2,2');
  });

  it('goes into the records of the map and comes back out of them', () => {
    const terrain = hill(), pictures = everything(terrain), { snapshot } = withMapPictures({ terrain, records: [] } as unknown as WorldChunkSnapshot, pictures);
    expect(snapshot.records).toEqual(pictures.map(terrainPictureRecord));
    expect(mapPicturesIn([snapshot])).toEqual(pictures);
  });

  it('paints rim, rock, steps and stones of a hill, and nothing for a square the hill does not reach', () => {
    const terrain = hill(), read = wallSquareReader(terrain), paint = wallPainter(terrain);
    expect(new Set(paint(read(2, 2)!)!.pieces.map(({ layer }) => layer))).toEqual(new Set(['foot', 'cap', 'face', 'stair', 'stand']));
    expect(paint(read(1, 1)!)).toBeNull();
  });
});
