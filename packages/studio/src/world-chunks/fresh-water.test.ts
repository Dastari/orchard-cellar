import { describe, expect, it } from 'vitest';
import { fitSeaPictures, seaPicture, seaSquareReader, seaSquares } from '@orchard/engine/map-painting/sea-pictures';
import type { WallTerrain } from '@orchard/engine/map-painting/wall-pictures';
import { SURVIVAL_BIOMES, type SurvivalBiome } from '@orchard/sim';
import { mapToPaint, SquarePainter, tilesToPaint } from './square-painter.js';

const SIZE = 64, code = (biome: SurvivalBiome): number => SURVIVAL_BIOMES.indexOf(biome);
type Put = (x: number, y: number, biome: SurvivalBiome, level?: number) => void;
/** Meadow with a river three tiles wide from north to south, a bridge of paving over it, a fall, and a pond further east. */
function land(change: (put: Put) => void = () => undefined): WallTerrain {
  const biomes = new Uint8Array(SIZE * SIZE).fill(code('meadow')), elevations = new Int16Array(SIZE * SIZE);
  const put: Put = (x, y, biome, level = 0) => { biomes[y * SIZE + x] = code(biome); elevations[y * SIZE + x] = level; };
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) put(x, y, x >= 6 && x < 9 ? y === 9 ? 'waterfall' : y === 24 || y === 25 ? 'paving' : 'freshwater' : y > 23 && y < 26 && x < 16 ? 'paving' : 'meadow', y < 9 ? 1 : 0);
  for (let y = 38; y < 42; y += 1) for (let x = 38; x < 43; x += 1) put(x, y, 'freshwater');
  change(put);
  return { width: SIZE, height: SIZE, biomes, elevations, dirtTerraces: new Uint8Array(SIZE * SIZE), authoredFarmland: new Uint8Array(SIZE * SIZE) } as unknown as WallTerrain;
}
const names = (terrain: WallTerrain): Map<string, string> => new Map(seaSquares(terrain, true).map(({ squareX, squareY, key }) => [`${squareX},${squareY}`, key]));

describe('lakes and rivers of a map', () => {
  it('are painted squares of the painter of the sea, and nothing else is', () => {
    // Beyond the edge of a map lies the sea, so the squares along it have a picture in any case.
    const dry = names(land(put => { for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) put(x, y, 'meadow'); })), wet = names(land()), inland = (all: Map<string, string>): string[] => [...all.keys()].filter(place => /^[12],[12]$/.test(place));
    expect([inland(dry), inland(wet)]).toEqual([[], ['2,2']]);
    expect(['0,0', '0,1', '0,2', '0,3', '3,1'].map(place => wet.get(place) === dry.get(place))).toEqual([false, false, false, false, true]);
  });

  it('tells the painter of bridges, falls and heights', () => {
    const { input } = seaSquareReader(land(), true)(0, 1)!;
    expect([input.under?.(7, 24), input.under?.(7, 25), input.under?.(12, 24), input.under?.(7, 23)]).toEqual([true, true, false, false]);
    // The current goes on below the bridge, and stands still in the pond.
    expect(Math.abs(input.flow!(15, 49)[1])).toBeGreaterThan(.1);
    const pond = seaSquareReader(land(), true)(2, 2)!.input;
    expect(pond.flow!(80, 80)).toEqual([0, 0]);
    expect(seaSquareReader(land(), true)(0, 0)!.input.level?.(7, 4)).toBe(1);
  });

  it('have the same names in the map editor, also after a stroke', () => {
    const before = land(), after = land(put => { put(9, 20, 'freshwater'); }), painter = new SquarePainter();
    painter.take(mapToPaint(before));
    const pond = painter.make({ layer: 'sea', squareX: 2, squareY: 2 })!;
    expect([pond.picture.painter, pond.key]).toEqual(['sea', names(before).get('2,2')]);
    painter.change(tilesToPaint(after, [20 * SIZE + 9]));
    expect(painter.make({ layer: 'sea', squareX: 0, squareY: 1 })!.key).toBe(names(after).get('0,1'));
    expect(names(after).get('2,2')).toBe(names(before).get('2,2'));
  });

  it('lose only the square whose bank changed', () => {
    const image = { hash: 'a'.repeat(64), byteLength: 9, width: 512, height: 512 }, sheet = { sea: { pieces: [{ layer: 'sea', level: 0, x: 0, y: 0, w: 16, h: 16, sheetX: 0, sheetY: 0, solid: true }] } as never, shore: null };
    const pictures = seaSquares(land(), true).map(square => seaPicture(square, sheet, [image])), { stale } = fitSeaPictures(land(put => { put(5, 40, 'freshwater'); }), pictures, true);
    expect(stale.map(({ squareX, squareY }) => `${squareX},${squareY}`)).toEqual(['0,2']);
  });
});
