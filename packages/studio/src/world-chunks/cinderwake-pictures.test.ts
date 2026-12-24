import { describe, expect, it } from 'vitest';
import { SURVIVAL_BIOMES, cliffFamilyIndex, type SurvivalBiome } from '@orchard/sim';
import { groundSquares, groundTiles } from '@orchard/engine/map-painting/ground-pictures';
import { paintSea, seaSquareReader } from '@orchard/engine/map-painting/sea-pictures';
import { wallPainter, wallSquareReader, wallSquares, type WallTerrain } from '@orchard/engine/map-painting/wall-pictures';

/**
 * An island of ash in the sea: 24 x 24 tiles from 36,36 on. Its north is one step higher. A river of lava, six tiles wide, falls over the step and
 * then into the sea, below a bridge of three rows.
 */
const SIZE = 96, FROM = 36, TO = 59, STEP = 46, code = (biome: SurvivalBiome): number => SURVIVAL_BIOMES.indexOf(biome);
const river = (x: number): boolean => x >= 44 && x < 50, bridge = (x: number, y: number): boolean => river(x) && y >= 51 && y < 54;
function island(): WallTerrain {
  const cells = SIZE * SIZE, biomes = new Uint8Array(cells).fill(code('water')), elevations = new Int16Array(cells);
  for (let y = FROM; y <= TO; y += 1) for (let x = FROM; x <= TO; x += 1) {
    biomes[y * SIZE + x] = code(river(x) && y > 39 && !bridge(x, y) ? 'lava' : 'volcanic_ash');
    if (y <= STEP) elevations[y * SIZE + x] = 1;
  }
  return { width: SIZE, height: SIZE, biomes, elevations, dirtTerraces: new Uint8Array(cells), cliffFamilies: new Uint8Array(cells).fill(cliffFamilyIndex('volcanic' as never)), defaultCliffFamily: 'stone_1', terrainTransitions: [] } as unknown as WallTerrain;
}

describe('land of ash and fire', () => {
  it('is painted like any other: its ground, its cliffs, its coast and its lava falls', () => {
    const terrain = island(), tiles = groundTiles(terrain, true), { kind, level } = tiles;
    // The rule that kept every square near ash and lava on tiles is gone.
    const ground = new Set(groundSquares(terrain, true).map(({ squareX, squareY }) => `${squareX},${squareY}`)), walls = wallSquares(terrain);
    for (let y = FROM; y <= TO; y += 1) for (let x = FROM; x <= TO; x += 1) expect(ground.has(`${x >> 4},${y >> 4}`), `${x},${y}`).toBe(true);
    expect(walls.filter(({ certain }) => certain).map(({ squareX, squareY }) => `${squareX},${squareY}`)).toEqual(['2,2', '3,2', '2,3', '3,3']);
    // Lava runs on below the bridge. Beside it lies cooled lava, and everywhere a ground of this land.
    expect([kind(46, 48), kind(46, 52), kind(43, 52), kind(30, 40)]).toEqual(['lava', 'lava', 'lavarock', 'sea']);
    expect(['ash', 'cinder', 'lavarock', 'blacksand']).toContain(kind(38, 40));
    // The sea lies one step below the coast, and only for the painters.
    expect([level(35, 40), level(38, 56), level(38, 40), terrain.elevations[40 * SIZE + 35]]).toEqual([-1, 0, 1, 0]);
    const square = wallSquareReader(terrain, tiles)(2, 3)!;
    expect(square.input.kind(40, 56)).toBe('basalt');
    expect(square.input.falls).toEqual([{ x: 44, y: STEP, w: 6, from: 1, to: 0, water: 'lava' }, { x: 44, y: TO, w: 6, from: 0, to: -1, water: 'lava', sea: true }]);
    // Both falls move, and their fire has a picture of its own for the night.
    const painted = wallPainter(terrain)(square)!;
    expect(painted.pieces.filter(({ layer }) => layer === 'fall').every(({ frames }) => frames === 6)).toBe(true);
    expect(painted.pieces.some(({ layer }) => layer === 'fall')).toBe(true);
    expect(painted.glow?.some(value => value > 0)).toBe(true);
  });

  it('has a painted sea up to its cliffs, although the sea lies one step lower there', () => {
    const { input } = seaSquareReader(island(), true)(2, 3)!, { sea } = paintSea({ input })!;
    const wet = (x: number, y: number): boolean => sea.pieces.some(piece => x - 32 >= piece.x && x - 32 < piece.x + piece.w && y - 48 >= piece.y && y - 48 < piece.y + piece.h);
    expect(input.own).toBeUndefined();
    // The foot of the cliff hides the first row below the land. Then there is water, and none on the land itself.
    expect([wet(40, 56), wet(40, 61), wet(33, 56)]).toEqual([false, true, true]);
    expect([input.level!(33, 56), input.level!(40, 56), input.standing!(40, 60), input.standing!(40, 62)]).toEqual([0, 1, true, false]);
  });

  it('keeps loose stones off a quay and a road, which are laid out in stamps here', () => {
    const terrain = island(), masonryStamps = new Uint8Array(SIZE * SIZE);
    for (let y = 54; y <= TO; y += 1) for (let x = FROM; x < 44; x += 1) masonryStamps[y * SIZE + x] = 1;
    const quay = { ...terrain, masonryStamps }, plain = wallSquareReader(terrain)(2, 3)!, built = wallSquareReader(quay)(2, 3)!;
    expect(built.key).not.toBe(plain.key);
    // Stones stand on the edge of the land only where nothing is built. The rock below is the same.
    const stones = (square: typeof plain): number => wallPainter(quay)(square)!.pieces.filter(({ layer, x, y }) => layer === 'stand' && x < 11 && y > 8).length;
    expect(stones(plain)).toBeGreaterThan(0);
    expect(stones(built)).toBe(0);
  });
});
