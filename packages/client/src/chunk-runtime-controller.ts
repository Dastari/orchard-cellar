import { hashWorldChunkAhead, worldChunkHashAside, type WorldChunk, type WorldChunkManifest } from '@orchard/sim/world-chunk';
import type { DbConnection, SubscriptionHandle } from '@orchard/world-bindings';
import { chunkBlobPath, chunkKey, validateRuntimeManifest, verifyRuntimeChunk, type ChunkCollisionSample, type ChunkRuntimeMode } from '@orchard/sim/chunk-runtime';
import { atlasPackIdForAsset } from '@orchard/ui';
import { releaseFile } from '@orchard/ui/release-file';
import type { BoundedChunkTerrainStore } from '@orchard/engine/bounded-chunk-terrain-store';
import { ChunkShadowLoader, fetchChunkBlob, withDatabaseBlobFallback } from './chunk-shadow-loader.js';
import { browserChunkBlobCache, type ChunkBlobCache, type IndexedDbChunkCache } from './chunk-shadow-cache.js';

export type ChunkView = readonly [number, number, number, number];

export function chunkRuntimeQueries(spaceId: bigint, bounds: ChunkView): readonly [string, string] {
  if (spaceId < 0n || !bounds.every(Number.isSafeInteger)) throw new Error('invalid_chunk_subscription');
  const [minX,minY,maxX,maxY] = bounds.map(value => Math.floor(value / 64)) as [number,number,number,number];
  return [`SELECT * FROM world_chunk_shadow WHERE space_id = ${spaceId}`,
    `SELECT * FROM world_chunk_head WHERE space_id = ${spaceId} AND cx >= ${minX-1} AND cx <= ${maxX+1} AND cy >= ${minY-1} AND cy <= ${maxY+1}`];
}

/** What the client's legacy path currently runs: compared against the published manifest. */
/** Static world S6: only the content is compared (the client no longer has the live map document;
 * the server reports a map lag itself and keeps serving the pinned publication, SW-D2). */
export interface ChunkRuntimeSource { readonly contentHash: string }

/**
 * SEAM (static world S2a, PR #162): the server's public chunkAuthority switch, read from the
 * public `space_admin_flag` row of space 0 (flagsJson, `chunkAuthorityModeFromFlagsJson`).
 * `chunk-authority-seam.ts` connects it (BUG-053): its source reads that row, and its watch
 * subscribes to it and calls back on every change so the controller re-applies. Without a
 * source (tests, or a caller that passes none) the authority is unknown (undefined).
 */
export type ChunkAuthoritySource = (connection: DbConnection) => ChunkRuntimeMode | undefined;
export const UNCONNECTED_CHUNK_AUTHORITY: ChunkAuthoritySource = () => undefined;
/** Starts watching the authority on a connection; `onChange` runs whenever it may have changed.
 * Returns the function that stops watching. */
export type ChunkAuthorityWatch = (connection: DbConnection, onChange: () => void) => () => void;

/**
 * The client follows the server's chunkAuthority, capped by what the build was made for.
 * `off` from the server is the rollback and wins over any build. An `on` build with an
 * unknown authority never activates: it runs diagnostics-only `shadow`.
 */
export function effectiveChunkRuntimeMode(build: ChunkRuntimeMode, authority: ChunkRuntimeMode | undefined): ChunkRuntimeMode {
  if (build === 'off' || authority === 'off') return 'off';
  if (build === 'shadow') return 'shadow';
  return authority === 'on' ? 'on' : 'shadow';
}

/** Why the published manifest disagrees with what the legacy path runs. Never a stop in `on`. */
export type ChunkStaleReason = 'content' | 'map' | 'asset';

/**
 * Why the serving revision must not be used for server-authoritative data
 * (client collision, suppression, combat regions) right now. Mirrors the
 * server dispatcher:
 * - `not_on`, `not_serving`: no `on` store yet;
 * - `shadow_missing`: nothing published (the server has no chunk runtime);
 * - `superseded`: a newer revision is published and still loading here, while
 *   the server already reads it.
 * A publication behind the live map or content is NOT a gate (SW-D2, static world S6):
 * the server keeps serving the pinned publication until the heads are republished, so
 * the client keeps using exactly those chunks too. The lag is reported in `staleReasons`.
 * An asset (atlas) mismatch is rendering-only and does not gate either.
 */
export type ChunkAuthorityGate = 'not_on' | 'not_serving' | 'shadow_missing' | 'superseded';

export interface ChunkRuntimeStatus {
  /** Effective mode after following the server authority. */
  mode: ChunkRuntimeMode;
  state: string;
  readyChunks: number;
  residentBytes: number;
  compared: number;
  differences: number;
  /** `on` only: the published heads disagree with this client's content, map or assets. */
  stale: boolean;
  staleReasons: readonly ChunkStaleReason[];
  /** Times the controller entered (or changed) a stale condition. */
  staleObservations: number;
  /** Revision (`space:revision`) whose store is serving, and the one loading behind it. */
  servingRevision: string | null;
  pendingRevision: string | null;
  swaps: number;
  /** `on`: atlas pack loads that failed (non-fatal: the art loads by need when first drawn). */
  atlasPackFailures: number;
  /** `on`: the pinned chunks' atlas packs are still loading (static world S6: spawn readiness
   * waits for them, bounded by its timeout, so the art is there before the player moves). */
  atlasPacksPending: boolean;
}

export interface ChunkRuntimeControllerOptions {
  readonly buildMode: ChunkRuntimeMode;
  readonly authority?: ChunkAuthoritySource;
  /** Watches the authority per connection (BUG-053); the controller calls `authorityChanged()` on each change. */
  readonly watchAuthority?: ChunkAuthorityWatch;
  /** Renews a failed authority watch on the existing world-updating retry cadence (BUG-089). */
  readonly retryAuthority?: (connection: DbConnection) => void;
  /** undefined: the browser IndexedDB cache when available; null: memory only. */
  readonly cache?: ChunkBlobCache | null;
  readonly fetchBlob?: (path: string, maxBytes: number) => Promise<Uint8Array>;
  /** `on` only, and only when atlas pack delivery is enabled: loads the pinned chunks'
   * atlas packs (ui loadAtlasPacks). A failure is counted, never fatal (S4f). */
  readonly loadAtlasPacks?: (ids: readonly string[]) => Promise<void>;
  /** The pack of a picture in the art of this build; undefined when it has none, or its index is not here yet. */
  readonly atlasPackOf?: (asset: string) => string | undefined;
}

interface ChunkBuffer { readonly revision: string; readonly spaceId: bigint; readonly manifest: WorldChunkManifest; readonly loader: ChunkShadowLoader }
/** Manifest and regional heads have independent lifetimes and failure recovery. */
class ChunkWatch {
  #handle: SubscriptionHandle | undefined;
  #generation = 0;
  #query = '';
  failed = false;

  stop(): void {
    this.#generation++;
    if (this.#handle && !this.#handle.isEnded?.()) this.#handle.unsubscribe();
    this.#handle = undefined;
    this.#query = '';
    this.failed = false;
  }

  follow(connection: DbConnection, query: string, applied: () => void, error: () => void): void {
    if (query === this.#query) return;
    this.stop();
    const generation = this.#generation;
    this.#query = query;
    this.#handle = connection.subscriptionBuilder()
      .onApplied(() => { if (generation === this.#generation && !this.failed) applied(); })
      .onError(() => {
        if (generation !== this.#generation) return;
        this.failed = true;
        error();
      }).subscribe([query]);
  }
}

interface ChunkInput { readonly connection: DbConnection; readonly spaceId: bigint; readonly bounds: ChunkView; readonly source: ChunkRuntimeSource }

/** The view's centre chunks: the pin bounds before pinView adds its ring (the spawn chunk
 * and its ring when the pin is centred on the player). All published ones must be resident. */
function coreResident(store: BoundedChunkTerrainStore, bounds: ChunkView): boolean {
  const [minX, minY, maxX, maxY] = bounds.map(value => Math.floor(value / 64)) as [number, number, number, number];
  return store.manifest.chunks.every(head => head.cx < minX || head.cx > maxX || head.cy < minY || head.cy > maxY
    || store.peekChunk(head.cx, head.cy) !== undefined);
}

const EMPTY_KEYS: ReadonlySet<string> = new Set();

function idleStatus(mode: ChunkRuntimeMode, state: string): ChunkRuntimeStatus {
  return { mode, state, readyChunks: 0, residentBytes: 0, compared: 0, differences: 0, stale: false, staleReasons: [], staleObservations: 0,
    servingRevision: null, pendingRevision: null, swaps: 0, atlasPackFailures: 0, atlasPacksPending: false };
}

/**
 * Loads published chunk heads for the player's view.
 *
 * - `shadow`: diagnostics only, exactly as before S4a. A content or map mismatch drops the
 *   loader (`source_mismatch`); an asset mismatch pauses loading (`asset_revision_mismatch`).
 * - `on`: follows the published heads. Two buffers: the serving store keeps serving (and
 *   keeps following the view) while the next revision loads; once every pinned chunk of the
 *   next revision is resident the two swap in one assignment. The first revision (nothing
 *   serving yet) serves as soon as the view's centre chunks, the spawn chunk and its ring,
 *   are resident, loading them first (S4f spawn readiness); the rest of its window arrives
 *   behind it and reads as solid void until then. A content or map mismatch, an asset
 *   mismatch, or an atlas that cannot be fetched to check it, only marks the runtime stale;
 *   the atlas check runs beside loading, never before it. No mismatch stops serving or
 *   loading in `on`. Atlas packs load only when pack delivery is enabled, and a failure is
 *   counted, never fatal.
 *
 * S4a has no gameplay consumer: rendering (S4c) and collision (S4d) read `store` later.
 */
export class ChunkRuntimeController {
  readonly buildMode: ChunkRuntimeMode;
  readonly #authority: ChunkAuthoritySource;
  readonly #watchAuthority: ChunkAuthorityWatch | undefined;
  readonly #retryAuthority: ((connection: DbConnection) => void) | undefined;
  #authorityBound: DbConnection | undefined;
  #stopAuthority: (() => void) | undefined;
  readonly #fetchBlob: (path: string, maxBytes: number) => Promise<Uint8Array>;
  readonly #cache: ChunkBlobCache | undefined;
  readonly #ownedCache: IndexedDbChunkCache | undefined;
  readonly #publication = new ChunkWatch();
  readonly #region = new ChunkWatch();
  #parsed: { json: string; manifest: WorldChunkManifest; hashes: Map<string, string> } | undefined;
  #bound: DbConnection | undefined;
  #active: ChunkBuffer | undefined;
  #pending: ChunkBuffer | undefined;
  #assetHash: Promise<string> | undefined;
  /** `on`: the checked atlas revision (S4f: checked beside loading, never before it);
   * undefined while unknown, null after a failed fetch. */
  #assetValue: string | null | undefined;
  #assetChecking = false;
  /** The space whose chunk subscription has applied at least once (the manifest query is
   * space-wide, so a later pin change never hides it again). */
  #appliedSpace: bigint | undefined;
  readonly #loadAtlasPacks: ((ids: readonly string[]) => Promise<void>) | undefined;
  readonly #atlasPackOf: (asset: string) => string | undefined;
  readonly #packsOfChunk = new WeakMap<WorldChunk, readonly string[]>();
  #atlasPackKey = '';
  #busy = false;
  /** Bumped on every mode change or stop, so an in-flight refresh cannot report into a new mode. */
  #epoch = 0;
  #disposed = false;
  #latest: ChunkInput | undefined;
  status: ChunkRuntimeStatus;
  constructor(options: ChunkRuntimeControllerOptions) {
    this.buildMode = options.buildMode;
    this.#authority = options.authority ?? UNCONNECTED_CHUNK_AUTHORITY;
    this.#watchAuthority = options.watchAuthority;
    this.#retryAuthority = options.retryAuthority;
    this.#fetchBlob = options.fetchBlob ?? fetchChunkBlob;
    this.#loadAtlasPacks = options.loadAtlasPacks;
    this.#atlasPackOf = options.atlasPackOf ?? atlasPackIdForAsset;
    this.#ownedCache = options.cache === undefined ? browserChunkBlobCache() : undefined;
    this.#cache = options.cache === undefined ? this.#ownedCache : options.cache ?? undefined;
    this.status = idleStatus(effectiveChunkRuntimeMode(this.buildMode, undefined), 'idle');
  }
  /** The serving store in `on` mode: a swapped-in revision, never a half-loaded replacement.
   * The first revision serves once its spawn ring is resident (S4f). */
  get store(): BoundedChunkTerrainStore | undefined {
    return this.status.mode === 'on' ? this.#active?.loader.store : undefined;
  }
  /** `on`: chunks of the serving store whose load failed (they read as solid void). */
  get failedChunks(): ReadonlySet<string> {
    return this.status.mode === 'on' ? this.#active?.loader.failedKeys ?? EMPTY_KEYS : EMPTY_KEYS;
  }
  /** Synchronous authority gate for the serving store (see ChunkAuthorityGate); null when it
   * may be used. A live map or content ahead of the publication is not a gate since SW-D2 (it is
   * reported through `status.staleReasons`). */
  authorityGate(): ChunkAuthorityGate | null {
    if (this.status.mode !== 'on') return 'not_on';
    const active = this.#active, input = this.#latest;
    if (active === undefined || input === undefined) return 'not_serving';
    const row = input.connection.db.worldChunkShadow.spaceId.find(active.spaceId);
    if (!row) return 'shadow_missing';
    if (`${active.spaceId}:${row.revision}` !== active.revision) return 'superseded';
    return null;
  }
  update(connection: DbConnection, spaceId: bigint, bounds: ChunkView, source: ChunkRuntimeSource): void {
    if (this.#disposed) return;
    const last = this.#latest;
    // Table and authority events refresh independently. Never suppress recovery attempts.
    if (!this.#busy && last?.connection === connection && last.spaceId === spaceId
      && last.source.contentHash === source.contentHash && bounds.every((value, i) => value === last.bounds[i])
      && (this.status.state === 'on' || this.status.state === 'stale' || this.status.state === 'shadow'
        || this.status.state === 'off' || (this.status.state === 'awaiting_publication' && !this.#active))
      && !this.#pending && !this.#publication.failed && !this.#region.failed && this.#assetValue !== null
      && !(this.status.atlasPackFailures && !this.#atlasPackKey)
      && effectiveChunkRuntimeMode(this.buildMode, this.#authority(connection)) === this.status.mode) return;
    this.#latest = { connection, spaceId, bounds, source };
    this.#apply();
  }
  /** Call when the server's chunkAuthority changes (the seam's row listener). */
  authorityChanged(): void {
    if (!this.#disposed && this.#latest) this.#apply();
  }
  /** Static world S6 "world updating" retry: re-apply the latest input, and re-subscribe when the
   * subscription failed (the key is cleared, so the next apply subscribes afresh). */
  retry(): void {
    if (this.#disposed || !this.#latest) return;
    // Authority changes also change the displayed state. Retain the terrain subscription's
    // failure separately so recovering one failed watch cannot hide the other's failure.
    if (this.#publication.failed) { this.#publication.stop(); this.#appliedSpace = undefined; }
    if (this.#region.failed) this.#region.stop();
    this.#retryAuthority?.(this.#latest.connection);
    this.#apply();
  }
  #apply(): void {
    const input = this.#latest!, connection = input.connection;
    // Watch the authority on every connection, including while `off`: the switch coming back
    // is what re-activates the runtime (BUG-053).
    if (this.#authorityBound !== connection) {
      this.#stopAuthority?.();
      this.#authorityBound = connection;
      this.#stopAuthority = this.#watchAuthority?.(connection, () => this.authorityChanged());
    }
    const mode = effectiveChunkRuntimeMode(this.buildMode, this.#authority(connection));
    if (mode === 'off') { this.#stop(); return; }
    if (mode !== this.status.mode) {
      // A shadow buffer may be partly loaded; `on` must only ever serve a fully pinned swap.
      if (this.#active) this.#drop(this.#active);
      if (this.#pending) this.#drop(this.#pending);
      this.#epoch++;
      this.status = { ...idleStatus(mode, 'idle'), swaps: this.status.swaps, staleObservations: this.status.staleObservations };
    }
    if (this.#bound !== connection) {
      this.#publication.stop();
      this.#region.stop();
      this.#appliedSpace = undefined;
      this.#bound = connection;
      const changed = () => {
        if (this.#bound !== connection || this.#disposed) return;
        this.#invalidate();
      };
      connection.db.worldChunkShadow.onInsert(changed); connection.db.worldChunkShadow.onUpdate(changed); connection.db.worldChunkShadow.onDelete(changed);
      connection.db.worldChunkHead.onInsert(changed); connection.db.worldChunkHead.onUpdate(changed); connection.db.worldChunkHead.onDelete(changed);
    }
    // A buffer of another space is useless here and only costs memory. The epoch bump stops
    // an in-flight pass (for the old space) from building or swapping in a buffer afterwards.
    let spaceChanged = false;
    for (const buffer of [this.#active, this.#pending]) if (buffer && buffer.spaceId !== input.spaceId) { this.#drop(buffer); spaceChanged = true; }
    if (spaceChanged) this.#epoch++;
    const { spaceId } = input;
    const [publication, region] = chunkRuntimeQueries(spaceId, input.bounds);
    if (this.#appliedSpace !== spaceId) this.#appliedSpace = undefined;
    const applied = () => this.#invalidate();
    const failed = () => { this.status.state = 'subscription_error'; };
    this.#publication.follow(connection, publication, () => {
      this.#appliedSpace = spaceId;
      applied();
    }, failed);
    this.#region.follow(connection, region, applied, failed);
    void this.refresh();
  }
  /** Rollback: release everything and stay idle until the authority allows chunks again. */
  #stop(): void {
    this.#publication.stop();
    this.#region.stop();
    this.#appliedSpace = undefined;
    this.#parsed = undefined;
    if (this.#active) this.#drop(this.#active);
    if (this.#pending) this.#drop(this.#pending);
    this.#epoch++;
    this.status = { ...idleStatus('off', 'off'), swaps: this.status.swaps, staleObservations: this.status.staleObservations };
  }
  #drop(buffer: ChunkBuffer): void {
    buffer.loader.dispose();
    if (this.#active === buffer) this.#active = undefined;
    if (this.#pending === buffer) this.#pending = undefined;
  }
  #buffer(revision: string, spaceId: bigint, manifest: WorldChunkManifest): ChunkBuffer {
    // S7b: a blob the origin does not serve yet comes from the world database (readWorldChunkBlob), over
    // the connection current at call time: a buffer outlives a reconnect at the same revision.
    const fetchBlob = withDatabaseBlobFallback(this.#fetchBlob, manifest, head => {
      const connection = this.#latest?.connection;
      if (connection === undefined || this.#disposed) return Promise.reject(new Error('chunk_blob_connection_unavailable'));
      return connection.procedures.readWorldChunkBlob({ spaceId: BigInt(head.spaceId), cx: head.cx, cy: head.cy, contentHash: head.contentHash });
    });
    return { revision, spaceId, manifest, loader: new ChunkShadowLoader(manifest, fetchBlob, this.#cache) };
  }
  #assetRevision(): Promise<string> {
    this.#assetHash ??= this.#fetchBlob(releaseFile('/generated/atlas.packs.json'), 1024 * 1024).then(bytes => worldChunkHashAside(bytes))
      .catch(error => { this.#assetHash = undefined; throw error; });
    return this.#assetHash;
  }
  // Mark work arriving during an async load so its result cannot be lost to the idle fast path.
  #invalidate(): void {
    if (this.#busy && this.#latest) this.#latest = { ...this.#latest };
    void this.refresh();
  }
  private async refresh(): Promise<void> {
    if (this.#busy || this.#disposed || !this.#latest || this.status.mode === 'off') return;
    this.#busy = true;
    const input = this.#latest, epoch = this.#epoch;
    try {
      if (this.status.mode === 'on') await this.#refreshOn(input, epoch);
      else await this.#refreshShadow(input, epoch);
    } catch (error) { if (epoch === this.#epoch) this.status.state = error instanceof Error ? error.message : 'chunk_runtime_error'; }
    // Re-run for newer input, or for a mode change (rollback and re-activation) that raced this pass.
    finally {
      this.#busy = false;
      if (this.#publication.failed || this.#region.failed) this.status.state = 'subscription_error';
      if (!this.#disposed && (this.#latest !== input || this.#epoch !== epoch)) void this.refresh();
    }
  }
  #readManifest(input: ChunkInput) {
    const row = input.connection.db.worldChunkShadow.spaceId.find(input.spaceId);
    if (!row) return undefined;
    // Keep one validated publication.
    if (this.#parsed?.json !== row.manifestJson) {
      const manifest = validateRuntimeManifest(JSON.parse(row.manifestJson));
      const hashes = new Map(manifest.chunks.map(head => [chunkKey(head.cx, head.cy), head.contentHash]));
      this.#parsed = { json: row.manifestJson, manifest, hashes };
    }
    const { manifest, hashes } = this.#parsed;
    if (manifest.spaceId !== Number(input.spaceId)) throw new Error('chunk_manifest_space_mismatch');
    const reasons: ChunkStaleReason[] = [];
    if (row.contentHash !== input.source.contentHash) reasons.push('content');
    const revision = `${input.spaceId}:${row.revision}`;
    // In on mode the serving store follows its immutable manifest directly. Only
    // replacement candidates and shadow diagnostics consume regional heads.
    if (this.status.mode === 'on' && revision === this.#active?.revision) {
      return { manifest, reasons, heads: EMPTY_KEYS, headsConsistent: true, revision };
    }
    const heads = new Set<string>();
    let headsConsistent = true;
    for (const head of input.connection.db.worldChunkHead.iter()) {
      if (head.spaceId !== input.spaceId) continue;
      const key = chunkKey(head.cx, head.cy);
      if (head.revision !== row.revision || hashes.get(key) !== head.contentHash) headsConsistent = false;
      heads.add(key);
    }
    return { manifest, reasons, heads, headsConsistent, revision };
  }
  #pinnedHeadsPublished(buffer: ChunkBuffer, heads: ReadonlySet<string>): boolean {
    return buffer.loader.store.pinnedKeys.every(key => heads.has(key));
  }
  #report(buffer: ChunkBuffer | undefined): void {
    this.status.readyChunks = buffer?.loader.store.residentCount ?? 0;
    this.status.residentBytes = buffer?.loader.store.residentBytes ?? 0;
    this.status.servingRevision = buffer?.revision ?? null;
    this.status.pendingRevision = this.#pending?.revision ?? null;
  }
  /** Unchanged pre-S4a shadow behaviour: diagnostics stop on any mismatch. */
  async #refreshShadow(input: ChunkInput, epoch: number): Promise<void> {
    const published = this.#readManifest(input);
    if (!published) { this.status.state = 'awaiting_publication'; return; }
    const { manifest, reasons, heads, headsConsistent, revision } = published;
    if (reasons.length > 0) {
      if (this.#active) this.#drop(this.#active);
      if (this.#pending) this.#drop(this.#pending);
      this.status.state = 'source_mismatch'; return;
    }
    const assetRevision = await this.#assetRevision();
    if (epoch !== this.#epoch) return;
    if (manifest.assetRevision !== assetRevision) { this.status.state = 'asset_revision_mismatch'; return; }
    if (revision !== this.#active?.revision) {
      if (this.#active) this.#drop(this.#active);
      if (this.#pending) this.#drop(this.#pending);
      this.#active = this.#buffer(revision, input.spaceId, manifest);
    }
    const buffer = this.#active!;
    if (!headsConsistent) throw new Error('chunk_head_revision_mismatch');
    buffer.loader.store.pinView(...input.bounds);
    if (!this.#pinnedHeadsPublished(buffer, heads)) { this.status.state = 'awaiting_heads'; return; }
    await buffer.loader.updateView(...input.bounds);
    if (!this.#disposed && epoch === this.#epoch && this.#active === buffer) { this.status.state = 'shadow'; this.#report(buffer); }
  }
  async #refreshOn(input: ChunkInput, epoch: number): Promise<void> {
    const published = this.#readManifest(input);
    const active = this.#active;
    if (!published) {
      // An unpublished or withdrawn manifest is not a reason to stop serving what we have.
      if (active) await this.#follow(active, input.bounds);
      if (epoch !== this.#epoch) return;
      // `subscribing` until the manifest subscription has applied: "no publication" is only
      // known then (S4f spawn readiness waits for it, but never for a real absence).
      this.status.state = this.#appliedSpace === input.spaceId ? 'awaiting_publication' : 'subscribing'; this.#report(this.#active);
      if (this.#active) this.#loadPinnedAtlasPacks(this.#active);
      return;
    }
    const { manifest, heads, headsConsistent, revision } = published;
    const reasons = [...published.reasons];
    // The atlas check is rendering-only diagnostics: it runs beside loading and never
    // delays the first chunks (S4f). Its result is applied by the next refresh.
    this.#checkAssetRevision();
    if (this.#assetValue === null || (this.#assetValue !== undefined && manifest.assetRevision !== this.#assetValue)) reasons.push('asset');
    this.#markStale(reasons);
    let target: ChunkBuffer | undefined, state = '';
    if (active?.revision === revision) {
      if (this.#pending) this.#drop(this.#pending);
    } else if (!headsConsistent) {
      state = 'awaiting_heads';
    } else if (input.spaceId === this.#latest?.spaceId) {
      if (this.#pending?.revision !== revision) {
        if (this.#pending) this.#drop(this.#pending);
        this.#pending = this.#buffer(revision, input.spaceId, manifest);
      }
      target = this.#pending;
    }
    const errors = new Map<ChunkBuffer, string>();
    const follow = async (buffer: ChunkBuffer, requireHeads: boolean) => {
      try {
        if (requireHeads) {
          buffer.loader.store.pinView(...input.bounds);
          if (!this.#pinnedHeadsPublished(buffer, heads)) { state ||= 'awaiting_heads'; return; }
          // Spawn readiness (S4f): with nothing serving yet, the first revision serves as soon as
          // the view's centre chunks (the spawn chunk and its ring) are resident; the rest of the
          // window keeps loading behind it. A later revision still waits for every pinned chunk.
          if (this.#active === undefined) buffer.loader.onInstall = () => {
            if (this.#disposed || epoch !== this.#epoch || this.#pending !== buffer || this.#active !== undefined
              || buffer.spaceId !== this.#latest?.spaceId || !coreResident(buffer.loader.store, input.bounds)) return;
            buffer.loader.onInstall = undefined;
            this.#swap(buffer);
            this.#report(buffer);
            this.status.state = this.status.stale ? 'stale' : 'on';
          };
        }
        await this.#follow(buffer, input.bounds);
      } catch (error) { errors.set(buffer, error instanceof Error ? error.message : 'chunk_runtime_error'); }
      finally { buffer.loader.onInstall = undefined; }
    };
    if (target) { this.status.pendingRevision = target.revision; this.status.state = 'loading'; }
    // The serving revision keeps following the view whatever happens to the next one.
    await Promise.all([active ? follow(active, false) : undefined, target ? follow(target, true) : undefined]);
    if (this.#disposed || epoch !== this.#epoch) return;
    // Only the next revision's own readiness gates the swap: a failing serving revision must
    // never hold back a fully loaded replacement.
    if (target && this.#pending === target && target.spaceId === this.#latest?.spaceId && target.loader.store.pinnedReady
      && state === '' && !errors.has(target)) this.#swap(target);
    this.#report(this.#active);
    if (this.#active) this.#loadPinnedAtlasPacks(this.#active);
    const live = [this.#active, this.#pending].flatMap(buffer => buffer && errors.has(buffer) ? [errors.get(buffer)!] : []);
    this.status.state = live[0] ?? (state || (this.#pending ? 'loading' : this.status.stale ? 'stale' : 'on'));
  }
  async #follow(buffer: ChunkBuffer, bounds: ChunkView): Promise<void> {
    await buffer.loader.updateView(...bounds, true);
  }
  /** The packs of the pictures a chunk names. The pack names it carries are those of the art it was published with, and packs can be cut
   * differently since; they only count while the index of this build is not here. */
  #packsOf(chunk: WorldChunk): readonly string[] {
    const known = this.#packsOfChunk.get(chunk);
    if (known !== undefined) return known;
    const packs = new Set<string>();
    for (const asset of chunk.assetIds) { const pack = this.#atlasPackOf(asset); if (pack !== undefined) packs.add(pack); }
    if (packs.size === 0) return chunk.atlasPackIds;
    const found = [...packs];
    this.#packsOfChunk.set(chunk, found);
    return found;
  }
  /** Atlas packs for the serving store's pinned chunks, only when pack delivery is on. */
  #loadPinnedAtlasPacks(buffer: ChunkBuffer): void {
    if (this.#loadAtlasPacks === undefined || this.#active !== buffer) return;
    const ids = [...new Set(buffer.loader.store.pinnedChunks.flatMap(chunk => this.#packsOf(chunk)))].sort(), key = ids.join(',');
    if (ids.length === 0 || key === this.#atlasPackKey) return;
    this.#atlasPackKey = key;
    const epoch = this.#epoch;
    this.status.atlasPacksPending = true;
    void this.#loadAtlasPacks(ids).catch(() => {
      if (epoch !== this.#epoch) return;
      this.status.atlasPackFailures++;
      if (this.#atlasPackKey === key) this.#atlasPackKey = '';
    }).finally(() => {
      // A newer pin set's load keeps the flag until it settles itself.
      if (this.#atlasPackKey === key || this.#atlasPackKey === '') this.status.atlasPacksPending = false;
    });
  }
  #checkAssetRevision(): void {
    if (this.#assetChecking || (this.#assetValue !== undefined && this.#assetValue !== null)) return;
    this.#assetChecking = true;
    this.#assetRevision().then(value => {
      this.#assetValue = value; this.#assetChecking = false;
      if (!this.#disposed) this.#invalidate();
    }, () => {
      // Stale ('asset') until a later refresh retries; a failure never re-triggers one itself.
      this.#assetValue = null; this.#assetChecking = false;
    });
  }
  #swap(next: ChunkBuffer): void {
    const previous = this.#active;
    // One assignment: readers see either the old complete store or the new complete store.
    this.#active = next; this.#pending = undefined;
    previous?.loader.dispose();
    this.status.swaps++;
    const keep = new Set([...next.manifest.chunks, ...(previous?.manifest.chunks ?? [])].map(head => head.contentHash));
    void this.#cache?.prune?.(next.manifest.spaceId, keep).catch(() => undefined);
  }
  #markStale(reasons: readonly ChunkStaleReason[]): void {
    const changed = reasons.length !== this.status.staleReasons.length || reasons.some((reason, index) => this.status.staleReasons[index] !== reason);
    if (changed && reasons.length > 0) this.status.staleObservations++;
    this.status.stale = reasons.length > 0;
    this.status.staleReasons = reasons;
  }
  /** Travel magic: puts the chunk at a far tile and its ring into the persistent cache, before somebody arrives there,
   * and loads its art. Best effort: what fails here is fetched again on arrival. */
  async prefetch(tileX: number, tileY: number, manifest = this.#active?.manifest): Promise<void> {
    const cache = this.#cache; if (cache === undefined || manifest === undefined || this.status.mode !== 'on') return;
    const cx = Math.floor(tileX / 64), cy = Math.floor(tileY / 64);
    await Promise.all(manifest.chunks.filter(head => Math.abs(head.cx - cx) <= 1 && Math.abs(head.cy - cy) <= 1).map(async head => {
      try {
        const kept = await cache.get(head.contentHash), bytes = kept ?? await this.#fetchBlob(chunkBlobPath(manifest.spaceId, head.contentHash), head.byteLength);
        await hashWorldChunkAhead(bytes);
        const chunk = verifyRuntimeChunk(bytes, manifest, head.cx, head.cy); if (kept === undefined) await cache.put(head.contentHash, bytes, manifest.spaceId);
        await this.#loadAtlasPacks?.(this.#packsOf(chunk));
      } catch { /* the arrival asks again, with the world database behind it */ }
    }));
  }
  /** The same for the sea of another space that somebody sails towards; its publication is asked for once, and `false` means it is not there yet. */
  prefetchBeyond(connection: DbConnection, spaceId: number, tileX: number, tileY: number): boolean {
    if (this.#beyond?.connection !== connection || this.#beyond.spaceId !== spaceId) {
      this.#beyond = { connection, spaceId };
      connection.subscriptionBuilder().subscribe([`SELECT * FROM world_chunk_shadow WHERE space_id = ${spaceId}`]);
    }
    const row = connection.db.worldChunkShadow.spaceId.find(BigInt(spaceId)); if (!row) return false;
    try { void this.prefetch(tileX, tileY, validateRuntimeManifest(JSON.parse(row.manifestJson))); } catch { /* the arrival says what is wrong with it */ }
    return true;
  }
  #beyond: { readonly connection: DbConnection; readonly spaceId: number } | undefined;
  sample(x: number, y: number): ChunkCollisionSample | undefined {
    return this.store?.sample(x, y);
  }
  compare(x: number,y: number,legacyBlocked: boolean): ChunkCollisionSample | undefined {
    if (this.status.state !== 'shadow') return undefined;
    const sample = this.#active?.loader.store.sample(x,y);
    if (sample?.ready) { this.status.compared++; if (sample.legacyGroundBlocked !== legacyBlocked) this.status.differences++; }
    return sample;
  }
  dispose(): void {
    this.#disposed = true; this.#publication.stop(); this.#region.stop(); this.#parsed = undefined;
    this.#stopAuthority?.(); this.#stopAuthority = undefined;
    if (this.#active) this.#drop(this.#active);
    if (this.#pending) this.#drop(this.#pending);
    this.#ownedCache?.close();
  }
}
