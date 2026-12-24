import { bootstrapContentRegistry } from '@orchard/sim';
import { farmGroundFromChunks, type FarmChunkSource } from '@orchard/sim/farm-land-chunks';
import { writeFarmLand } from '@orchard/sim/farm-land-record';
import { farmCollision, farmGroundOf } from '@orchard/sim/farm-site';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { WORLD_CHUNK_STRIDE } from '@orchard/sim/world-chunk';
import { describe, expect, it } from 'vitest';
import { farmLandWithStairs, farmStairRefusal } from '@orchard/sim/farm-stairs';
import { FarmSpaceKeeper, farmSpace } from './farm-land-space.js';
import { builtStairs, farmPainter } from './farm-paint.js';

const registry = bootstrapContentRegistry(), plot = { tileX: 30, tileY: 28 };
/** One piece of map: a wood with a river at x = 34 and a hill north of y = 30 with a stair. */
function map(kind = 'forest'): FarmChunkSource & { there: boolean } {
  const cells = WORLD_CHUNK_STRIDE ** 2, biomes = new Uint8Array(cells), elevations = new Int16Array(cells), records: unknown[] = [];
  for (let i = 0; i < cells; i += 1) {
    const x = i % WORLD_CHUNK_STRIDE - 1, y = Math.floor(i / WORLD_CHUNK_STRIDE) - 1;
    biomes[i] = SURVIVAL_BIOMES.indexOf((x === 34 ? 'freshwater' : kind) as 'meadow'); elevations[i] = y < 30 ? 1 : 0;
    if (x >= 0 && y >= 0 && x < 64 && y < 64 && x !== 34 && (x * 3 + y) % 4 === 0) records.push({ kind: 'authority.resource', tileX: x, tileY: y, ordinal: i, value: { kind: 'tree_oak' } });
  }
  records.push({ kind: 'authority.ground.transition', tileX: 31, tileY: 30, ordinal: 1, value: { contourLevel: 0, kind: 'slope', direction: 'up', lowerTileX: 31, lowerTileY: 30, upperTileX: 31, upperTileY: 29 } });
  const source = { there: true, manifest: { width: 64, height: 64, sourceHash: 'one', metadata: {} }, peekChunk: () => source.there ? { cx: 0, cy: 0, arrays: { biomes, elevations }, cellParts: {}, records } : undefined };
  return source as unknown as FarmChunkSource & { there: boolean };
}
const stored = (source: FarmChunkSource) => { const land = farmGroundOf(farmGroundFromChunks(source, plot)!, plot); return { land, row: { spaceId: 10_004, ...plot, ground: [...writeFarmLand(land)] } }; };

describe('a farm on the land of the island, in the game of a player', () => {
  const source = map(), { land, row } = stored(source), space = farmSpace(row, source, 7, registry)!, { terrain } = space;
  it('has the stairs its owner built, under another version, so that nothing old stays on the screen', () => {
    const keeper = new FarmSpaceKeeper(), patch = { key: 'one', source }, plain = keeper.of(row, patch, 7, registry)!;
    const stair = Array.from({ length: 1_600 }, (_, n) => ({ kind: 'wood' as const, climb: 'up' as const, tileX: 80 + n % 40, tileY: 80 + Math.floor(n / 40) })).find(at => farmStairRefusal(plain, at) === null)!;
    const built = keeper.of(row, patch, 7, registry, [stair])!;
    expect(keeper.of(row, patch, 7, registry, [{ ...stair }])).toBe(built);
    expect(built.terrain.version).not.toBe(plain.terrain.version);
    expect(built.terrain.terrainTransitions).toContainEqual(expect.objectContaining({ made: 'wood', lowerTileX: stair.tileX, lowerTileY: stair.tileY }));
    expect(built.ground).toEqual(farmCollision(farmLandWithStairs(land, plot, [stair]), plot, 'ground'));
    expect(built.bare.stairs).toEqual(land.stairs);
  });
  it('shows the stairs of the farm next door in its cliff', () => {
    // Six island tiles further west the same hill goes on.
    const beside = { tileX: plot.tileX - 6, tileY: plot.tileY }, theirs = farmGroundOf(farmGroundFromChunks(source, beside)!, beside);
    const stair = Array.from({ length: 1_600 }, (_, n) => ({ kind: 'stone' as const, climb: 'up' as const, tileX: 80 + n % 40, tileY: 80 + Math.floor(n / 40) })).find(at => farmStairRefusal({ land: theirs, plot: beside }, at) === null)!;
    const seen = farmSpace(row, source, 7, registry, [], [{ plot: beside, stairs: [stair, { ...stair, tileX: 40 }] }])!;
    const lanes = seen.terrain.terrainTransitions!.filter(({ made }) => made === 'stone');
    expect(lanes.map(({ lowerTileX, lowerTileY }) => [lowerTileX, lowerTileY])).toEqual([-1, 0, 1].map(n => [stair.tileX - 48 + n, stair.tileY]));
    expect(seen.ground).toEqual(space.ground);
  });
  it('stops the player exactly where the world does', () => {
    for (const medium of ['ground', 'water'] as const) expect(space[medium]).toEqual(farmCollision(land, plot, medium));
    expect(terrain.blocked).toBe(space.ground.blocked);
  });
  it('goes on beyond the line as the land does inside', () => {
    expect([terrain.width, terrain.biomes.length, terrain.version]).toEqual([208, 208 * 208, 7]);
    const at = (x: number, y: number) => y * 208 + x, river = SURVIVAL_BIOMES.indexOf('freshwater');
    // The river runs through the farm from edge to edge of what is seen, and the hill reaches from west to east.
    for (let y = 0; y < 208; y += 1) expect([y, Array.from({ length: 24 }, (_, n) => terrain.biomes[at(104 + n, y)]).includes(river)]).toEqual([y, true]);
    for (let x = 0; x < 208; x += 1) expect([x, terrain.elevations[at(x, 60)], terrain.elevations[at(x, 140)]]).toEqual([x, 1, 0]);
    const names = new Set(terrain.terrainTransitions!.map(stair => `${stair.lowerTileX},${stair.lowerTileY},${stair.direction}`));
    expect(names.size).toBe(terrain.terrainTransitions!.length); expect(names.size).toBeGreaterThan(0);
  });
  it('shows the wood beyond the line and leaves the farm itself to its rows', () => {
    expect(space.beyond.length).toBeGreaterThan(200); expect(space.flowers.length).toBeGreaterThan(200);
    for (const { tileX, tileY } of [...space.beyond, ...space.flowers]) expect(tileX < 79 || tileX > 120 || tileY < 79 || tileY > 120).toBe(true);
    expect(space.beyond.every(row => row.ambientOnly === true && row.kind === 'tree_oak')).toBe(true);
    expect(new Set(space.beyond.map(({ id }) => id)).size).toBe(space.beyond.length);
  });
  it('keeps the land of the farm when the island has changed since', () => {
    const later = farmSpace(row, map('desert'), 8, registry)!, at = 100 * 208 + 85;
    expect(SURVIVAL_BIOMES[later.terrain.biomes[at]!]).toBe('forest'); expect(SURVIVAL_BIOMES[later.terrain.biomes[100 * 208 + 60]!]).toBe('desert');
  });
  it('waits for the map, and says so when a stored land cannot be read', () => {
    const slow = map(); slow.there = false;
    expect(farmSpace(row, slow, 1, registry)).toBeNull();
    expect(() => farmSpace({ ...row, ground: [7] }, source, 1, registry)).toThrow('farm_land_unreadable');
  });
  it('keeps island ramps and side trails out of builtStairs and paints them with the wall painter (BUG-199)', () => {
    const metadata = { terrain: { defaultCliffFamily: 'stone_1', cliffFamilyIds: ['stone_1'] } };
    const rampMap = (look?: 'ramp') => {
      const cells = WORLD_CHUNK_STRIDE ** 2, biomes = new Uint8Array(cells).fill(SURVIVAL_BIOMES.indexOf('meadow')), elevations = new Int16Array(cells);
      for (let i = 0; i < cells; i += 1) if (Math.floor(i / WORLD_CHUNK_STRIDE) - 1 < 30) elevations[i] = 1;
      const records = [31, 32].map((x, n) => ({ kind: 'authority.ground.transition', tileX: x, tileY: 30, ordinal: n + 1, value: { contourLevel: 1, kind: 'slope', direction: 'up', ...(look === undefined ? {} : { look }), lowerTileX: x, lowerTileY: 30, upperTileX: x, upperTileY: 29 } }));
      return { manifest: { width: 64, height: 64, sourceHash: 'ramp', metadata }, peekChunk: () => ({ cx: 0, cy: 0, arrays: { biomes, elevations }, cellParts: {}, records }) } as unknown as FarmChunkSource;
    };
    const plainSrc = rampMap(), rampSrc = rampMap('ramp');
    const plainSpace = farmSpace(stored(plainSrc).row, plainSrc, 1, registry)!, rampSpace = farmSpace(stored(rampSrc).row, rampSrc, 1, registry)!;
    expect(rampSpace.terrain.terrainTransitions!.every(s => s.look === 'ramp')).toBe(true);
    expect(rampSpace.terrain.terrainTransitions).toHaveLength(2);
    const squareX = Math.floor(rampSpace.terrain.terrainTransitions![0]!.lowerTileX / 16), squareY = Math.floor((rampSpace.terrain.terrainTransitions![0]!.lowerTileY - 1) / 16);
    const rampWallName = farmPainter(rampSpace.terrain).name('wall', squareX, squareY);
    const plainWallName = farmPainter(plainSpace.terrain).name('wall', squareX, squareY);
    expect(rampWallName).not.toBeNull();
    expect(rampWallName).not.toBe(plainWallName);

    const cells = WORLD_CHUNK_STRIDE ** 2, biomes = new Uint8Array(cells).fill(SURVIVAL_BIOMES.indexOf('meadow')), elevations = new Int16Array(cells);
    for (let i = 0; i < cells; i += 1) if (i % WORLD_CHUNK_STRIDE - 1 >= 32) elevations[i] = 1;
    const trailRecords = [29, 30].map((y, n) => ({ kind: 'authority.ground.transition', tileX: 31, tileY: y, ordinal: n + 1, value: { contourLevel: 1, kind: 'slope', direction: 'right', look: 'trail', long: 6, lowerTileX: 31, lowerTileY: y, upperTileX: 32, upperTileY: y } }));
    const trailSrc = { manifest: { width: 64, height: 64, sourceHash: 'trail', metadata }, peekChunk: () => ({ cx: 0, cy: 0, arrays: { biomes, elevations }, cellParts: {}, records: trailRecords }) } as unknown as FarmChunkSource;
    const trailSpace = farmSpace(stored(trailSrc).row, trailSrc, 1, registry)!;
    expect(trailSpace.terrain.terrainTransitions!.every(s => s.look === 'trail' && s.long === 6)).toBe(true);
    expect(builtStairs(trailSpace.terrain.terrainTransitions!)).toEqual([]);
    const tx = Math.floor(trailSpace.terrain.terrainTransitions![0]!.lowerTileX / 16), ty = Math.floor((trailSpace.terrain.terrainTransitions![0]!.lowerTileY - 1) / 16);
    expect(farmPainter(trailSpace.terrain).paint('wall', tx, ty)).not.toBeNull();
  });
});
