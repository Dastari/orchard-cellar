import type { ContentDefinitionRow, ContentRegistry } from '@orchard/sim';
import { bootstrapContentRegistry, bootstrapContentRows } from '@orchard/sim/content/bootstrap-registry';
import { contentDefinitionRowsHash } from '@orchard/sim/content/payload-hash';
import { buildContentRegistry } from '@orchard/sim/content/registry';

export const CLIENT_CONTENT_ENGINE_VERSION = 1 as const;
export const LIVE_CONTENT_PACK_ID = 'live' as const;

export interface LiveContentHead {
  readonly packId: string;
  readonly revision: bigint;
  readonly contentHash: string;
  readonly engineVersion: number;
  readonly definitionCount: number;
}

export interface LiveContentRow extends ContentDefinitionRow {
  readonly revision?: bigint;
  readonly hash?: string;
}

export interface ContentDraftOverlay {
  readonly upserts: readonly ContentDefinitionRow[];
  readonly deletes: readonly string[];
}

export type LiveContentSource = 'bootstrap' | 'cache' | 'live' | 'draft';
export type LiveContentStatus = 'waiting' | 'ready' | 'engine_update_required' | 'invalid';

export interface LiveContentState {
  readonly source: LiveContentSource;
  readonly status: LiveContentStatus;
  readonly head: LiveContentHead | null;
  readonly registry: ContentRegistry;
  readonly issues: readonly string[];
}

interface StoredContentCache {
  readonly schemaVersion: 1;
  readonly head: Omit<LiveContentHead, 'revision'> & { readonly revision: string };
  readonly rows: readonly ContentDefinitionRow[];
}

export interface ContentStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function bootstrapState(): LiveContentState {
  return Object.freeze({
    source: 'bootstrap', status: 'waiting', head: null,
    registry: bootstrapContentRegistry(), issues: Object.freeze([]),
  });
}

function issueCodes(rows: readonly ContentDefinitionRow[]): {
  readonly registry: ContentRegistry;
  readonly issues: readonly string[];
} {
  const result = buildContentRegistry(rows);
  return {
    registry: result.registry,
    issues: Object.freeze(result.report.errors.map(({ code, definitionId }) =>
      definitionId === undefined ? code : `${code}:${definitionId}`)),
  };
}

/** The registry already built from content with this fingerprint. Building one takes a long moment, and a normal start
 * sees the same content three times: in the game's own files, in the browser's store and from the world. */
function builtRegistry(state: LiveContentState, contentHash: string): ContentRegistry | null {
  return state.registry.contentHash === contentHash || (state.status === 'ready' && state.head?.contentHash === contentHash) ? state.registry : null;
}

function verifiedState(
  source: Extract<LiveContentSource, 'cache' | 'live'>,
  head: LiveContentHead,
  rows: readonly ContentDefinitionRow[],
  fallback: LiveContentState,
): LiveContentState {
  if (head.packId !== LIVE_CONTENT_PACK_ID) {
    return Object.freeze({ ...fallback, source, status: 'invalid', head, issues: Object.freeze(['content_pack_not_live']) });
  }
  if (head.engineVersion !== CLIENT_CONTENT_ENGINE_VERSION) {
    return Object.freeze({
      ...fallback, source, status: 'engine_update_required', head,
      issues: Object.freeze([`content_engine_version:${head.engineVersion}`]),
    });
  }
  const issues: string[] = [];
  if (rows.length !== head.definitionCount) issues.push('content_definition_count_mismatch');
  // The authority head fingerprints persisted payloads. Parsing may add
  // compatibility defaults (for example an absent item onUse becomes []),
  // which changes the runtime projection without changing the stored pack.
  // Verify the original representation and independently keep every semantic
  // validation above; neither a parser upgrade nor a draft can replace it.
  try {
    if (contentDefinitionRowsHash(rows) !== head.contentHash) issues.push('content_hash_mismatch');
  } catch {
    issues.push('content_payload_hash_invalid');
  }
  const known = issues.length === 0 ? builtRegistry(fallback, head.contentHash) : null;
  const built = known === null ? issueCodes(rows) : { registry: known, issues: [] };
  issues.unshift(...built.issues);
  if (issues.length > 0) {
    return Object.freeze({ ...fallback, source, status: 'invalid', head, issues: Object.freeze(issues) });
  }
  return Object.freeze({ source, status: 'ready', head, registry: built.registry, issues: Object.freeze([]) });
}

/** Only what the head is checked by. The row of the world also holds a time and an identity, which JSON refuses. */
function cacheHead({ packId, revision, contentHash, engineVersion, definitionCount }: LiveContentHead): StoredContentCache['head'] {
  return { packId, revision: revision.toString(), contentHash, engineVersion, definitionCount };
}

function sameHead(left: LiveContentHead, right: LiveContentHead | null): boolean {
  return right !== null && left.packId === right.packId && left.revision === right.revision && left.contentHash === right.contentHash
    && left.engineVersion === right.engineVersion && left.definitionCount === right.definitionCount;
}

function parseCache(source: string): { readonly head: LiveContentHead; readonly rows: readonly ContentDefinitionRow[] } {
  const parsed = JSON.parse(source) as Partial<StoredContentCache>;
  if (parsed.schemaVersion !== 1 || parsed.head === undefined || !Array.isArray(parsed.rows)) {
    throw new Error('content_cache_schema_invalid');
  }
  const head = parsed.head;
  if (head.packId !== LIVE_CONTENT_PACK_ID
    || typeof head.revision !== 'string'
    || typeof head.contentHash !== 'string'
    || typeof head.engineVersion !== 'number'
    || typeof head.definitionCount !== 'number') throw new Error('content_cache_head_invalid');
  return {
    head: { ...head, revision: BigInt(head.revision) },
    rows: parsed.rows,
  };
}

/** Owns the last fully verified content revision. Partial subscription updates,
 * corrupt caches, and incompatible engine revisions never replace that snapshot. */
export class LiveContentRegistry {
  readonly #storage: ContentStorage | null;
  readonly #storageKey: string;
  #state: LiveContentState = bootstrapState();
  /** Null: the rows of the bootstrap. Only a draft needs them. */
  #liveRows: readonly ContentDefinitionRow[] | null = null;
  /** The head whose rows the browser's store holds. */
  #storedHead: LiveContentHead | null = null;

  constructor(scope: string, storage: ContentStorage | null = typeof localStorage === 'undefined' ? null : localStorage) {
    this.#storage = storage;
    this.#storageKey = `orchard:content:${scope}:v1`;
    this.#restoreCache();
  }

  get state(): LiveContentState { return this.#state; }
  get liveRows(): readonly ContentDefinitionRow[] { return this.#liveRows ??= bootstrapContentRows(); }

  /** The registry this browser has already built from the content the head names, if any. */
  #held(head: LiveContentHead): ContentRegistry | null {
    const bundled = bootstrapContentRegistry();
    const held = builtRegistry(this.#state, head.contentHash) ?? (bundled.contentHash === head.contentHash ? bundled : null);
    return held?.definitions.size === head.definitionCount ? held : null;
  }

  /** Whether the head names content this browser does not hold. A head it can do nothing with needs no rows either. */
  needsRows(head: LiveContentHead): boolean {
    return head.packId === LIVE_CONTENT_PACK_ID && head.engineVersion === CLIENT_CONTENT_ENGINE_VERSION && this.#held(head) === null;
  }

  /** Rows are null when they were not asked for, because `needsRows` said so. */
  update(head: LiveContentHead | null, rows: readonly LiveContentRow[] | null): LiveContentState {
    if (head === null) {
      this.#state = Object.freeze({ ...this.#state, status: 'invalid', issues: Object.freeze(['content_head_missing']) });
      return this.#state;
    }
    if (rows === null) return this.#adoptHeld(head);
    if (this.#alreadyLive(head, rows)) return this.#state;
    const normalized = Object.freeze(rows.map(({ id, kind, slug, json }) => ({ id, kind, slug, json })));
    const next = verifiedState('live', head, normalized, this.#state);
    this.#state = next;
    if (next.status === 'ready') {
      this.#liveRows = normalized;
      this.#persist(head, normalized);
    }
    return next;
  }

  #adoptHeld(head: LiveContentHead): LiveContentState {
    const { source, status, head: current } = this.#state, held = this.#held(head);
    if (held === null || head.packId !== LIVE_CONTENT_PACK_ID || head.engineVersion !== CLIENT_CONTENT_ENGINE_VERSION) return this.#state = verifiedState('live', head, [], this.#state);
    if (source === 'live' && status === 'ready' && sameHead(head, current)) return this.#state;
    if (held !== this.#state.registry) this.#liveRows = null;
    if (held === bootstrapContentRegistry()) this.#forgetStored();
    return this.#state = Object.freeze({ source: 'live', status: 'ready', head, registry: held, issues: Object.freeze([]) });
  }

  withDraft(overlay: ContentDraftOverlay | null): LiveContentState {
    if (overlay === null) return this.#state;
    const rows = new Map(this.liveRows.map((row) => [row.id, row] as const));
    for (const id of overlay.deletes) rows.delete(id);
    for (const row of overlay.upserts) rows.set(row.id, row);
    const built = issueCodes([...rows.values()]);
    return Object.freeze({
      source: 'draft',
      status: built.issues.length === 0 ? 'ready' : 'invalid',
      head: this.#state.head,
      registry: built.issues.length === 0 ? built.registry : this.#state.registry,
      issues: built.issues,
    });
  }

  /** One change of the head or of any row asks for a refresh, so most refreshes bring what is there already. */
  #alreadyLive(head: LiveContentHead, rows: readonly LiveContentRow[]): boolean {
    const { source, status, head: current } = this.#state, live = this.#liveRows;
    return source === 'live' && status === 'ready' && sameHead(head, current) && live !== null && live.length === rows.length
      && rows.every(({ id, kind, slug, json }, index) => {
        const row = live[index]!;
        return row.json === json && row.id === id && row.kind === kind && row.slug === slug;
      });
  }

  #restoreCache(): void {
    if (this.#storage === null) return;
    try {
      const source = this.#storage.getItem(this.#storageKey);
      if (source === null) return;
      const cached = parseCache(source);
      const next = verifiedState('cache', cached.head, cached.rows, this.#state);
      if (next.status !== 'ready') throw new Error(next.issues.join(','));
      this.#state = next;
      this.#liveRows = cached.rows;
      this.#storedHead = cached.head;
    } catch {
      try { this.#storage.removeItem(this.#storageKey); } catch { /* unavailable storage is non-fatal */ }
    }
  }

  /** The game's own files hold this content, so the store does not have to: it would be read and checked at every start. */
  #forgetStored(): void {
    if (this.#storedHead === null) return;
    try { this.#storage?.removeItem(this.#storageKey); this.#storedHead = null; } catch { /* unavailable storage is non-fatal */ }
  }

  #persist(head: LiveContentHead, rows: readonly ContentDefinitionRow[]): void {
    if (this.#storage === null || sameHead(head, this.#storedHead)) return;
    try {
      const value: StoredContentCache = { schemaVersion: 1, head: cacheHead(head), rows };
      this.#storage.setItem(this.#storageKey, JSON.stringify(value));
      this.#storedHead = head;
    } catch { /* an in-memory verified revision remains usable */ }
  }
}
