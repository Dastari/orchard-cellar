import { describe, expect, it } from 'vitest';
import { farmGroundFromChunks, type FarmChunkSource } from './farm-land-chunks.js';
import { farmPlotRefusal } from './farm-land-plots.js';
import { SURVIVAL_BIOMES } from './survival-biomes.js';
import { WORLD_CHUNK_HALO, WORLD_CHUNK_SIZE as SIZE, WORLD_CHUNK_STRIDE, type WorldChunk, type WorldChunkManifest, type WorldChunkRecord } from './world-chunk.js';

/** A map of two pieces side by side, drawn by a function of the tile. */
function pieces(kind: (x: number, y: number) => string, level: (x: number, y: number) => number, records: readonly Omit<WorldChunkRecord, 'ordinal'>[] = [], paved: readonly (readonly [number, number])[] = []): FarmChunkSource & { readonly loaded: Set<number> } {
  const loaded = new Set([0, 1]), chunks = [0, 1].map(cx => {
    const biomes = new Uint8Array(WORLD_CHUNK_STRIDE ** 2), elevations = new Int16Array(WORLD_CHUNK_STRIDE ** 2), cliffFamilies = new Uint8Array(WORLD_CHUNK_STRIDE ** 2), solidBlocked = new Uint8Array(WORLD_CHUNK_STRIDE ** 2);
    for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) {
      const at = (y + WORLD_CHUNK_HALO) * WORLD_CHUNK_STRIDE + x + WORLD_CHUNK_HALO;
      biomes[at] = SURVIVAL_BIOMES.indexOf(kind(cx * SIZE + x, y) as never); elevations[at] = level(cx * SIZE + x, y); cliffFamilies[at] = cx;
    }
    const cellParts = Object.fromEntries(paved.filter(([x]) => Math.floor(x / SIZE) === cx).map(([x, y]) => [String(y * SIZE + x % SIZE), [{ slot: 'surface', family: 'cobble' }]]));
    return { cx, cy: 0, arrays: { biomes, elevations, cliffFamilies, solidBlocked }, cellParts, records: records.map((record, ordinal) => ({ ...record, ordinal })).filter(({ tileX }) => Math.floor(tileX / SIZE) === cx) } as unknown as WorldChunk;
  });
  const manifest = { width: 2 * SIZE, height: SIZE, metadata: { terrain: { cliffFamilyIds: ['snowy'], defaultCliffFamily: 'plain' }, document: { prefabs: [{ id: 'house', placements: [{ assetName: 'building_cf_farmhouse' }] }, { id: 'pear', placements: [{ assetName: 'tree_cf_pear_mature' }] }, { id: 'fern', placements: [{ assetName: 'nature_cf_fern_01' }] }] } } } as unknown as WorldChunkManifest;
  return { manifest, loaded, peekChunk: (cx, cy) => cy === 0 && loaded.has(cx) ? chunks[cx] : undefined };
}
const plot = { tileX: 62, tileY: 30 }, land = (x: number): string => x < 64 ? 'meadow' : 'desert';

describe('the island read from the published map', () => {
  it('is whole across the seam of two pieces, and open sea outside the map', () => {
    const ground = farmGroundFromChunks(pieces(land, (_, y) => y < 32 ? 1 : 0), plot)!;
    expect([ground.kind(63, 30), ground.kind(64, 30), ground.level(64, 31), ground.level(64, 32), ground.cliff!(63, 30), ground.cliff!(64, 30)]).toEqual(['meadow', 'desert', 1, 0, 'plain', 'snowy']);
    expect(farmGroundFromChunks(pieces(land, () => 0), { tileX: 2, tileY: 2 })!.kind(-3, 1)).toBe('water');
    expect(() => ground.kind(20, 30)).toThrow('farm_ground_out_of_reach');
  });
  it('is not there while a piece is still on its way', () => {
    const map = pieces(land, () => 0);
    map.loaded.delete(1);
    expect(farmGroundFromChunks(map, plot)).toBeNull();
    expect(farmGroundFromChunks(map, { tileX: 20, tileY: 30 })).not.toBeNull();
  });
  it('takes a tree as the kind the map made of it', () => {
    const map = pieces(land, () => 0, [{ kind: 'resourcePlacements', tileX: 62, tileY: 30, value: { id: '7', originKind: 'tree_oak', kind: 'tree_spruce' } }, { kind: 'authority.resource', tileX: 62, tileY: 30, value: { kind: 'tree_oak', suppressed: false } },
      { kind: 'authority.resource', tileX: 63, tileY: 30, value: { kind: 'tree_oak', suppressed: true } }, { kind: 'resourcePlacements', tileX: 63, tileY: 30, value: { id: '8', originKind: 'tree_oak', kind: 'tree_spruce' } }]);
    const ground = farmGroundFromChunks(map, plot)!;
    expect([ground.tree(62, 30), ground.tree(63, 30)]).toEqual(['tree_spruce', null]);
  });
  it('knows trees, stones, stairs and paths, and keeps a distance only from what people put there', () => {
    const object = (prefabId: string, tileX: number, tileY: number): Omit<WorldChunkRecord, 'ordinal'> => ({ kind: 'objects', tileX, tileY, value: { prefabId } });
    const resource = (kind: string, tileX: number, tileY: number, suppressed = false): Omit<WorldChunkRecord, 'ordinal'> => ({ kind: 'authority.resource', tileX, tileY, value: { kind, suppressed } });
    const stair = { contourLevel: 1, kind: 'slope', direction: 'up', lowerTileX: 64, lowerTileY: 32, upperTileX: 64, upperTileY: 31 } as const;
    const map = pieces(land, (_, y) => y < 32 ? 1 : 0, [resource('tree_oak', 62, 30), resource('ore_iron', 63, 30), resource('tree_oak', 65, 30, true), object('pear', 66, 33), object('fern', 62, 33), object('house', 55, 25), { kind: 'authority.ground.transition', tileX: 64, tileY: 32, value: stair }], [[70, 40]]);
    const ground = farmGroundFromChunks(map, plot)!;
    expect([ground.tree(62, 30), ground.tree(65, 30), ground.tree(66, 33), ground.tree(62, 33)]).toEqual(['tree_oak', null, 'tree_pear', null]);
    expect(ground.things!(63, 30)).toEqual([{ kind: 'ore_iron', count: 1 }]);
    expect(ground.stairs).toEqual([stair]);
    expect(ground.places).toEqual([{ tileX: 55, tileY: 25 }]);
    expect(ground.kind(70, 40)).toBe('paving');
    expect(farmPlotRefusal(ground, plot, ground.places)).toBeNull();
    expect(farmPlotRefusal(ground, { tileX: 58, tileY: 28 }, ground.places)).toBe('place');
  });
});
