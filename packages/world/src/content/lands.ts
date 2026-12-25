import type { ContentRegistry, GeneratedSurvivalResource, SpaceContentDefinition } from '@orchard/sim';
import {
  ChunkAuthorityDispatcher, type ChunkAuthorityDispatcherOptions, type ChunkAuthoritySource, type ChunkShadowRowView,
} from './chunk-authority-dispatch.js';
import type { WorldChunk } from '@orchard/sim/world-chunk';
import type { LiveIslandCollisionRuntime } from './chunk-authority-runtime.js';

/**
 * Lands beside the island (wiki: Architecture/Large Lands). A land is a space of the content with `generator: "land"`; its
 * ground is a chunk publication of its own under its own space id. It has no map row on the server: the publication is the
 * whole truth, made from the file of the land. Every land has its own dispatcher, so that a publication of one never drops
 * the ground of another, and only lands with somebody on them are ever put together.
 */
export type LandSpace = SpaceContentDefinition & { readonly generator: 'land' };

/** What a publication of a land calls itself in `world_chunk_shadow.mapId`. */
export const landMapId = (spaceId: number): string => `land-${spaceId}`;

export function landSpace(registry: Pick<ContentRegistry, 'spaces'>, spaceId: number): LandSpace | null {
  for (const space of registry.spaces.values()) if (space.spaceId === spaceId) return space.generator === 'land' && space.retired !== true ? space as LandSpace : null;
  return null;
}

/** Ids of what stands on a land: each land has its own room, far above the island, its farms and its planted trees. */
const LAND_RESOURCE_ROOM = 2 ** 32;
const LAND_RESOURCE_FIRST = 2 ** 44;
export const landResourceId = (spaceId: number, index: number): number => LAND_RESOURCE_FIRST + spaceId * LAND_RESOURCE_ROOM + index;
export function isLandResourceId(spaceId: number, id: bigint): boolean {
  const first = BigInt(landResourceId(spaceId, 0));
  return id >= first && id < first + BigInt(LAND_RESOURCE_ROOM);
}

/** The small row that says which publication a land serves, so that nobody has to read its large manifest to find out. */
export interface LandHead { readonly revision: number; readonly contentHash: string }

interface KeptLand {
  readonly sizeTiles: number;
  readonly dispatcher: ChunkAuthorityDispatcher;
  /** What was served last and for which head. */
  served?: { readonly head: string; readonly runtime: LiveIslandCollisionRuntime };
  source?: { readonly key: string; readonly head: { readonly revision: number; readonly contentHash: string } };
}

export class LandRuntimes {
  readonly #lands = new Map<number, KeptLand>();
  constructor(private readonly options: Pick<ChunkAuthorityDispatcherOptions, 'logger'> = {}) {}

  /** A land that changed its size in the content starts anew. */
  #land(land: Pick<LandSpace, 'spaceId' | 'sizeTiles'>): KeptLand {
    const kept = this.#lands.get(land.spaceId);
    if (kept?.sizeTiles === land.sizeTiles) return kept;
    const next: KeptLand = { sizeTiles: land.sizeTiles, dispatcher: new ChunkAuthorityDispatcher({ ...this.options,
      worldSize: { width: land.sizeTiles, height: land.sizeTiles }, land: { spaceId: land.spaceId, mapId: landMapId(land.spaceId) } }) };
    this.#lands.set(land.spaceId, next);
    return next;
  }

  /** The ground of a land, or null when nothing whole is published. `head` is any head row of the land. */
  select(land: Pick<LandSpace, 'spaceId' | 'sizeTiles'>, head: LandHead | null, source: Omit<ChunkAuthoritySource, 'liveMap'>): LiveIslandCollisionRuntime | null {
    if (head === null) return null;
    const kept = this.#land(land), key = `${head.revision}:${head.contentHash}`;
    if (kept.served?.head === key) return kept.served.runtime;
    const shadow = source.shadow();
    const runtime = kept.dispatcher.select({ ...source, shadow: () => shadow, liveMap: () => ownSource(kept, shadow) });
    if (runtime === null) delete kept.served; else kept.served = { head: key, runtime };
    return runtime;
  }

  /** Why the last try gave nothing, for the refusal of a publication. */
  reason(spaceId: number): string | null { return this.#lands.get(spaceId)?.dispatcher.status().lastResolution?.reason ?? null; }

  /** A chunk was handed in, and is decoded already: whoever puts the land together next need not read it again (BUG-228). `land` is null for a space that is none. */
  handedIn(land: Pick<LandSpace, 'spaceId' | 'sizeTiles'> | null, chunk: WorldChunk, byteLength: number): void {
    if (land !== null) this.#land(land).dispatcher.handedIn(chunk, byteLength);
  }

  /** After a publication that was taken back: no ground of it may stay. The decoded chunks do; they are known by the hash of their bytes, whatever became of the publication. */
  release(spaceId: number): void {
    const kept = this.#lands.get(spaceId);
    if (kept === undefined) return;
    delete kept.served; delete kept.source;
    kept.dispatcher.release();
  }
}

/** A land is its own source: what its publication says it was made from is what it is. */
function ownSource(kept: KeptLand, shadow: ChunkShadowRowView | null): { readonly revision: number; readonly contentHash: string } | null {
  if (shadow === null) return null;
  const key = `${shadow.revision}:${shadow.contentHash}`;
  if (kept.source?.key === key) return kept.source.head;
  let head = { revision: 0, contentHash: '' };
  try {
    const { sourceRevision, sourceHash } = JSON.parse(shadow.manifestJson) as { sourceRevision?: number; sourceHash?: string };
    head = { revision: sourceRevision ?? 0, contentHash: sourceHash ?? '' };
  } catch { /* The dispatcher reads the same text and says why it is no use. */ }
  kept.source = { key, head };
  return head;
}

/** The refusal for a manifest that may not be published as a land, or null. */
export function landPublicationRefusal(registry: Pick<ContentRegistry, 'spaces'>, manifest: { readonly spaceId?: unknown; readonly width?: unknown; readonly height?: unknown;
  readonly sourceRevision?: unknown; readonly sourceHash?: unknown } | null): string | null {
  const land = manifest === null || typeof manifest.spaceId !== 'number' ? null : landSpace(registry, manifest.spaceId);
  if (land === null) return 'chunk_shadow_space_not_supported';
  if (!(Number(manifest!.width) <= land.sizeTiles && Number(manifest!.height) <= land.sizeTiles)) return 'land_too_large';
  if (typeof manifest!.sourceHash !== 'string' || !Number.isSafeInteger(manifest!.sourceRevision)) return 'invalid_chunk_manifest';
  return null;
}

/**
 * What a publication changes among the things that stand on a land: new ones come, ones it no longer has go, the others keep
 * what players did to them. Rows with an id outside the land's own room (planted trees) are not its business.
 */
export function planLandResources<Row extends { readonly id: bigint; readonly kind: string; readonly tileX: number; readonly tileY: number }>(
  spaceId: number, existing: Iterable<Row>, generated: readonly GeneratedSurvivalResource[],
): { readonly remove: readonly Row[]; readonly move: readonly { readonly row: Row; readonly to: GeneratedSurvivalResource }[]; readonly add: readonly GeneratedSurvivalResource[] } {
  const wanted = new Map<bigint, GeneratedSurvivalResource>();
  for (const resource of generated) if (isLandResourceId(spaceId, BigInt(resource.id))) wanted.set(BigInt(resource.id), resource);
  const remove: Row[] = [], move: { row: Row; to: GeneratedSurvivalResource }[] = [];
  for (const row of existing) {
    if (!isLandResourceId(spaceId, row.id)) continue;
    const to = wanted.get(row.id);
    if (to === undefined || to.kind !== row.kind) { remove.push(row); continue; }
    wanted.delete(row.id);
    if (to.tileX !== row.tileX || to.tileY !== row.tileY) move.push({ row, to });
  }
  return { remove, move, add: [...wanted.values()] };
}
