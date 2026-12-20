import { expect, it } from 'vitest';
import { AuthorityCollisionBuilder } from './chunk-collision.js';
import { authorityChunkFixture, runtimeChunkFixture } from './chunk-runtime.fixture.js';
import { verifyRuntimeChunk } from './chunk-runtime.js';
import { decodeWorldChunk, encodeWorldChunk, publicationBlobReader, worldChunkHash, WORLD_CHUNK_STRIDE } from './world-chunk.js';

it.each([0, 1, 2, 3, 4])('checks every binary lane within aligned and unaligned channel views at offset %i', offset => {
  const { arrays, records } = authorityChunkFixture();
  const length = WORLD_CHUNK_STRIDE ** 2 * 2;
  const storage = new Uint8Array(length + offset + 4).fill(255);
  const plane = storage.subarray(offset, offset + length).fill(1);
  arrays['authority.ground.terrainPlaneBlocked'] = plane;
  const chunk = { schema: 1, authoritySchema: 1, cx: 0, cy: 0, spaceId: 0, assetRevision: 'test',
    arrays, records, assetIds: [], atlasPackIds: [] } as const;
  expect(decodeWorldChunk(encodeWorldChunk(chunk)).arrays['authority.ground.terrainPlaneBlocked']).toEqual(plane);
  for (let lane = 0; lane < 4; lane++) {
    for (const invalid of [2, 128, 255]) {
      plane[length - 4 + lane] = invalid;
      expect(() => encodeWorldChunk(chunk)).toThrow(/Invalid authority channel authority\.ground\.terrainPlaneBlocked/u);
      plane[length - 4 + lane] = 1;
    }
  }
});

it.each([0, Number.MAX_SAFE_INTEGER])('refuses invalid whole-map ordinal %i and preserves diagnostic order', ordinal => {
  const { manifest, blobs } = runtimeChunkFixture([[0, 0]], { authority: true });
  const authority = { schema: 1, combatRegions: [], generatedSuppressions: [], collisions: { ground: {}, water: {} } };
  const channels = { 'authority.ground.terrainPlaneBlocked': { planes: 2 } };
  const builder = new AuthorityCollisionBuilder({ ...manifest, metadata: { authority, channels } },
    { originX: 0, originY: 0, width: 64, height: 64 }, { extraRecordKinds: ['objects'] });
  const records = [1, 0, ordinal].map((order, index) => ({ kind: 'objects', ordinal: order, tileX: 0, tileY: 0, value: index }));
  expect(builder.add({ ...decodeWorldChunk(blobs[0]!), records }, 0, 0)).toBeUndefined();
  const { ground } = builder.compose('exact', false);
  expect(builder.records('objects')).toEqual(ordinal === 0 ? [1, 2, 0] : [1, 0, 2]);
  expect(builder.orderIssues).toEqual(['objects']);
  builder.arrays['authority.ground.blocked']!.fill(0);
  expect(ground.blocked[0]).toBe(1);
});

it.each([0, 1, 2, 3])('keeps ownership and signed channel parity at wire offset %i', offset => {
  const { manifest, blobs } = runtimeChunkFixture([[0, 0]], { authority: true });
  const wire = new Uint8Array(blobs[0]!.length + offset + 1).subarray(offset, -1);
  wire.set(blobs[0]!);
  const owned = verifyRuntimeChunk(wire, manifest, 0, 0);
  const borrowed = verifyRuntimeChunk(wire, manifest, 0, 0, undefined, 'borrow');
  const reader = publicationBlobReader(() => wire);
  const cached = verifyRuntimeChunk(wire, manifest, 0, 0, reader, 'borrow');
  expect(borrowed.arrays).toEqual(owned.arrays);
  expect(borrowed.arrays['medium']!.buffer).toBe(wire.buffer);
  const elevations = 'authority.ground.elevations';
  expect(borrowed.arrays[elevations]![0]).toBe(-2);
  expect(cached.arrays['medium']!.buffer).not.toBe(wire.buffer);
  expect(owned.arrays['medium']!.buffer).not.toBe(wire.buffer);
  wire.fill(0);
  expect(owned.arrays[elevations]![0]).toBe(-2);
  expect(cached.arrays[elevations]![0]).toBe(-2);
});

it.each([0, 1, 2, 3])('rejects corruption at both ends of borrowed binary channels, offset %i', offset => {
  const { manifest, blobs } = runtimeChunkFixture([[0, 0]], { authority: true });
  const wire = new Uint8Array(blobs[0]!.length + offset).subarray(offset);
  wire.set(blobs[0]!);
  const check = () => verifyRuntimeChunk(wire, manifest, 0, 0, undefined, 'borrow');
  const plane = check().arrays['authority.ground.terrainPlaneBlocked']!;
  for (const index of [0, 1, 2, 3, plane.length - 4, plane.length - 3, plane.length - 2, plane.length - 1]) {
    wire.set(blobs[0]!);
    plane[index] = 2;
    expect(check).toThrow(/hash mismatch/);
    const contentHash = worldChunkHash(wire.subarray(40));
    wire.set(Uint8Array.from(contentHash.match(/../g)!, pair => parseInt(pair, 16)), 8);
    const changed = { ...manifest, chunks: [{ ...manifest.chunks[0]!, contentHash }] };
    expect(() => verifyRuntimeChunk(wire, changed, 0, 0, undefined, 'borrow')).toThrow(/Invalid authority channel/);
  }
});
