import { describe, expect, it } from 'vitest';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { farmLandRule } from '@orchard/sim/farm-land-rules';
import { landOfCell } from '@orchard/sim/land-paint';
import { GROUND_KINDS, GROUND_OF_BIOME, paintGroundSquare } from '@orchard/terrain-painter';
import { farmLandTones } from '../farm-land-picture.js';
import { BIOME_COLORS, terrainColorAt } from '../terrain-sampling.js';
import { emberLand } from './ember-land.js';
import { groundSquareReader, groundTiles, paintGround } from './ground-pictures.js';
import { seaSquareReader } from './sea-pictures.js';
import { wallSquareReader } from './wall-pictures.js';

const idx = (biome: typeof SURVIVAL_BIOMES[number]): number => SURVIVAL_BIOMES.indexOf(biome);

/** A 32x32 coastal square: ash at level 1 on top (y < 10), level-0 ash rim at y = 10, black sand at y = 11..18, sea at y >= 19, with a ramp at x = 14..15. */
function makeShoreTerrain() {
  const width = 32, height = 32;
  const biomes = new Uint8Array(width * height), elevations = new Int16Array(width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const i = y * width + x;
    if (y < 10) { biomes[i] = idx('volcanic_ash'); elevations[i] = 1; }
    else if (y === 10) { biomes[i] = idx('volcanic_ash'); elevations[i] = 0; }
    else if (y <= 18 && x >= 8 && x <= 23) { biomes[i] = idx('black_beach'); elevations[i] = 0; }
    else if (y <= 18) { biomes[i] = idx('volcanic_ash'); elevations[i] = 0; }
    else { biomes[i] = idx('water'); elevations[i] = 0; }
  }
  return {
    width, height, biomes, elevations,
    dirtTerraces: new Uint8Array(width * height),
    defaultCliffFamily: 'volcanic',
    terrainTransitions: [14, 15].map(x => ({
      contourLevel: 1, kind: 'slope' as const, direction: 'up' as const,
      lowerTileX: x, lowerTileY: 10, upperTileX: x, upperTileY: 9, look: 'ramp' as const,
    })),
  };
}

describe('black_beach ground kind', () => {
  it('registers biome rules, overview colour, farm land tones and painter mapping', () => {
    expect(SURVIVAL_BIOMES).toContain('black_beach');
    expect(BIOME_COLORS.length).toBe(SURVIVAL_BIOMES.length);
    const terrain = makeShoreTerrain();
    expect(terrainColorAt(terrain as never, 12, 14)).toBe(BIOME_COLORS[idx('black_beach')]);
    expect(GROUND_OF_BIOME['black_beach']).toBe('blackbeach');
    expect(GROUND_KINDS).toContain('blackbeach');
    expect(farmLandTones('black_beach')).not.toBeNull();
    expect(farmLandTones('blackbeach')).not.toBeNull();
    expect(farmLandRule('black_beach')?.plough).toBe('bed');
    expect(farmLandRule('ground:blackbeach')?.plough).toBe('bed');
    expect(landOfCell({ biome: 'black_beach', parts: undefined })).toBe('volcanic');
  });

  it('lies as low as the sea below the ash, paints wet sand against the sea, and extends ramps down to the sand', () => {
    const terrain = makeShoreTerrain();
    const tiles = groundTiles(terrain, true);
    expect(tiles.ember).not.toBeNull();
    expect(tiles.ember!.lowSand(12, 14)).toBe(true);
    expect(tiles.ember!.lowSand(5, 14)).toBe(false);
    expect(tiles.ember!.ground(12, 14)).toBe('blackbeach');
    // Black sand sits at painted level -1 (sea level), one basalt step below elevation-0 ash.
    expect(tiles.level(12, 14)).toBe(-1);
    expect(tiles.level(5, 14)).toBe(0);

    const groundSquare = groundSquareReader(terrain, true, tiles)(0, 0);
    expect(groundSquare).not.toBeNull();
    expect(groundSquare!.input.kind(12, 14)).toBe('blackbeach');
    const painted = paintGround(groundSquare!);
    expect(painted).not.toBeNull();
    expect(painted!.pieces.length).toBeGreaterThan(0);

    // Sea painter sees black sand as volcanic sandy shore (not a cliff coast) and washes the rock corner next to it.
    const seaSquare = seaSquareReader(terrain, true, tiles)(0, 0);
    expect(seaSquare).not.toBeNull();
    expect(seaSquare!.input.kind(12, 14)).toBe('blackbeach');
    expect(seaSquare!.input.standing?.(12, 14)).toBe(false);
    expect(seaSquare!.input.kind(7, 18)).toBe('sea');

    // Wall reader extends the ramp at (14,10) down onto the black sand row (14,11) at level 0.
    const wallSquare = wallSquareReader(terrain as never, tiles)(0, 0);
    expect(wallSquare).not.toBeNull();
    const rampSteps = wallSquare!.input.stairs?.filter(s => s.x === 14) ?? [];
    expect(rampSteps).toEqual([
      { level: 0, x: 14, y: 11, look: 'ramp' },
      { level: 1, x: 14, y: 10, look: 'ramp' },
    ]);
  });

  it('paints blackbeach ground squares cleanly beside ash and sea without throwing', () => {
    const ember = emberLand({
      left: 0, top: 0, width: 32, height: 32,
      biome: (_x, y) => y < 12 ? 'volcanic_ash' : y < 22 ? 'black_beach' : 'water',
      level: () => 0,
    });
    expect(ember).not.toBeNull();
    const sq = paintGroundSquare({ x0: 0, y0: 0, kind: (x, y) => y < 12 ? 'ash' : y < 22 ? 'blackbeach' : 'sea' });
    expect(sq).not.toBeNull();
    expect(sq!.pieces.length).toBeGreaterThan(0);
  });
});
