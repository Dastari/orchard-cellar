import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canonicalChunkJson, decodeWorldChunk, encodeWorldChunk, worldChunkHash, WORLD_CHUNK_SIZE, type ChunkJson, type WorldChunk, type WorldChunkManifest, type WorldChunkRecord } from '@orchard/sim/world-chunk';

/**
 * A publication of any size for measurements, made of the chunks of a real one laid side by side. The ground, the walls and
 * the things on it are as dense as on the island of today. Only for private worlds and offline runs, never for players.
 */
export interface SyntheticLand { readonly manifest: WorldChunkManifest; readonly blobs: ReadonlyMap<string, Uint8Array> }
const TILE_UNITS = 256;
/** Rows of a chunk that belong to one generated island and have no meaning when the chunk lies elsewhere. */
const ISLAND_ONLY = /^(?:authority\.(?:resource|resourcePlacement|suppressedObstacleKey|walkable)|terrain\.picture|generatedResource|resourcePlacements|decoration|landmarks|clientGround\..*|clientWater\..*)$/u;

function moved(value: ChunkJson, dx: number, dy: number, units: number): ChunkJson {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value as Record<string, ChunkJson>).map(([key, entry]) => [key, typeof entry !== 'number' ? entry
    : /^(?:tileX|lowerTileX|upperTileX|x)$/u.test(key) ? entry + dx : /^(?:tileY|lowerTileY|upperTileY|y)$/u.test(key) ? entry + dy
      : key === 'left' || key === 'right' ? entry + dx * units : key === 'top' || key === 'bottom' ? entry + dy * units : entry]));
}

/** `folder` holds manifest.json and the .bin files it names. `keepIsland` lays the real island at the north-west corner as it is. */
export function syntheticLand(folder: string, columns: number, rows: number, options: { readonly spaceId?: number; readonly blobFolder?: string } = {}): SyntheticLand {
  const source = JSON.parse(readFileSync(resolve(folder, 'manifest.json'), 'utf8')) as WorldChunkManifest;
  const spaceId = options.spaceId ?? source.spaceId, across = Math.ceil(source.width / WORLD_CHUNK_SIZE), down = Math.ceil(source.height / WORLD_CHUNK_SIZE);
  const heads = new Map(source.chunks.map((head) => [`${head.cx}:${head.cy}`, head])), decoded = new Map<string, WorldChunk>();
  const real = (cx: number, cy: number): WorldChunk => {
    const key = `${cx}:${cy}`; let chunk = decoded.get(key);
    if (chunk === undefined) { const { contentHash } = heads.get(key)!; chunk = decodeWorldChunk(new Uint8Array(readFileSync(resolve(options.blobFolder ?? folder, `${contentHash}.bin`))), contentHash); decoded.set(key, chunk); }
    return chunk;
  };
  const ordinals = new Map<string, number>(), next = (kind: string): number => { const at = ordinals.get(kind) ?? 0; ordinals.set(kind, at + 1); return at; };
  const island = spaceId === source.spaceId;
  // The copies come after everything the island has.
  if (island) for (let cy = 0; cy < down; cy++) for (let cx = 0; cx < across; cx++) for (const { kind, ordinal, value } of real(cx, cy).records) {
    ordinals.set(kind, Math.max(ordinals.get(kind) ?? 0, ordinal + 1));
    const group = (value as { group?: string }).group; if (group === 'authored') { const key = `${kind}/authored`; ordinals.set(key, Math.max(ordinals.get(key) ?? 0, (value as { ordinal: number }).ordinal + 1)); }
  }
  const blobs = new Map<string, Uint8Array>(), chunks: WorldChunkManifest['chunks'][number][] = [];
  // A land of its own ends in open sea to the south, two chunks deep, as the island does.
  const from = (cy: number) => !island && rows > 2 && cy >= rows - 2 ? down - (rows - cy) : cy % down;
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < columns; cx++) {
    const chunk = real(cx % across, from(cy)), { contentHash: _hash, records: found, ...rest } = chunk, stays = island && cx < across && cy < down;
    const dx = (cx - cx % across) * WORLD_CHUNK_SIZE, dy = (cy - from(cy)) * WORLD_CHUNK_SIZE;
    const records: readonly WorldChunkRecord[] = stays ? found : found.filter(({ kind }) => !ISLAND_ONLY.test(kind)).map((record) => {
      const value = moved(record.value, dx, dy, TILE_UNITS) as Record<string, ChunkJson>, boxed = 'group' in value;
      return { kind: record.kind, ordinal: next(record.kind), tileX: record.tileX + dx, tileY: record.tileY + dy, value: boxed ? { ...value, group: 'authored', ordinal: next(`${record.kind}/authored`) } : value };
    });
    const bytes = encodeWorldChunk({ ...rest, authoritySchema: 2, spaceId, cx, cy, records } as unknown as Parameters<typeof encodeWorldChunk>[0]);
    const contentHash = decodeWorldChunk(bytes).contentHash;
    blobs.set(contentHash, bytes); chunks.push({ cx, cy, contentHash, byteLength: bytes.byteLength });
  }
  const none = { count: 0, hash: worldChunkHash(new TextEncoder().encode(canonicalChunkJson([]))) }, authority = source.metadata['authority'] as Record<string, ChunkJson>;
  const metadata = island ? source.metadata : { ...source.metadata, authority: { ...authority, resources: none, resourcePlacements: none, generatedSuppressions: [], combatRegions: [] } };
  return { manifest: { ...source, spaceId, width: columns * WORLD_CHUNK_SIZE, height: rows * WORLD_CHUNK_SIZE, metadata, chunks }, blobs };
}
