import { describe, expect, it } from 'vitest';
import { bootstrapLandmarksForGenerator, BOOTSTRAP_SPACE_DEFINITIONS } from './content/bootstrap-spaces.js';
import { resolvedMapCellAt, type MapDocumentV2 } from './map-document.js';
import { raisedTerrainProjectionRowsPerLevel, resolveRaisedTerrainContoursAt } from './raised-terrain-autotile.js';
import { survivalBiomeAt, survivalTerrainBlocksTraversalAt, survivalTerrainHeightAt, SURVIVAL_WORLD_SIZE } from './survival-world.js';
import type { TerrainTransition } from './terrain-elevation.js';
import { compiledMapTerrainPlaneCollisionBytes, rampRoleAt, type CompiledMapDocument } from './terrain-plane-collision.js';
import { terrainCliffTileSet } from './terrain-tilesets.js';

const WIDTH = 40, HEIGHT = 36, FAMILIES = ['stone_1', 'cave'];

/** Repeatable numbers from 0 up to `below`. */
function dice(seed: number): (below: number) => number {
  let state = seed;
  return (below) => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) % below; };
}

/** Rough ground: a few boxes of other heights, single raised and sunken tiles, two cliff families and some slopes. */
function roughGround(seed: number): CompiledMapDocument {
  const roll = dice(seed), size = WIDTH * HEIGHT, elevations = new Int16Array(size), cliffFamilies = new Uint8Array(size);
  for (let box = 0; box < 7; box += 1) {
    const left = roll(WIDTH), top = roll(HEIGHT), right = left + 1 + roll(14), bottom = top + 1 + roll(12), elevation = roll(6) - 2, family = 1 + roll(2);
    for (let y = top; y < Math.min(bottom, HEIGHT); y += 1) for (let x = left; x < Math.min(right, WIDTH); x += 1) {
      elevations[y * WIDTH + x] = elevation; cliffFamilies[y * WIDTH + x] = family;
    }
  }
  for (let one = 0; one < 5; one += 1) elevations[roll(size)] = roll(6) - 2;
  const transitions = Array.from({ length: 6 }, (): TerrainTransition => {
    const lowerTileX = roll(WIDTH), lowerTileY = 1 + roll(HEIGHT - 1);
    return { kind: 'slope', direction: 'up', contourLevel: roll(5) - 1, lowerTileX, lowerTileY, upperTileX: lowerTileX, upperTileY: lowerTileY - 1 };
  });
  return {
    id: 'rough', width: WIDTH, height: HEIGHT, revision: 0, baseElevation: 0, defaultCliffFamily: FAMILIES[0]!, cliffFamilyIds: FAMILIES, elevations, cliffFamilies,
    surfaceFamilies: new Uint8Array(size), terrainOverrides: Array(size).fill(null), ledges: new Uint8Array(size),
    surfaces: Array(size).fill('stone'), features: Array(size).fill('none'), blocked: new Uint8Array(size), transitions,
  };
}

const sameBytes = (left: Uint8Array, right: Uint8Array): boolean => left.length === right.length && left.every((byte, index) => byte === right[index]);

/** The rule without any short cut: every contour of the map at every tile. */
function everyContour(map: CompiledMapDocument): Uint8Array {
  const minimum = Math.min(0, ...map.elevations), maximum = Math.max(0, ...map.elevations), stride = WIDTH * HEIGHT, blocked = new Uint8Array((maximum - minimum + 1) * stride);
  const elevationAt = (x: number, y: number) => x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT ? terrainCliffTileSet(FAMILIES[0]!)!.baseDatum ?? 0 : map.elevations[y * WIDTH + x]!;
  const projected = raisedTerrainProjectionRowsPerLevel(terrainCliffTileSet(FAMILIES[0]!)!);
  for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) {
    const tileSet = terrainCliffTileSet(FAMILIES[Math.max(0, map.cliffFamilies[y * WIDTH + x]! - 1)]!)!;
    for (const { contourLevel, plan } of resolveRaisedTerrainContoursAt(elevationAt, maximum, tileSet, 'tall', x, y, (level, tileX, tileY) => rampRoleAt(map.transitions, level, tileX, tileY), minimum + 1)) {
      if (tileSet.capReachesEdge !== true && plan.rampFrame === null && (plan.edgeFrame !== null || plan.insetFrames.length > 0)) blocked[(contourLevel - minimum) * stride + y * WIDTH + x] = 1;
      if (plan.faceLayers.some((face) => face.direct && face.blocksMovement) && y >= projected) blocked[(contourLevel - 1 - minimum) * stride + (y - projected) * WIDTH + x] = 1;
    }
  }
  for (const { contourLevel, lowerTileX, lowerTileY, upperTileX, upperTileY } of map.transitions) {
    for (const [x, y, plane] of [[lowerTileX, lowerTileY, contourLevel - 1 - minimum], [upperTileX, upperTileY, contourLevel - minimum]] as const) {
      if (plane >= 0 && plane <= maximum - minimum) blocked[plane * stride + y * WIDTH + x] = 0;
    }
  }
  return blocked;
}

describe('cliff collision of a compiled map', () => {
  it('knows both tile sets of the test', () => { for (const family of FAMILIES) expect(terrainCliffTileSet(family), family).not.toBeNull(); });

  it('gives what every contour at every tile gives, though it looks only where the ground changes', () => {
    let walls = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
      const map = roughGround(seed), whole = compiledMapTerrainPlaneCollisionBytes(map);
      expect(sameBytes(whole, everyContour(map)), `ground ${seed}`).toBe(true);
      walls += whole.reduce((sum, byte) => sum + byte, 0);
    }
    expect(walls).toBeGreaterThan(5_000);
  });

  it('gives the whole map from its parts', () => {
    const map = { ...roughGround(7), transitions: [] };
    let into: Uint8Array | null = null;
    for (let top = 0; top < HEIGHT; top += 9) for (let left = 0; left < WIDTH; left += 13) into = compiledMapTerrainPlaneCollisionBytes(map, { left, top, right: left + 13, bottom: top + 9, into });
    expect(sameBytes(into!, compiledMapTerrainPlaneCollisionBytes(map))).toBe(true);
  });
});

describe('the generated ground under a map', () => {
  const island = (generatorSeed: number) => ({
    cells: {}, baseElevation: 0, baseSurface: 'grass', provenance: { kind: 'generated', generator: 'survival-island', generatorSeed },
  }) as unknown as MapDocumentV2;

  it('is the same the first time, the second time, and after another seed', () => {
    for (const seed of [0x4f434852, 0x4f434852, 77, 0x4f434852]) for (let y = -1; y <= SURVIVAL_WORLD_SIZE; y += 37) for (let x = -1; x <= SURVIVAL_WORLD_SIZE; x += 11) {
      const cell = resolvedMapCellAt(island(seed), x, y), blocked = survivalTerrainBlocksTraversalAt(seed, x, y, 'ground');
      const [elevation, collision, reason] = [survivalTerrainHeightAt(seed, x, y), blocked ? 'force_block' : 'inherit', blocked ? `generated ${survivalBiomeAt(seed, x, y)} terrain` : null];
      if (cell.elevation !== elevation || cell.collision !== collision || cell.collisionReason !== reason) throw new Error(`Seed ${seed} differs at ${x},${y}`);
    }
  }, 60_000);

  it('takes the landmarks of the first space of a generator', () => {
    for (const { generator } of BOOTSTRAP_SPACE_DEFINITIONS) {
      expect(bootstrapLandmarksForGenerator(generator)).toEqual(BOOTSTRAP_SPACE_DEFINITIONS.find((space) => space.generator === generator)!.landmarks ?? []);
    }
  });
});
