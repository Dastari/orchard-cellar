import { bootstrapContentRegistry, createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, type MapDocumentV3 } from '@orchard/sim';
import { mapObjectConnectionMasks } from '@orchard/sim/connected-objects';
import { decodeWorldChunk, WORLD_CHUNK_AUTHORITY_CHANNELS, WORLD_CHUNK_SIZE, type WorldChunk } from '@orchard/sim/world-chunk';
import { describe, expect, it } from 'vitest';
import { drawnPictures, withPieces, type Piece } from './drawn-pictures.fixture.js';
import { materializeWorldChunks, type WorldChunkSnapshot } from './materialize.js';

const WIDTH = WORLD_CHUNK_SIZE * 3, HEIGHT = WORLD_CHUNK_SIZE;
const map = (pieces: readonly Piece[]): MapDocumentV3 => normalizeMapDocumentV3(withPieces(
  migrateMapDocumentV2(createEmptyMapDocument({ id: 'walls', title: 'Walls', width: WIDTH, height: HEIGHT })), pieces));

function squares(document: MapDocumentV3): readonly WorldChunk[] {
  const size = WIDTH * HEIGHT, authority = Object.entries(WORLD_CHUNK_AUTHORITY_CHANNELS);
  const snapshot = {
    terrain: { width: WIDTH, height: HEIGHT, spaceId: 0 }, document,
    channels: { medium: new Uint8Array(size), solidBlocked: new Uint8Array(size),
      ...Object.fromEntries(authority.map(([name, type]) => [name, type === 'i16' ? new Int16Array(size) : new Uint8Array(size)])) },
    records: document.objects.map((value, ordinal) => ({ kind: 'objects', ordinal, tileX: value.tileX, tileY: value.tileY, value })),
    metadata: { channels: { medium: { type: 'u8' }, solidBlocked: { type: 'u8' }, ...Object.fromEntries(authority.map(([name, type]) => [name, { type }])) }, collisions: {} },
  } as unknown as WorldChunkSnapshot;
  return materializeWorldChunks(snapshot, { mapId: 'walls', revision: 1, contentHash: '00000000', documentJson: JSON.stringify(document) },
    bootstrapContentRegistry(), { atlasPackIdsForAssets: ids => ids.map(id => `pack:${id}`) }).blobs.map(blob => decodeWorldChunk(blob));
}

const drawn = (document: MapDocumentV3) => [0, 1, 2].map(cx => drawnPictures(document).get(`${cx}:0`) ?? new Set<string>());
const walls = (chunk: WorldChunk) => chunk.assetIds.filter(asset => asset.startsWith('prop_'));

describe('the pictures of walls that join themselves', () => {
  it('are named by the squares they stand in, and by no other', () => {
    const document = map([
      ['prop_fortress_wall', 5, 5], ['prop_fortress_wall', 6, 5], ['prop_fortress_wall_pier_lamp', 7, 5], ['prop_palace_walk', 9, 9],
      ['prop_garden_wall', 20, 20], ['prop_old_stone_wall_ivy', 30, 30],
      // Fences are drawn from the sheet of their family, whichever of its pictures the prefab names.
      ['prop_cf_fence_horizontal', 70, 8], ['prop_cf_willow_boundary_hedge_5', 72, 8],
    ]);
    const chunks = squares(document), shown = drawn(document);
    chunks.forEach((chunk, index) => {
      for (const asset of shown[index]!) {
        expect(chunk.assetIds, `square ${index}`).toContain(asset);
        expect(chunk.atlasPackIds, `square ${index}`).toContain(`pack:${asset}`);
      }
    });
    expect(shown[1]).toEqual(new Set(['prop_cf_join_wood_fence', 'prop_cf_join_hedge']));
    expect(walls(chunks[0]!)).toEqual(['prop_fortress_wall', 'prop_fortress_wall_pier_lamp', 'prop_garden_wall', 'prop_old_stone_wall_ivy', 'prop_palace_walk']);
    expect(walls(chunks[1]!)).toEqual(['prop_cf_fence_horizontal', 'prop_cf_join_hedge', 'prop_cf_join_wood_fence', 'prop_cf_willow_boundary_hedge_5']);
    expect(walls(chunks[2]!)).toEqual([]);
  });
  it('are named on both sides of an edge that a wall crosses', () => {
    const document = map([['prop_old_stone_wall', 62, 4], ['prop_old_stone_wall', 63, 4], ['prop_old_stone_wall', 64, 4], ['prop_garden_wall', 63, 9], ['prop_old_stone_low_wall', 128, 9]]);
    const chunks = squares(document);
    expect(chunks.map(walls)).toEqual([['prop_garden_wall', 'prop_old_stone_wall'], ['prop_old_stone_wall'], ['prop_old_stone_low_wall']]);
    drawn(document).forEach((shown, index) => { for (const asset of shown) expect(walls(chunks[index]!)).toContain(asset); });
  });
  it('are named where a piece was laid by hand in Studio and joins nothing', () => {
    const document = map([['prop_palace_high_wall', 10, 4, true], ['prop_cf_fence_corner', 70, 4, true]]);
    expect(mapObjectConnectionMasks(document).size).toBe(0);
    const chunks = squares(document);
    expect(chunks.map(walls)).toEqual([['prop_palace_high_wall'], ['prop_cf_fence_corner'], []]);
    drawn(document).forEach((shown, index) => { for (const asset of shown) expect(walls(chunks[index]!)).toContain(asset); });
  });
  it('leaves the pictures of the ground in every square', () => {
    const [first, , empty] = squares(map([['prop_fortress_wall', 5, 5]]));
    const ground = empty!.assetIds;
    expect(ground).toEqual(expect.arrayContaining(['tile_cf_grass', 'tile_cf_water', 'tile_cf_beach', 'tile_cf_basic_cliff', 'tile_cf_desert_cliff', 'tile_cf_path']));
    expect(first!.assetIds).toEqual(expect.arrayContaining([...ground]));
  });
});
