import { describe, expect, it } from 'vitest';
import type { TerrainTransition } from '@orchard/sim/terrain-elevation';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import type { TerrainArray } from '@orchard/engine/terrain-array';
import { groundSquareReader, paintGround } from '../packages/studio/src/world-chunks/ground-pictures.js';
import { wallPainter, wallSquareReader } from '../packages/studio/src/world-chunks/wall-pictures.js';
import { builtStairs, farmPainter } from '../packages/client/src/farm-paint.js';

/** A farm is painted by the player's game and the island by Studio. Beyond the line of a farm lies the island, so both must paint the same land alike. */
const SIDE = 48, B = Object.fromEntries(SURVIVAL_BIOMES.map((name, at) => [name, at])) as Record<string, number>;
const flight = (level: number, direction: TerrainTransition['direction'], x: number, y: number, made?: 'wood' | 'stone'): TerrainTransition => {
  const [dx, dy] = direction === 'up' ? [0, -1] : direction === 'right' ? [1, 0] : [-1, 0];
  return { contourLevel: level, kind: 'stairs', direction, lowerTileX: x, lowerTileY: y, upperTileX: x + dx, upperTileY: y + dy, ...(made === undefined ? {} : { made }) };
};
/** Sea, a beach, meadow and wood; a hill of two steps with a river over its edge. */
const farm = (transitions: readonly TerrainTransition[]): TerrainArray => {
  const biomes = new Uint8Array(SIDE * SIDE), elevations = new Int16Array(SIDE * SIDE);
  for (let y = 0; y < SIDE; y += 1) for (let x = 0; x < SIDE; x += 1) {
    const at = y * SIDE + x, high = x >= 18 && x < 40 && y >= 6 && y < 27 ? (y < 18 && x > 23 ? 2 : 1) : 0;
    elevations[at] = high;
    biomes[at] = x >= 34 && x < 36 ? B['freshwater']! : x < 5 ? B['water']! : x < 9 ? B['beach']! : y > 36 ? B['forest']! : B['meadow']!;
  }
  return { spaceId: 1, seed: 0, version: 1, width: SIDE, height: SIDE, generator: 'homestead', projectionStyle: 'raised', baseDatum: 0, fixedTerrainPlane: null, defaultCliffFamily: 'stone_1', cliffFamilyIds: ['stone_1'], cliffFamilies: new Uint8Array(SIDE * SIDE).fill(1),
    biomes, elevations, terrainTransitions: transitions, blocked: new Uint8Array(SIDE * SIDE), horseJumpableTerrain: new Uint8Array(SIDE * SIDE), dirtCliffRoles: new Uint8Array(SIDE * SIDE), dirtTerraces: new Uint8Array(SIDE * SIDE) };
};
const natural = [27, 28, 29].map(x => flight(1, 'up', x, 27));

describe('the painter of farms', () => {
  it('paints ground and walls exactly as Studio paints the island', () => {
    const land = farm(natural), { paint } = farmPainter(land), ground = groundSquareReader(land, true), wall = wallSquareReader(land), walls = wallPainter(land);
    let squares = 0;
    for (const [x, y] of [[0, 1], [1, 1], [2, 1]] as const) {
      const square = ground(x, y), studio = square && paintGround(square), mine = paint('ground', x, y);
      expect(mine?.pieces).toEqual(studio?.pieces);
      expect(mine?.data).toEqual(studio?.data);
      const rock = wall(x, y), painted = rock && walls(rock), own = paint('wall', x, y);
      expect(own?.data).toEqual(painted?.data);
      if (painted) { squares += 1; expect(own!.pieces.map(piece => (piece.layer === 'fall' ? { ...piece, level: 0 } : piece))).toEqual(painted.pieces.map(piece => (piece.layer === 'fall' ? { ...piece, level: 0 } : piece))); }
    }
    expect(squares).toBeGreaterThan(1);
  });

  it('paints nothing on flat land but its ground, and leaves lands with a look of their own', () => {
    const land = farm([]);
    expect(farmPainter(land).paint('wall', 0, 2)).toBeNull();
    land.biomes[40 * SIDE + 40] = B['lava']!;
    expect(farmPainter(land).paint('ground', 2, 2)).toBeNull();
  });

  it('draws stairs from every side', () => {
    const land = farm([...natural, flight(1, 'right', 17, 21, 'wood'), flight(1, 'left', 40, 22), flight(1, 'left', 40, 23), flight(1, 'left', 40, 24)]), { paint } = farmPainter(land);
    const steps = (x: number, y: number) => paint('wall', x, y)!.pieces.filter(({ layer }) => layer === 'stair').length;
    expect(steps(1, 1)).toBeGreaterThan(0);
    expect(steps(2, 1)).toBeGreaterThan(0);
  });
});

describe('names of finished pictures', () => {
  it('stay for the same land, and change with everything the picture shows', () => {
    const names = (land: TerrainArray) => { const { name } = farmPainter(land); return { ground: name('ground', 1, 1), wall: name('wall', 1, 1), far: name('ground', 0, 2) }; };
    const before = names(farm(natural));
    expect(names(farm(natural))).toEqual(before);
    const stairs = names(farm([...natural, flight(1, 'right', 17, 21, 'wood')]));
    expect(stairs.ground).toBe(before.ground);
    expect(stairs.wall).not.toBe(before.wall);
    expect(names(farm([...natural, flight(1, 'right', 17, 21, 'stone')])).wall).not.toBe(stairs.wall);
    const dry = farm(natural);
    dry.biomes[22 * SIDE + 20] = B['forest']!;
    const other = names(dry);
    expect([other.ground === before.ground, other.wall === before.wall, other.far === before.far]).toEqual([false, false, true]);
  });
  it('are missing only where there is nothing to paint', () => {
    const { name, paint } = farmPainter(farm(natural));
    for (const [layer, x, y] of [['wall', 0, 9], ['ground', -3, 1]] as const) expect([name(layer, x, y), paint(layer, x, y)]).toEqual([null, null]);
    for (const [layer, x, y] of [['wall', 1, 1], ['ground', 1, 1]] as const) expect([typeof name(layer, x, y), paint(layer, x, y) === null]).toEqual(['string', false]);
  });
  it('gives walls the same picture with grounds from elsewhere', () => {
    const land = farm(natural), alone = farmPainter(land), helped = farmPainter(land), painted = alone.paint('wall', 1, 1);
    expect(helped.groundsMissing(1, 1)).toHaveLength(9);
    for (const [x, y] of [[1, 1], [2, 1], [1, 2]] as const) helped.know(x, y, alone.paint('ground', x, y)!);
    expect(helped.groundsMissing(1, 1)).toHaveLength(6);
    expect(helped.paint('wall', 1, 1)).toEqual(painted);
  });
});

describe('stairs as the painter wants them', () => {
  it('joins lanes and flights to one stair', () => {
    const rows = [flight(1, 'up', 10, 20, 'wood'), flight(2, 'up', 10, 19, 'wood'), flight(2, 'up', 11, 19, 'wood'), flight(1, 'up', 11, 20, 'wood')];
    expect(builtStairs(rows)).toEqual([{ kind: 'wood', climb: 'up', x: 10, y: 20, wide: 2, low: 0, steps: 2 }]);
  });
  it('takes the stairs of the island that run sideways as stone, and leaves its others to the wall painter', () => {
    expect(builtStairs([...natural, flight(3, 'left', 9, 5), flight(3, 'left', 9, 6), flight(3, 'left', 9, 7)])).toEqual([{ kind: 'stone', climb: 'left', x: 9, y: 5, wide: 3, low: 2, steps: 1 }]);
  });
  it('keeps two kinds apart', () => {
    expect(builtStairs([flight(1, 'up', 10, 20, 'wood'), ...[11, 12, 13].map(x => flight(1, 'up', x, 20, 'stone'))])).toHaveLength(2);
  });
});
