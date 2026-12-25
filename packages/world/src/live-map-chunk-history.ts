import { liveMapHeadSource, normalizeMapDocumentV3, type MapDocumentV3 } from '@orchard/sim';
import { validateRuntimeManifest } from '@orchard/sim/chunk-runtime';
import { canonicalChunkJson, type ChunkJson, type WorldChunkManifest } from '@orchard/sim/world-chunk';
import { normalizedMapDocumentSha256, rebuildWorldChunkDocument, type WorldChunkAuthoredDocument } from '@orchard/sim/world-chunk-document';
import { WorkAhead } from './work-ahead.js';

export interface ChunkHistoryRevision {
  readonly mapId: string;
  readonly revision: number;
  readonly contentHash: string;
}

/** Every retained history manifest pins its shared blobs, including blobs no live head references. */
export function chunkHistoryBlobReferences(manifests: Iterable<string>): Set<string> {
  const hashes = new Set<string>();
  for (const json of manifests) {
    const manifest = validateRuntimeManifest(JSON.parse(json));
    for (const head of manifest.chunks) hashes.add(head.contentHash);
  }
  return hashes;
}

type BlobReader = (hash: string) => Uint8Array | undefined;
const blobsOf = (manifestJson: string, readBlob: BlobReader): (Uint8Array | undefined)[] =>
  validateRuntimeManifest(JSON.parse(manifestJson)).chunks.map(({ contentHash }) => readBlob(contentHash));

function rebuildPinnedHistory(revision: ChunkHistoryRevision, manifestJson: string, readBlob: BlobReader): MapDocumentV3 {
  const manifest = validateRuntimeManifest(JSON.parse(manifestJson));
  if (manifest.spaceId !== 0 || manifest.sourceRevision !== revision.revision || manifest.sourceHash !== revision.contentHash) {
    throw new Error('chunk_history_head_mismatch');
  }
  const document = rebuildWorldChunkDocument(manifest, readBlob);
  if (document.id !== revision.mapId || document.revision !== revision.revision) {
    throw new Error('chunk_history_document_mismatch');
  }
  return document;
}

/** Only for the head being written in this transaction. Check the rebuilt bytes
 * against the same canonical string we just hashed, without normalizing the
 * entire island a second time. No trust in the stored row or the incoming manifest. */
export function publicationMapHead(source: MapDocumentV3, revision: number) {
  const head = liveMapHeadSource(source, revision);
  const mapId = head.document.id;
  function verifyArchive(history: ChunkHistoryRevision, manifestJson: string, readBlob: BlobReader,
    stored: (ChunkHistoryRevision & { readonly documentJson: string }) | null, work = new WorkAhead()): void {
    if (history.mapId !== mapId || history.revision !== revision || history.contentHash !== head.contentHash
      || stored === null || stored.mapId !== mapId || stored.revision !== revision || stored.contentHash !== head.contentHash) {
      throw new Error('chunk_history_head_mismatch');
    }
    const same = work.once('archive', [head, manifestJson, ...blobsOf(manifestJson, readBlob)],
      () => JSON.stringify(rebuildPinnedHistory(history, manifestJson, readBlob)) === head.documentJson);
    if (stored.documentJson !== head.documentJson || !same) {
      throw new Error('chunk_history_legacy_document_mismatch');
    }
  }
  return { ...head, verifyArchive };
}

/** Retained archives and backfills always derive their head independently. */
export function verifiedChunkHistoryDocument(revision: ChunkHistoryRevision, manifestJson: string,
  readBlob: BlobReader, legacyDocument?: string): MapDocumentV3 {
  const document = rebuildPinnedHistory(revision, manifestJson, readBlob);
  const head = liveMapHeadSource(document, revision.revision);
  if (head.contentHash !== revision.contentHash) {
    throw new Error('chunk_history_document_mismatch');
  }
  if (legacyDocument !== undefined) {
    // Only parse another full island when the stored representation differs.
    const compact = JSON.stringify(document);
    if (compact !== legacyDocument && compact !== JSON.stringify(JSON.parse(legacyDocument))) {
      throw new Error('chunk_history_legacy_document_mismatch');
    }
  }
  return document;
}

/** Restore validates against current content without replacing the archived authored identity.
 * The caller has already read this document from a verified retained history archive. */
export function validatedChunkHistoryRestoreDocument(documentJson: string,
  validateRuntime: (documentJson: string) => MapDocumentV3): MapDocumentV3 {
  validateRuntime(documentJson); // Existing shape, content, size and authority guards must run first.
  return normalizeMapDocumentV3(JSON.parse(documentJson) as MapDocumentV3);
}

/** Identical restored mutation retries compare authored identities without current-content hydration. */
export function chunkHistoryRestoreRetryMatches(existingDocumentJson: string, document: MapDocumentV3): boolean {
  const existing = normalizeMapDocumentV3(JSON.parse(existingDocumentJson) as MapDocumentV3);
  return liveMapHeadSource(existing, 0).contentHash === liveMapHeadSource(document, 0).contentHash;
}

/** Restore advances only the map pin. Content-addressed blobs contain no map revision and are shared. */
export function repinChunkHistoryManifest(manifestJson: string, document: MapDocumentV3, nextRevision: number): string {
  const manifest: WorldChunkManifest = validateRuntimeManifest(JSON.parse(manifestJson));
  const next = liveMapHeadSource(document, nextRevision);
  const authored = manifest.metadata['authoredDocument'] as unknown as WorldChunkAuthoredDocument;
  if (authored?.schema !== 1) throw new Error('chunk_history_document_missing');
  const normalized = JSON.parse(next.documentJson) as object;
  return canonicalChunkJson({ ...manifest, sourceRevision: nextRevision, sourceHash: next.contentHash,
    metadata: { ...manifest.metadata, authoredDocument: {
      ...authored, fields: { ...authored.fields, revision: nextRevision }, documentSha256: normalizedMapDocumentSha256(normalized),
    } as unknown as ChunkJson } });
}

export interface HistoryDocumentReference {
  readonly revisionId: string; readonly mapId: string; readonly revision: number;
  readonly contentHash: string; readonly documentHash: string;
}

/** Preserve audit metadata and undo identifiers; every removed topside body must resolve exactly first. */
export function retireTopsideAuditDocuments(payloadJson: string,
  resolve: (documentJson: string) => HistoryDocumentReference, verifyIds = true): { readonly payloadJson: string; readonly copies: number } {
  if (payloadJson === '') return { payloadJson, copies: 0 };
  const payload: unknown = JSON.parse(payloadJson);
  let copies = 0;
  const reference = (value: string, hintedTopside = false): HistoryDocumentReference | undefined => {
    const document = JSON.parse(value) as { id?: string };
    if (document.id !== 'live-island') {
      if (hintedTopside) throw new Error('chunk_history_audit_document_mismatch');
      return undefined;
    }
    const result = resolve(value); copies += 1; return result;
  };
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (value === null || typeof value !== 'object') return value;
    const record = value as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(record)) {
      if (key === 'documentJson' && typeof entry === 'string') {
        const ref = reference(entry, record['mapId'] === 'live-island');
        if (ref !== undefined) {
          if (verifyIds && typeof record['revisionId'] === 'string' && record['revisionId'] !== ref.revisionId) throw new Error('chunk_history_audit_reference_mismatch');
          next['documentReference'] = ref; continue;
        }
      }
      next[key] = visit(entry);
    }
    if (record['path'] === '/mapHead/documentJson') {
      let changed = false;
      for (const side of ['before', 'after']) {
        const snapshot = record[side] as { present?: boolean; value?: unknown } | undefined;
        if (snapshot?.present && typeof snapshot.value === 'string') {
          const ref = reference(snapshot.value);
          if (ref !== undefined) { next[side] = { present: true, value: ref }; changed = true; }
        }
      }
      if (changed) next['path'] = '/mapHead/documentReference';
    }
    return next;
  };
  const result = visit(payload);
  return { payloadJson: copies === 0 ? payloadJson : JSON.stringify(result), copies };
}
