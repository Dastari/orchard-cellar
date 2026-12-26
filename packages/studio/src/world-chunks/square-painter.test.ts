import { describe, expect, it } from 'vitest';
import { SURVIVAL_BIOMES, type CellPart, type SurvivalBiome } from '@orchard/sim';
import { groundSquareReader } from '@orchard/engine/map-painting/ground-pictures';
import { seaSquareReader } from '@orchard/engine/map-painting/sea-pictures';
import { SquarePainter, mapToPaint, tilesToPaint, type SquareLayer, type SquareSpot } from './square-painter.js';
import { wallSquareReader, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';

const SIZE = 64, code = (biome: SurvivalBiome): number => SURVIVAL_BIOMES.indexOf(biome);
/** An island of meadow with a hill and a pond. */
function island(): WallTerrain & { readonly cellParts: Map<number, readonly CellPart[]> } {
  const cells = SIZE * SIZE, biomes = new Uint8Array(cells).fill(code('water')), elevations = new Int16Array(cells);
  for (let y = 10; y < 54; y += 1) for (let x = 10; x < 54; x += 1) biomes[y * SIZE + x] = code(x > 40 && x < 46 && y > 40 && y < 46 ? 'freshwater' : 'meadow');
  for (let y = 22; y < 32; y += 1) for (let x = 22; x < 32; x += 1) elevations[y * SIZE + x] = 1;
  return { width: SIZE, height: SIZE, biomes, elevations, dirtTerraces: new Uint8Array(cells), cellParts: new Map(), terrainTransitions: [], defaultCliffFamily: 'stone_1' };
}
const SPOTS: readonly SquareSpot[] = (['ground', 'wall', 'sea'] as const).flatMap(layer => Array.from({ length: 16 }, (_, i) => ({ layer, squareX: i % 4, squareY: Math.floor(i / 4) })));
const names = (painter: SquarePainter): readonly (string | null)[] => SPOTS.map(spot => painter.name(spot));
const painterOf = (terrain: WallTerrain): SquarePainter => { const painter = new SquarePainter(); painter.take(structuredClone(mapToPaint(terrain))); return painter; };

describe('single squares of a map that is being worked on', () => {
  it('have the names a publication gives them', () => {
    const terrain = island(), read: Record<SquareLayer, (x: number, y: number) => { readonly key: string } | null> = { ground: groundSquareReader(terrain, true), wall: wallSquareReader(terrain), sea: seaSquareReader(terrain, true) };
    expect(names(painterOf(terrain))).toEqual(SPOTS.map(({ layer, squareX, squareY }) => read[layer](squareX, squareY)?.key ?? null));
  });

  it('are the same after a few changed tiles as with the whole map sent anew, and as before when the change is taken back', () => {
    const terrain = island(), painter = painterOf(terrain), before = names(painter), tiles = Array.from({ length: 60 }, (_, i) => (34 + Math.floor(i / 10)) * SIZE + 12 + i % 10);
    const was = tiles.map(i => [terrain.biomes[i]!, terrain.elevations[i]!] as const);
    tiles.forEach((i, at) => { terrain.biomes[i] = code(at % 10 < 4 ? 'freshwater' : 'meadow'); terrain.elevations[i] = at % 10 > 6 ? 1 : 0; terrain.cellParts.set(i, [{ slot: 'land', family: 'snow' }] as CellPart[]); });
    const farm = { ...terrain, authoredFarmland: new Uint8Array(SIZE * SIZE) }; farm.authoredFarmland[tiles[50]!] = 1;
    painter.change(structuredClone(tilesToPaint(farm, tiles)));
    const after = names(painter); expect(after).toEqual(names(painterOf(farm))); expect(after).not.toEqual(before);
    tiles.forEach((i, at) => { [terrain.biomes[i], terrain.elevations[i]] = was[at]!; terrain.cellParts.delete(i); farm.authoredFarmland[i] = 0; });
    painter.change(tilesToPaint(farm, tiles)); expect(names(painter)).toEqual(before);
  });

  it('come with their pixels, and leave the map they were painted from alone', () => {
    const terrain = island(), sent = mapToPaint(terrain), painter = new SquarePainter(); painter.take(sent);
    const ground = painter.make({ layer: 'ground', squareX: 1, squareY: 1 })!, wall = painter.make({ layer: 'wall', squareX: 1, squareY: 1 })!, sea = painter.make({ layer: 'sea', squareX: 0, squareY: 1 })!;
    expect([ground, wall, sea].map(({ picture }) => picture.painter)).toEqual(['ground', 'wall', 'sea']);
    for (const { picture, sheets, key } of [ground, wall, sea]) { expect(picture.key).toBe(key); expect(picture.images.map(({ width, height }) => width * height * 4)).toEqual(sheets.map(({ data }) => data.length)); }
    expect(painter.make({ layer: 'ground', squareX: 90, squareY: 90 })).toBeNull();
    painter.change({ ...tilesToPaint({ ...terrain, biomes: new Uint8Array(SIZE * SIZE) }, [1300]) }); expect(terrain.biomes[1300]).toBe(code('meadow'));
  });

  it('draw the cliffs of slate land in slate, with the stones at their foot', () => {
    const plain = island(), slate = { ...island(), defaultCliffFamily: 'stone_4' }, rock = (terrain: WallTerrain) => { const { input } = wallSquareReader(terrain)(1, 1)!; return [[26, 26], [26, 33], [26, 36]].map(([x, y]) => input.kind(x!, y!)); };
    expect(rock(plain)).toEqual(['layers', 'layers', 'layers']);
    expect(rock(slate)).toEqual(['forest', 'forest', 'layers']);
    expect(wallSquareReader(slate)(1, 1)!.key).not.toBe(wallSquareReader(plain)(1, 1)!.key);
  });
});
