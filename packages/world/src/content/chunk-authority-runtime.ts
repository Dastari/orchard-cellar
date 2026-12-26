import { coveredForest } from '@orchard/sim/forest-path';
import {
  CombatRegionPolicy, footSurface, surfaceGround, type StepGround, type CellPart, resolvedMapBiomeAt, worldChunkMapRegions, SURVIVAL_WORLD_SEED, SURVIVAL_WORLD_VERSION,
  type CollisionMap, type CollisionObstacle, type CombatRegion, type ContentRegistry, type GeneratedSurvivalResource, type MapBiomeId, type MapRegion,
  type MapDocumentV3,
} from '@orchard/sim';
import { validateRuntimeManifest, requireChunkOfHead, verifyRuntimeChunk } from '@orchard/sim/chunk-runtime';
import { AuthorityCollisionBuilder, chunkAuthorityMetadata, collisionExcerpt, composeAuthorityCollision, type AuthorityCollisionOptions } from '@orchard/sim/chunk-collision';
import {
  canonicalChunkJson, worldChunkHash, worldChunkHasAuthority, WORLD_CHUNK_SIZE,
  type WorldChunk, type WorldChunkAuthorityResource, type WorldChunkAuthorityResourcePlacement, type WorldChunkManifest,
} from '@orchard/sim/world-chunk';

/**
 * Static-world S1b: a pure chunk -> live-island runtime assembler.
 *
 * Nothing in the live module calls this yet (S2b adds the dispatcher). It rebuilds,
 * from a published chunk manifest and its authority blobs alone, the parts of the
 * server's `compiledLiveIslandRuntime` that collision, combat, suppression and the
 * static document consumers read:
 *
 * - `ground` / `water`: the live-map overlay exactly as `compiledLiveIslandRuntime`
 *   builds it (same fields, authored obstacles only). `liveMapCollisionForSpace`
 *   composes it over the precomputed base unchanged, so the runtime is a drop-in
 *   for the collision call sites.
 * - `generatedSuppressions`, `suppressedDecorationObstacleKeys`, `combatPolicy`.
 * - `baseObstacles`: the ordered static base group (precomputed decorations), so a
 *   caller can compose without the precomputed module (`composeChunkIslandCollision`).
 * - `staticView`: objects, landmarks and resource placements from chunk records,
 *   prefabs, combat regions and generated suppressions from the manifest, and
 *   `biomeAt` from the biomes channel (S3b consumers; `documentStaticView` gives the
 *   same shape for a compiled document).
 *
 * Whole-island arrays start void and solid. Each blob is decoded once, copied, and
 * dropped. A missing head, blob or invalid blob leaves its cells void and solid and
 * is reported in `issues`; it is never silently walkable. The result is
 * deterministic for (manifest, blobs, registry, options); the caller caches it by
 * `key` (shadow revision, map source and content hash).
 */

export type ChunkAuthorityMedium = 'ground' | 'water';
const MEDIA: readonly ChunkAuthorityMedium[] = ['ground', 'water'];
const NO_BIOME = 255;

export type ChunkRuntimeIssueKind =
  | 'head_missing' | 'blob_missing' | 'blob_invalid' | 'authority_missing' | 'record_order' | 'resource_digest';
export interface ChunkRuntimeIssue {
  readonly kind: ChunkRuntimeIssueKind;
  readonly cx?: number;
  readonly cy?: number;
  readonly detail?: string;
}

/** The document fields the server's static consumers read (S3b), narrowed; `biomeAt` replaces
 * `resolvedMapBiomeAt(document, ...)` inside the map. */
export interface LiveIslandStaticView {
  readonly id: string;
  readonly objects: MapDocumentV3['objects'];
  readonly landmarks: MapDocumentV3['landmarks'];
  readonly prefabs: MapDocumentV3['prefabs'];
  readonly resourcePlacements: NonNullable<MapDocumentV3['resourcePlacements']>;
  readonly combatRegions: readonly CombatRegion[];
  readonly generatedSuppressions: readonly string[];
  /** Names of the land, for `mapRegionAt`; empty on a map without any. */
  readonly regions: readonly MapRegion[];
  /** Undefined outside the map or in a missing chunk. */
  onPath?(tileX: number, tileY: number): boolean;
  covered?(tileX: number, tileY: number): boolean;
  paintedGround?(tileX: number, tileY: number): StepGround | undefined;
  biomeAt(tileX: number, tileY: number): MapBiomeId | undefined;
}

/** The collision/combat/suppression subset of the server's `LiveIslandRuntime`. */
export interface LiveIslandCollisionRuntime {
  /** Built once per runtime (cached with it); every server combat-policy read goes through it (S3a). */
  readonly combatPolicy: CombatRegionPolicy;
  /** The regions `combatPolicy` was built from, in policy order; undefined when the map
   * declares none (the policy is then empty). Compiled: `document.combatRegions`. */
  readonly combatRegions: readonly CombatRegion[] | undefined;
  readonly key: string;
  readonly ground: CollisionMap;
  readonly water: CollisionMap;
  readonly generatedSuppressions: ReadonlySet<string>;
  readonly suppressedDecorationObstacleKeys: Readonly<Record<ChunkAuthorityMedium, ReadonlySet<string>>>;
  /** The static base obstacle group (generated decorations, in precomputed order) that composition
   * places ahead of the live rows. Chunks: the `base` authority records. A compiled runtime (tools)
   * leaves it empty: its composition base still carries them. */
  readonly baseObstacles: Readonly<Record<ChunkAuthorityMedium, readonly CollisionObstacle[]>>;
  /** The static document view (S3b): built once per runtime and cached with it, so consumers
   * that cache by object identity (`mapStreetlampPlans`) keep one entry per runtime.
   * Compiled: `documentStaticView(document)`. */
  readonly staticView: LiveIslandStaticView;
  /**
   * The topside generated resources (static world S3c) in generator order, at their GENERATED
   * tiles, with the generator's optional fields: exactly the generator's output for (seed, registry).
   * Reconcile applies `staticView.resourcePlacements` on top. Live depletion rows reference these ids,
   * so they and their order must never change. Compiled: runs the generator on every call (it is only
   * called by reconcile and admin respawn, never per tick). Chunks: rebuilt once from the
   * `authority.resource` records, which assembly verifies against the manifest's count and hash.
   */
  generatedResources(): readonly GeneratedSurvivalResource[];
}

/** What `resolvedMapBiomeAt` answers outside the survival island (`survivalBiomeAt`): the
 * static view has no cells there, so an out-of-map caller that needs the compiled value uses this.
 * Only survival-base 832x832 maps reach a runtime (the compiled guard, the chunk dispatcher's
 * guard_size/guard_base, and `validateLiveMapShape` at publication), so 'water' is always right. */
export const LIVE_ISLAND_OUTSIDE_MAP_BIOME: MapBiomeId = 'water';

/** The generator's shape of one `authority.resource` record (generated tile, optional fields only when set). */
export function generatedResourceFromRecord(record: WorldChunkAuthorityResource): GeneratedSurvivalResource {
  const { id, kind, generatedTile, nodeClass, richness, spawnSiteId, activationOrdinal } = record;
  return { id, kind: kind as GeneratedSurvivalResource['kind'], tileX: generatedTile.tileX, tileY: generatedTile.tileY,
    ...(nodeClass === undefined ? {} : { nodeClass: nodeClass as NonNullable<GeneratedSurvivalResource['nodeClass']> }),
    ...(richness === undefined ? {} : { richness }), ...(spawnSiteId === undefined ? {} : { spawnSiteId }),
    ...(activationOrdinal === undefined ? {} : { activationOrdinal }) };
}

const UTF8_ENCODER = new TextEncoder();

/**
 * True when every nested plain object already has lexicographically sorted keys
 * (as produced by canonical chunk publication) and no custom `toJSON`, so native
 * `JSON.stringify(value)` is byte-for-byte identical to `canonicalChunkJson(value)`.
 */
function isCanonicalKeyOrder(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return true;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      if (!isCanonicalKeyOrder(value[i])) return false;
    }
    return true;
  }
  const obj = value as Record<string, unknown>;
  if (typeof (obj as { toJSON?: unknown }).toJSON === 'function') return false;
  const keys = Object.keys(obj);
  for (let i = 1; i < keys.length; i += 1) {
    if (keys[i - 1]! > keys[i]!) return false;
  }
  for (let i = 0; i < keys.length; i += 1) {
    if (!isCanonicalKeyOrder(obj[keys[i]!])) return false;
  }
  return true;
}

function fastCanonicalJson(value: unknown): string {
  return isCanonicalKeyOrder(value) ? JSON.stringify(value) : canonicalChunkJson(value);
}

/** A `{ count, hash }` record digest in `metadata.authority[key]`, checked the way the materializer
 * computes it (canonical JSON, SHA-256): undefined when it matches, else why not. */
function authorityDigestIssue(manifest: WorldChunkManifest, key: 'resources' | 'resourcePlacements', values: readonly unknown[]): string | undefined {
  const authority = manifest.metadata['authority'];
  const digest = record(authority) ? authority[key] : undefined;
  if (!record(digest) || typeof digest['count'] !== 'number' || typeof digest['hash'] !== 'string') return 'digest missing';
  if (digest['count'] !== values.length) return `count ${values.length}, published ${digest['count']}`;
  const hash = worldChunkHash(UTF8_ENCODER.encode(fastCanonicalJson(values)));
  return hash === digest['hash'] ? undefined : `hash ${hash}, published ${digest['hash']}`;
}

/** The manifest's `metadata.authority.resources` digest check for the assembled `authority.resource` records. */
export function chunkResourceDigestIssue(manifest: WorldChunkManifest, records: readonly WorldChunkAuthorityResource[]): string | undefined {
  return authorityDigestIssue(manifest, 'resources', records);
}

/**
 * The placements reconcile reads in chunk mode (`staticView.resourcePlacements`) checked against the
 * verified records, the way the server oracle derives them (#230 review): the orphan
 * `authority.resourcePlacement` records match the manifest's `resourcePlacements` digest and are
 * exactly the placements whose ids are not generated (Map by id, as reconcile builds it); and every
 * generated resource's effective tile is its placement's tile, or its generated tile without one.
 * A dropped or altered placement record would otherwise delete an orphan row or move a resource.
 */
export function chunkResourcePlacementIssue(manifest: WorldChunkManifest, resources: readonly WorldChunkAuthorityResource[],
  orphans: readonly WorldChunkAuthorityResourcePlacement[], placements: LiveIslandStaticView['resourcePlacements']): string | undefined {
  const digest = authorityDigestIssue(manifest, 'resourcePlacements', orphans);
  if (digest !== undefined) return `placements ${digest}`;
  const byId = new Map<bigint, LiveIslandStaticView['resourcePlacements'][number]>();
  for (let i = 0; i < placements.length; i += 1) {
    const placement = placements[i]!;
    byId.set(BigInt(placement.id), placement);
  }
  const generatedIds = new Set<bigint>();
  for (let i = 0; i < resources.length; i += 1) generatedIds.add(BigInt(resources[i]!.id));
  let orphanIndex = 0;
  let orphanMismatch = false;
  let derivedCount = 0;
  for (const [id, placement] of byId) {
    if (generatedIds.has(id)) continue;
    derivedCount += 1;
    if (!orphanMismatch) {
      const expected = orphans[orphanIndex];
      if (expected === undefined
        || expected.id !== placement.id
        || expected.originTile.tileX !== placement.originTileX
        || expected.originTile.tileY !== placement.originTileY
        || expected.tile.tileX !== placement.tileX
        || expected.tile.tileY !== placement.tileY
        || Object.keys(expected).length !== 3) {
        orphanMismatch = true;
      }
      orphanIndex += 1;
    }
  }
  if (orphanMismatch || derivedCount !== orphans.length) {
    return `placements: ${derivedCount} orphan placement(s) in the view, ${orphans.length} published`;
  }
  for (let i = 0; i < resources.length; i += 1) {
    const resource = resources[i]!;
    const placement = byId.get(BigInt(resource.id));
    const tileX = placement === undefined ? resource.generatedTile.tileX : placement.tileX;
    const tileY = placement === undefined ? resource.generatedTile.tileY : placement.tileY;
    if (tileX !== resource.effectiveTile.tileX || tileY !== resource.effectiveTile.tileY) {
      return `placements: resource ${resource.id} effective tile`;
    }
  }
  return undefined;
}

/** The generator a chunk publication's resource records were produced with (#230 review). Reconcile
 * runs when `SURVIVAL_WORLD_VERSION` changes, so records from another generator version are stale. */
export interface ChunkResourceGeneratorStamp { readonly seed: number; readonly version: number }
export const CHUNK_RESOURCE_GENERATOR: ChunkResourceGeneratorStamp = Object.freeze({ seed: SURVIVAL_WORLD_SEED, version: SURVIVAL_WORLD_VERSION });

/** Undefined when `metadata.authority.resourceGenerator` equals this server's generator; else why
 * not. A manifest without the stamp is stale (fails closed). */
export function chunkResourceGeneratorMismatch(manifest: Pick<WorldChunkManifest, 'metadata'>,
  live: ChunkResourceGeneratorStamp = CHUNK_RESOURCE_GENERATOR): string | undefined {
  const authority = manifest.metadata['authority'];
  const stamp = record(authority) ? authority['resourceGenerator'] : undefined;
  if (!record(stamp) || typeof stamp['seed'] !== 'number' || typeof stamp['version'] !== 'number') return `stamp missing, live ${live.seed}:${live.version}`;
  return stamp['seed'] === live.seed && stamp['version'] === live.version ? undefined
    : `published ${stamp['seed']}:${stamp['version']}, live ${live.seed}:${live.version}`;
}

export interface ChunkLiveIslandRuntime extends LiveIslandCollisionRuntime {
  readonly source: 'chunks';
  /** Static base obstacle group in server order, before the suppressed-key filter. */
  readonly baseObstacles: Readonly<Record<ChunkAuthorityMedium, readonly CollisionObstacle[]>>;
  /** True when every expected chunk decoded and every record stream is contiguous. */
  readonly complete: boolean;
  readonly issues: readonly ChunkRuntimeIssue[];
  /** Set only when `options.shadowContentHash` is given and differs from the registry. */
  readonly stale: boolean;
  readonly stats: { readonly expectedChunks: number; readonly decodedChunks: number; readonly decodedBytes: number };
}

export interface AssembleChunkRuntimeOptions {
  /** `world_chunk_shadow.revision` of the pinned heads; part of the cache key. */
  readonly shadowRevision?: number;
  /** `world_chunk_shadow.contentHash` (the registry hash at publication). */
  readonly shadowContentHash?: string;
  /** Chunks of the island before, by content hash. The unchanged ones are not read again; the map then holds those of this island. */
  readonly decoded?: Map<string, DecodedChunk>;
}
/** What an island needs of a chunk, in memory of its own, and how long the bytes were that it came from. */
export interface DecodedChunk { readonly chunk: WorldChunk; readonly byteLength: number; readonly steps?: Uint8Array }
/** What the static view needs beside the collision. */
const ISLAND_PARTS: AuthorityCollisionOptions = {
  extraChannels: { biomes: { type: 'u8', fill: NO_BIOME } },
  extraRecordKinds: ['objects', 'landmarks', 'resourcePlacements', 'authority.resource', 'authority.resourcePlacement'],
};
// One byte per painted tile in the decoded cache. A ground family cannot cover water or paving.
const materials: readonly StepGround[] = ['soft', 'boards', 'hard', 'hushed', 'carpet'];
const BASE_ONLY = 128, COVERED = 64, PATH = 32;
function paintedSteps(chunk: WorldChunk): Uint8Array | undefined {
  if (!chunk.cellParts) return undefined;
  const steps = new Uint8Array(WORLD_CHUNK_SIZE ** 2);
  for (const [local, value] of Object.entries(chunk.cellParts)) {
    const parts = value as unknown as readonly CellPart[];
    if (!parts.every(part => typeof part?.slot === 'string' && (part.family === undefined || typeof part.family === 'string'))) continue;
    const surface = footSurface('', parts);
    if (surface) steps[Number(local)] = 1 + materials.indexOf(surfaceGround(surface)) + (footSurface('paving', parts) === 'paving' ? BASE_ONLY : 0);
    if (parts.some(part => part.slot.startsWith('path:'))) steps[Number(local)] = (steps[Number(local)] ?? 0) | PATH;
    if (coveredForest(parts)) steps[Number(local)] = (steps[Number(local)] ?? 0) | COVERED;
  }
  return steps;
}
export function decodedChunk(chunk: WorldChunk, byteLength: number, steps = paintedSteps(chunk)): DecodedChunk {
  return { chunk: collisionExcerpt(chunk, ISLAND_PARTS), byteLength, ...(steps && { steps }) };
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function has(value: object, key: string): boolean { return Object.prototype.hasOwnProperty.call(value, key); }

/** Cache key: pinned shadow revision, map source revision/hash and live content hash. */
export function chunkLiveIslandRuntimeKey(manifest: Pick<WorldChunkManifest, 'spaceId' | 'sourceRevision' | 'sourceHash'>,
  registryContentHash: string, shadowRevision?: number): string {
  return `chunks:${manifest.spaceId}:${shadowRevision ?? 'unpinned'}:${manifest.sourceRevision}:${manifest.sourceHash}:${registryContentHash}`;
}

export function assembleChunkLiveIslandRuntime(
  manifestInput: WorldChunkManifest,
  readBlob: (contentHash: string) => Uint8Array | undefined,
  registry: Pick<ContentRegistry, 'contentHash'>,
  options: AssembleChunkRuntimeOptions = {},
): ChunkLiveIslandRuntime {
  const manifest = validateRuntimeManifest(manifestInput);
  const meta = chunkAuthorityMetadata(manifest);
  if (meta === undefined) throw new Error('chunk_authority_metadata_missing');
  const { width, height } = manifest;
  const columns = Math.ceil(width / WORLD_CHUNK_SIZE), rows = Math.ceil(height / WORLD_CHUNK_SIZE);
  // The shared generator-free composition (sim chunk-collision), over the whole island,
  // plus the static view's biomes channel and records.
  const builder = new AuthorityCollisionBuilder(manifest, { originX: 0, originY: 0, width, height }, ISLAND_PARTS);
  const issues: ChunkRuntimeIssue[] = [];
  const headGrid = new Array<WorldChunkManifest['chunks'][number] | undefined>(rows * columns);
  for (let i = 0; i < manifest.chunks.length; i += 1) {
    const head = manifest.chunks[i]!;
    if (head.cx >= 0 && head.cx < columns && head.cy >= 0 && head.cy < rows) {
      headGrid[head.cy * columns + head.cx] = head;
    }
  }
  let decodedChunks = 0, decodedBytes = 0;
  const steps = new Array<Uint8Array | undefined>(rows * columns);
  const kept = new Map<string, DecodedChunk>();
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < columns; cx++) {
    const head = headGrid[cy * columns + cx];
    if (head === undefined) { issues.push({ kind: 'head_missing', cx, cy }); continue; }
    // Known by the hash of its bytes, so there is nothing to read: the cost of a new island is that of the chunks that changed.
    const known = options.decoded?.get(head.contentHash), bytes = known === undefined ? readBlob(head.contentHash) : undefined;
    if (known === undefined && bytes === undefined) { issues.push({ kind: 'blob_missing', cx, cy, detail: head.contentHash }); continue; }
    let chunk;
    try {
      if (known !== undefined && known.byteLength !== head.byteLength) throw new Error('chunk_size_or_head_mismatch');
      // add() copies every retained channel before the next readBlob call.
      chunk = known === undefined ? verifyRuntimeChunk(bytes!, manifest, cx, cy, readBlob, 'borrow') : requireChunkOfHead(known.chunk, manifest, cx, cy);
    } catch (error) {
      issues.push({ kind: 'blob_invalid', cx, cy, detail: error instanceof Error ? error.message : String(error) });
      continue;
    }
    if (!worldChunkHasAuthority(chunk)) { issues.push({ kind: 'authority_missing', cx, cy }); continue; }
    // Validates every channel shape before writing any cell of this chunk.
    const bad = builder.add(chunk, cx, cy);
    if (bad !== undefined) { issues.push({ kind: 'blob_invalid', cx, cy, detail: `channel ${bad}` }); continue; }
    const painted = known ? known.steps : paintedSteps(chunk);
    steps[cy * columns + cx] = painted;
    if (options.decoded !== undefined) kept.set(head.contentHash, known ?? decodedChunk(chunk, head.byteLength, painted));
    decodedChunks += 1;
    decodedBytes += head.byteLength;
  }
  options.decoded?.clear();
  for (const [hash, chunk] of kept) options.decoded?.set(hash, chunk);
  const complete = issues.length === 0;
  const composition = builder.compose(complete ? 'exact' : 'none', false);
  const { ground, water } = composition;
  const documentMeta = record(manifest.metadata['document']) ? manifest.metadata['document'] : {};
  const biomePalette = Array.isArray(manifest.metadata['biomePalette']) ? manifest.metadata['biomePalette'] as readonly MapBiomeId[] : [];
  const biomes = builder.arrays['biomes']!;
  const staticView: LiveIslandStaticView = {
    id: typeof documentMeta['id'] === 'string' ? documentMeta['id'] : '',
    objects: builder.records<MapDocumentV3['objects'][number]>('objects'),
    landmarks: builder.records<MapDocumentV3['landmarks'][number]>('landmarks'),
    prefabs: (Array.isArray(documentMeta['prefabs']) ? documentMeta['prefabs'] : []) as unknown as MapDocumentV3['prefabs'],
    resourcePlacements: builder.records<NonNullable<MapDocumentV3['resourcePlacements']>[number]>('resourcePlacements'),
    combatRegions: meta.combatRegions,
    generatedSuppressions: meta.generatedSuppressions,
    regions: worldChunkMapRegions(manifest),
    onPath(tileX, tileY) {
      const chunk = steps[Math.floor(tileY / WORLD_CHUNK_SIZE) * columns + Math.floor(tileX / WORLD_CHUNK_SIZE)];
      return ((chunk?.[(tileY % WORLD_CHUNK_SIZE) * WORLD_CHUNK_SIZE + tileX % WORLD_CHUNK_SIZE] ?? 0) & PATH) !== 0;
    },
    covered(tileX, tileY) {
      const chunk = steps[Math.floor(tileY / WORLD_CHUNK_SIZE) * columns + Math.floor(tileX / WORLD_CHUNK_SIZE)];
      return ((chunk?.[(tileY % WORLD_CHUNK_SIZE) * WORLD_CHUNK_SIZE + tileX % WORLD_CHUNK_SIZE] ?? 0) & COVERED) !== 0;
    },
    paintedGround(tileX, tileY) {
      const biome = this.biomeAt(tileX, tileY);
      if (biome === undefined) return undefined;
      const chunk = steps[Math.floor(tileY / WORLD_CHUNK_SIZE) * columns + Math.floor(tileX / WORLD_CHUNK_SIZE)];
      const code = chunk?.[(tileY % WORLD_CHUNK_SIZE) * WORLD_CHUNK_SIZE + tileX % WORLD_CHUNK_SIZE];
      if (!code || (code >= BASE_ONLY && /water|paving/u.test(biome))) return undefined;
      return materials[(code % PATH) - 1];
    },
    biomeAt(tileX, tileY) {
      if (!Number.isInteger(tileX) || !Number.isInteger(tileY) || tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) return undefined;
      const value = biomes[tileY * width + tileX]!;
      return value === NO_BIOME ? undefined : biomePalette[value];
    },
  };
  // S3c: the generated resources must be exactly the published set (reconcile deletes rows outside
  // it), so a count or hash mismatch makes the runtime incomplete and the dispatcher never serves it.
  // The placements reconcile reads are checked against the verified records the same way.
  const resourceRecords = builder.records<WorldChunkAuthorityResource>('authority.resource');
  const orphanPlacements = builder.records<WorldChunkAuthorityResourcePlacement>('authority.resourcePlacement');
  if (complete) {
    const digestIssue = chunkResourceDigestIssue(manifest, resourceRecords)
      ?? chunkResourcePlacementIssue(manifest, resourceRecords, orphanPlacements, staticView.resourcePlacements);
    if (digestIssue !== undefined) issues.push({ kind: 'resource_digest', detail: digestIssue });
  }
  let generatedResources: readonly GeneratedSurvivalResource[] | undefined;
  for (const detail of builder.orderIssues) issues.push({ kind: 'record_order', detail });
  return {
    source: 'chunks',
    key: chunkLiveIslandRuntimeKey(manifest, registry.contentHash, options.shadowRevision),
    combatPolicy: new CombatRegionPolicy(meta.combatRegions),
    // metadata.document keeps the document's own key (JSON drops an undeclared one), so a map
    // with no regions stays distinguishable from `[]`. The policy's regions always win when set.
    combatRegions: has(documentMeta, 'combatRegions') || meta.combatRegions.length > 0 ? meta.combatRegions : undefined,
    ground,
    water,
    generatedSuppressions: new Set(meta.generatedSuppressions),
    suppressedDecorationObstacleKeys: composition.suppressedObstacleKeys,
    baseObstacles: composition.baseObstacles,
    staticView,
    generatedResources() {
      // Fail closed: an incomplete runtime is never served, and never yields a resource set.
      if (issues.length > 0) throw new Error('chunk_resources_incomplete');
      return generatedResources ??= Object.freeze(resourceRecords.map(generatedResourceFromRecord));
    },
    complete: issues.length === 0,
    issues,
    stale: options.shadowContentHash !== undefined && options.shadowContentHash !== registry.contentHash,
    stats: { expectedChunks: columns * rows, decodedChunks, decodedBytes },
  };
}

/**
 * Full static composition from chunk data alone, the way the server's
 * `liveMapCollisionForSpace` composes over the precomputed base: the static base
 * group followed by the caller's live base obstacles (resources, chests,
 * placeables in `createAuthoritySpaceCollisionMap` order) are ALL filtered by the
 * suppressed decoration keys (finding B: live boxes equal to a suppressed key are
 * dropped too), then the authored group is appended.
 */
export function composeChunkIslandCollision(runtime: ChunkLiveIslandRuntime, medium: ChunkAuthorityMedium,
  liveBaseObstacles: readonly CollisionObstacle[] = []): CollisionMap {
  return composeAuthorityCollision({ ground: runtime.ground, water: runtime.water, baseObstacles: runtime.baseObstacles,
    suppressedObstacleKeys: runtime.suppressedDecorationObstacleKeys }, medium, liveBaseObstacles);
}

/** The same static view over a compiled document (the server's current source). */
export function documentStaticView(document: MapDocumentV3): LiveIslandStaticView {
  return {
    id: document.id,
    objects: document.objects,
    landmarks: document.landmarks,
    prefabs: document.prefabs,
    resourcePlacements: document.resourcePlacements ?? [],
    combatRegions: document.combatRegions ?? [],
    generatedSuppressions: document.generatedSuppressions,
    regions: document.regions ?? [],
    onPath: (x, y) => document.cells[x + ',' + y]?.parts?.some(part => part.slot.startsWith('path:')) ?? false,
    covered: (x, y) => coveredForest(document.cells[x + ',' + y]?.parts),
    paintedGround(tileX, tileY) {
      const biome = this.biomeAt(tileX, tileY);
      if (biome === undefined) return undefined;
      const surface = footSurface(biome, document.cells[tileX + ',' + tileY]?.parts);
      return surface === biome ? undefined : surfaceGround(surface);
    },
    biomeAt: (tileX, tileY) => tileX < 0 || tileY < 0 || tileX >= document.width || tileY >= document.height
      ? undefined : resolvedMapBiomeAt(document, tileX, tileY),
  };
}

/** Either runtime: both carry `staticView` (S3b); the compiled one also carries `document`. */
export type ComparableLiveIslandRuntime = LiveIslandCollisionRuntime;

export interface LiveIslandRuntimeDisagreement {
  readonly index?: number;
  readonly tileX?: number;
  readonly tileY?: number;
  readonly plane?: number;
  readonly a: unknown;
  readonly b: unknown;
}
export interface LiveIslandRuntimeFieldDiff {
  readonly count: number;
  readonly samples: readonly LiveIslandRuntimeDisagreement[];
}
export interface LiveIslandRuntimeDiff {
  readonly equal: boolean;
  /** Total disagreements across all fields (not bounded). */
  readonly total: number;
  /** Only fields that disagree; each keeps at most `limit` samples. */
  readonly fields: Readonly<Record<string, LiveIslandRuntimeFieldDiff>>;
}

function resourcesOf(runtime: ComparableLiveIslandRuntime): readonly unknown[] | undefined {
  try {
    return runtime.generatedResources();
  } catch {
    return undefined;
  }
}

function staticViewOf(runtime: ComparableLiveIslandRuntime): LiveIslandStaticView {
  return runtime.staticView;
}

/**
 * Bounded structured diff: per field, the count of disagreements and the first
 * `limit` samples. Cell arrays compare numerically (boolean/u8/i16 agnostic);
 * ordered lists compare element-wise by canonical JSON; sets compare in order.
 * `biomeAt` is compared for every cell of `a`'s ground map.
 */
export function compareLiveIslandRuntime(a: ComparableLiveIslandRuntime, b: ComparableLiveIslandRuntime, limit = 32): LiveIslandRuntimeDiff {
  const fields: Record<string, { count: number; samples: LiveIslandRuntimeDisagreement[] }> = {};
  let total = 0;
  const note = (field: string, sample: LiveIslandRuntimeDisagreement): void => {
    const entry = fields[field] ??= { count: 0, samples: [] };
    entry.count += 1;
    total += 1;
    if (entry.samples.length < limit) entry.samples.push(sample);
  };
  const scalar = (field: string, x: unknown, y: unknown): void => { if (x !== y) note(field, { a: x, b: y }); };
  const cells = (field: string, x: ArrayLike<number | boolean> | undefined, y: ArrayLike<number | boolean> | undefined, width: number, height: number): void => {
    if (x === undefined || y === undefined) {
      if (x !== y) note(field, { a: x === undefined ? 'absent' : 'present', b: y === undefined ? 'absent' : 'present' });
      return;
    }
    if (x.length !== y.length) note(`${field}.length`, { a: x.length, b: y.length });
    const length = Math.min(x.length, y.length), size = width * height;
    for (let index = 0; index < length; index++) {
      const left = Number(x[index]), right = Number(y[index]);
      if (left === right) continue;
      const cell = size > 0 ? index % size : index;
      note(field, { index, plane: size > 0 ? Math.floor(index / size) : 0, tileX: width > 0 ? cell % width : 0, tileY: width > 0 ? Math.floor(cell / width) : 0, a: left, b: right });
    }
  };
  const list = (field: string, x: readonly unknown[] | undefined, y: readonly unknown[] | undefined): void => {
    if (x === undefined || y === undefined) {
      if (x !== y) note(field, { a: x === undefined ? 'absent' : 'present', b: y === undefined ? 'absent' : 'present' });
      return;
    }
    if (x.length !== y.length) note(`${field}.length`, { a: x.length, b: y.length });
    for (let index = 0; index < Math.max(x.length, y.length); index++) {
      const left = index < x.length ? canonicalChunkJson(x[index]) : undefined, right = index < y.length ? canonicalChunkJson(y[index]) : undefined;
      if (left !== right) note(field, { index, a: index < x.length ? x[index] : 'absent', b: index < y.length ? y[index] : 'absent' });
    }
  };
  for (const medium of MEDIA) {
    const x = a[medium], y = b[medium], prefix = medium;
    const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
    for (const key of keys) if (has(x, key) !== has(y, key)) note(`${prefix}.fields`, { a: has(x, key) ? key : 'absent', b: has(y, key) ? key : 'absent' });
    scalar(`${prefix}.width`, x.width, y.width);
    scalar(`${prefix}.height`, x.height, y.height);
    scalar(`${prefix}.terrainMinimumElevation`, x.terrainMinimumElevation, y.terrainMinimumElevation);
    scalar(`${prefix}.fixedTerrainPlane`, x.fixedTerrainPlane, y.fixedTerrainPlane);
    const width = x.width, height = x.height;
    cells(`${prefix}.blocked`, x.blocked, y.blocked, width, height);
    cells(`${prefix}.elevations`, x.elevations, y.elevations, width, height);
    cells(`${prefix}.terrainPlaneBlocked`, x.terrainPlaneBlocked, y.terrainPlaneBlocked, width, height);
    cells(`${prefix}.horseJumpableTerrain`, x.horseJumpableTerrain, y.horseJumpableTerrain, width, height);
    const tx = x.traversalChannels, ty = y.traversalChannels;
    if ((tx === undefined) !== (ty === undefined)) note(`${prefix}.traversalChannels`, { a: tx === undefined ? 'absent' : 'present', b: ty === undefined ? 'absent' : 'present' });
    else if (tx !== undefined && ty !== undefined) {
      scalar(`${prefix}.traversalChannels.width`, tx.width, ty.width);
      scalar(`${prefix}.traversalChannels.height`, tx.height, ty.height);
      cells(`${prefix}.traversalChannels.medium`, tx.medium, ty.medium, width, height);
      cells(`${prefix}.traversalChannels.solidBlocked`, tx.solidBlocked, ty.solidBlocked, width, height);
    }
    list(`${prefix}.terrainTransitions`, x.terrainTransitions, y.terrainTransitions);
    list(`${prefix}.obstacles`, x.obstacles, y.obstacles);
    list(`suppressedDecorationObstacleKeys.${medium}`, [...a.suppressedDecorationObstacleKeys[medium]], [...b.suppressedDecorationObstacleKeys[medium]]);
  }
  list('generatedSuppressions', [...a.generatedSuppressions], [...b.generatedSuppressions]);
  // S3c (#230 review): the set reconcile deletes by, ordered and strict. The compiled side runs the
  // generator once per compare; an unavailable (incomplete) side compares as absent.
  list('generatedResources', resourcesOf(a), resourcesOf(b));
  // S3a: the combat policy the server reads. The ordered regions are compared below (static
  // view); here whether the map declares any (hearth installation refuses an undeclared map)
  // and the built policy itself at every tile centre.
  scalar('combatRegions.declared', a.combatRegions !== undefined, b.combatRegions !== undefined);
  const combatSpaces = new Set([...a.combatRegions ?? [], ...b.combatRegions ?? []].map(({ spaceId }) => spaceId));
  for (const spaceId of combatSpaces) for (let tileY = 0; tileY < a.ground.height; tileY++) for (let tileX = 0; tileX < a.ground.width; tileX++) {
    const point = { spaceId, tileX: tileX + .5, tileY: tileY + .5 };
    const left = a.combatPolicy.regionAt(point)?.id, right = b.combatPolicy.regionAt(point)?.id;
    if (left !== right) note('combatPolicy.regionAt', { tileX, tileY, a: left ?? null, b: right ?? null });
  }
  const va = staticViewOf(a), vb = staticViewOf(b);
  scalar('staticView.id', va.id, vb.id);
  list('combatRegions', va.combatRegions, vb.combatRegions);
  list('staticView.generatedSuppressions', va.generatedSuppressions, vb.generatedSuppressions);
  list('staticView.regions', va.regions, vb.regions);
  list('staticView.objects', va.objects, vb.objects);
  list('staticView.landmarks', va.landmarks, vb.landmarks);
  list('staticView.prefabs', va.prefabs, vb.prefabs);
  list('staticView.resourcePlacements', va.resourcePlacements, vb.resourcePlacements);
  for (let tileY = 0; tileY < a.ground.height; tileY++) for (let tileX = 0; tileX < a.ground.width; tileX++) {
    const left = va.biomeAt(tileX, tileY), right = vb.biomeAt(tileX, tileY);
    if (left !== right) note('staticView.biomeAt', { tileX, tileY, a: left, b: right });
  }
  return { equal: total === 0, total, fields };
}
