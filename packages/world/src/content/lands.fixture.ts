import { canonicalChunkJson, type ChunkJson, decodeWorldChunk, encodeWorldChunk, worldChunkHash, WORLD_CHUNK_STRIDE, type WorldChunkManifest } from '@orchard/sim/world-chunk';
import { landMapId } from './lands.js';

const CELLS = WORLD_CHUNK_STRIDE ** 2;
export const LAND = { spaceId: 7, sizeTiles: 128 };
const stamp = (all: readonly ChunkJson[]) => ({ count: all.length, hash: worldChunkHash(new TextEncoder().encode(canonicalChunkJson(all))) });
export const quiet = { info: () => undefined, warn: () => undefined, time: () => undefined, timeEnd: () => undefined };

/** A land of one chunk whose whole ground has this height, with these trees; no resource stamp and no island behind it. */
export function land(spaceId: number, height: number, size = { width: 64, height: 64 }, trees: readonly { readonly id: number; readonly kind: string; readonly tileX: number; readonly tileY: number }[] = []) {
  const resources = trees.map(({ id, kind, tileX, tileY }) => ({ id, kind, generatedTile: { tileX, tileY }, effectiveTile: { tileX, tileY }, suppressed: false }));
  const bytes = encodeWorldChunk({ schema: 1, mediumSchema: 1, authoritySchema: 1, spaceId, cx: 0, cy: 0, assetRevision: 'art',
    arrays: { medium: new Uint8Array(CELLS), solidBlocked: new Uint8Array(CELLS), biomes: new Uint8Array(CELLS), 'authority.ground.blocked': new Uint8Array(CELLS),
      'authority.ground.elevations': new Int16Array(CELLS).fill(height), 'authority.ground.terrainPlaneBlocked': new Uint8Array(CELLS),
      'authority.ground.horseJumpableTerrain': new Uint8Array(CELLS), 'authority.water.blocked': new Uint8Array(CELLS).fill(1), 'authority.combatRegion': new Uint8Array(CELLS) },
    records: resources.map((value, ordinal) => ({ kind: 'authority.resource', ordinal, ...value.generatedTile, value })), assetIds: [], atlasPackIds: [] });
  const contentHash = decodeWorldChunk(bytes).contentHash;
  const manifest: WorldChunkManifest = { schema: 1, chunkSize: 64, spaceId, ...size, assetRevision: 'art', sourceRevision: 4, sourceHash: `land-${height}`,
    metadata: { channels: { 'authority.ground.terrainPlaneBlocked': { type: 'u8', planes: 1 } }, biomePalette: ['meadow'], document: { id: landMapId(spaceId), prefabs: [] },
      authority: { schema: 1, combatRegions: [], generatedSuppressions: [], resources: stamp(resources), resourcePlacements: stamp([]),
        collisions: { ground: { hasTraversalChannels: false, terrainMinimumElevation: 0, terrainTransitions: [] }, water: { hasTraversalChannels: false } } } },
    chunks: [{ cx: 0, cy: 0, contentHash, byteLength: bytes.length }] };
  return { manifest, blobs: new Map([[contentHash, bytes]]) };
}
