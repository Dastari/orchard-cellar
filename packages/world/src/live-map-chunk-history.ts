import {
  hashMapText, liveMapHeadDetails, liveMapHeadSource, normalizeMapDocumentV3, type MapDocumentV3, type MapDocumentV3CellOverride,
} from '@orchard/sim';
import { validateRuntimeManifest } from '@orchard/sim/chunk-runtime';
import {
  canonicalChunkJson, decodePublicationChunk, worldChunkHash, WORLD_CHUNK_DOCUMENT_SCHEMA, WORLD_CHUNK_SIZE,
  type ChunkJson, type WorldChunkManifest, type WorldChunkRecord,
} from '@orchard/sim/world-chunk';
import {
  normalizedMapDocumentSemanticHash, rebuildWorldChunkDocument,
  WORLD_CHUNK_DOCUMENT_LIST_RECORDS, WORLD_CHUNK_DOCUMENT_METADATA_KEYS, worldChunkBaseBiomes,
  type WorldChunkAuthoredDocument,
} from '@orchard/sim/world-chunk-document';

const UTF8_ENCODER = new TextEncoder();
type DocumentListKey = keyof typeof WORLD_CHUNK_DOCUMENT_LIST_RECORDS;
const LIST_KEYS = Object.keys(WORLD_CHUNK_DOCUMENT_LIST_RECORDS) as DocumentListKey[];
const METADATA_KEYS: readonly string[] = WORLD_CHUNK_DOCUMENT_METADATA_KEYS;

export interface ChunkHistoryRevision {
  readonly mapId: string;
  readonly revision: number;
  readonly contentHash: string;
}

export interface VerifiedPreviousArchive {
  readonly document: MapDocumentV3;
  readonly manifestJson: string;
}

export interface PublicationMapHeadHint {
  readonly alreadyNormalized?: boolean;
  readonly previous?: VerifiedPreviousArchive;
  readonly precomputed?: {
    readonly revision: number;
    readonly document: MapDocumentV3;
    readonly documentJson: string;
    readonly contentHash: string;
    readonly prettyJson: string;
  };
}

const publicationHeadHints = new WeakMap<MapDocumentV3, PublicationMapHeadHint>();

/** One-shot hint consumed by `publicationMapHead(document, revision)` in the same transaction. */
export function hintPublicationMapHead(document: MapDocumentV3, hint: PublicationMapHeadHint): void {
  publicationHeadHints.set(document, hint);
}

function isObject(value: unknown): value is Record<string, ChunkJson> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function authoredMetadata(manifest: WorldChunkManifest): WorldChunkAuthoredDocument | null {
  const value = manifest.metadata['authoredDocument'];
  if (!isObject(value) || value['schema'] !== WORLD_CHUNK_DOCUMENT_SCHEMA || !isObject(value['fields'])
    || !isObject(value['keyOrders']) || !isObject(value['keyOrderChoices']) || !isObject(value['counts'])
    || typeof value['semanticHash'] !== 'string' || typeof value['documentSha256'] !== 'string') {
    return null;
  }
  return value as unknown as WorldChunkAuthoredDocument;
}

function keySetSignature(keys: readonly string[]): string {
  return [...keys].sort().join('\u0000');
}

/** Semantic hash (revision pinned to 0) derived directly from an already-formatted pretty JSON string. */
function semanticHashFromPrettyJson(prettyJson: string, revision: number, fallbackDocument: object): string {
  const needle = `\n  "revision": ${revision},`;
  const idx = prettyJson.indexOf(needle);
  if (idx !== -1 && prettyJson.indexOf('\n  "revision": ', idx + 1) === -1) {
    const pinned = `${prettyJson.slice(0, idx)}\n  "revision": 0,${prettyJson.slice(idx + needle.length)}`;
    return hashMapText(pinned);
  }
  return normalizedMapDocumentSemanticHash(fallbackDocument);
}

function tileCoordOf(key: string): { readonly cx: number; readonly cy: number } | null {
  const comma = key.indexOf(',');
  if (comma <= 0) return null;
  const x = Number(key.slice(0, comma));
  const y = Number(key.slice(comma + 1));
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) return null;
  return { cx: x >> 6, cy: y >> 6 };
}

function listEntryChunkKey(key: DocumentListKey, entry: unknown, width: number, height: number): string | null {
  if (entry === null || typeof entry !== 'object') return null;
  const obj = entry as Record<string, unknown>;
  const rawX = key === 'stairRuns' ? obj['x'] : obj['tileX'];
  const rawY = key === 'stairRuns' ? obj['y'] : obj['tileY'];
  if (typeof rawX !== 'number' || typeof rawY !== 'number') return null;
  const tx = Math.max(0, Math.min(width - 1, Math.floor(rawX)));
  const ty = Math.max(0, Math.min(height - 1, Math.floor(rawY)));
  return `${tx >> 6}:${ty >> 6}`;
}

/**
 * Verifies a newly published archive manifest against `head` by decoding ONLY the chunks
 * that changed relative to a previously committed & verified archive (`previous`), while
 * proving `rebuildWorldChunkDocument(manifest, readBlob)` produces `head.documentJson`
 * byte-for-byte. Returns `false` whenever any precondition is unmet so the caller falls
 * back to full `rebuildPinnedHistory`.
 */
function verifyArchiveIncremental(
  head: { readonly document: MapDocumentV3; readonly documentJson: string; readonly contentHash: string; readonly prettyJson?: string },
  revision: number,
  manifest: WorldChunkManifest,
  readBlob: BlobReader,
  previous: VerifiedPreviousArchive,
): boolean {
  let prevManifest: WorldChunkManifest;
  try { prevManifest = validateRuntimeManifest(JSON.parse(previous.manifestJson)); } catch { return false; }
  if (prevManifest.spaceId !== manifest.spaceId || prevManifest.width !== manifest.width || prevManifest.height !== manifest.height
    || prevManifest.chunks.length !== manifest.chunks.length) return false;
  const authored = authoredMetadata(manifest);
  const prevAuthored = authoredMetadata(prevManifest);
  const docMeta = manifest.metadata['document'];
  const biomePalette = manifest.metadata['biomePalette'];
  const prevBiomePalette = prevManifest.metadata['biomePalette'];
  if (authored === null || prevAuthored === null || !isObject(docMeta)
    || !Array.isArray(biomePalette) || !Array.isArray(prevBiomePalette)
    || biomePalette.length < prevBiomePalette.length) return false;
  const nextDoc = head.document as unknown as Record<string, ChunkJson>;
  const prevDoc = previous.document as unknown as Record<string, ChunkJson>;
  if (nextDoc['width'] !== manifest.width || nextDoc['height'] !== manifest.height) return false;
  const rootOrder = authored.keyOrders['']?.[0];
  if (rootOrder === undefined || authored.keyOrders['']!.length !== 1) return false;
  // Require identical key-order tables and unambiguous cell key orders so unchanged chunks
  // cannot introduce missing key-order variants or shift choice cursors.
  if (JSON.stringify(authored.keyOrders) !== JSON.stringify(prevAuthored.keyOrders)
    || JSON.stringify(authored.keyOrderChoices) !== JSON.stringify(prevAuthored.keyOrderChoices)
    || authored.keyOrderChoices['cells.*'] !== undefined) return false;
  const nextRootKeys = Object.keys(nextDoc);
  if (rootOrder.length !== nextRootKeys.length || rootOrder.some((key, i) => key !== nextRootKeys[i])) return false;
  for (const key of [...Object.keys(authored.fields), ...Object.keys(authored.counts.lists)]) {
    if (!rootOrder.includes(key)) return false;
  }
  const nextCells = head.document.cells;
  const prevCells = previous.document.cells;
  const nextCellKeys = Object.keys(nextCells);
  if (nextCellKeys.length !== authored.counts.cells) return false;
  // Verify every non-cell, non-list root field matches manifest metadata/fields.
  for (const key of rootOrder) {
    if (key === 'cells') continue;
    const listKind = (WORLD_CHUNK_DOCUMENT_LIST_RECORDS as Readonly<Record<string, string>>)[key];
    if (listKind !== undefined) {
      const list = nextDoc[key];
      if (!Array.isArray(list) || list.length !== authored.counts.lists[key]) return false;
      const override = authored.fields[key];
      if (override !== undefined && (!Array.isArray(override) || override.length !== list.length || canonicalChunkJson(override) !== canonicalChunkJson(list))) {
        return false;
      }
      continue;
    }
    const source = Object.prototype.hasOwnProperty.call(authored.fields, key) ? authored.fields
      : METADATA_KEYS.includes(key) ? docMeta : authored.fields;
    if (!Object.prototype.hasOwnProperty.call(source, key)) return false;
    if (canonicalChunkJson(source[key]) !== canonicalChunkJson(nextDoc[key])) return false;
  }
  // Diff chunk heads against the verified previous manifest.
  const prevByCoord = new Map<string, WorldChunkManifest['chunks'][number]>();
  for (const ch of prevManifest.chunks) prevByCoord.set(`${ch.cx}:${ch.cy}`, ch);
  const changedHeads: WorldChunkManifest['chunks'][number][] = [];
  const changedCoords = new Set<string>();
  for (const ch of manifest.chunks) {
    const coord = `${ch.cx}:${ch.cy}`;
    const prev = prevByCoord.get(coord);
    if (prev === undefined || prev.contentHash !== ch.contentHash || prev.byteLength !== ch.byteLength) {
      changedHeads.push(ch);
      changedCoords.add(coord);
    }
  }
  if (changedHeads.length > manifest.chunks.length / 2) return false;
  // Verify every list change (if any) lies strictly inside changedCoords and no key-order choices exist on lists.
  const changedListKeys = new Set<DocumentListKey>();
  for (const listKey of LIST_KEYS) {
    const prevList = prevDoc[listKey];
    const nextList = nextDoc[listKey];
    if (prevList === nextList) continue;
    if (!Array.isArray(prevList) || !Array.isArray(nextList)) return false;
    if (prevList.length === nextList.length) {
      let anyDiff = false;
      for (let i = 0; i < nextList.length; i += 1) {
        if (prevList[i] === nextList[i]) continue;
        if (canonicalChunkJson(prevList[i]) !== canonicalChunkJson(nextList[i])) { anyDiff = true; break; }
      }
      if (!anyDiff) continue;
    }
    // Any list change could affect keyOrderChoices or ordinal layout across unchanged chunks;
    // fall back when choices exist on that path, or verify every differing ordinal lives in changedCoords.
    for (const path of Object.keys(authored.keyOrderChoices)) {
      if (path === listKey || path.startsWith(`${listKey}[`)) return false;
    }
    const maxLen = Math.max(prevList.length, nextList.length);
    for (let i = 0; i < maxLen; i += 1) {
      const a = i < prevList.length ? prevList[i] : undefined;
      const b = i < nextList.length ? nextList[i] : undefined;
      if (a === b) continue;
      if (a !== undefined && b !== undefined && canonicalChunkJson(a) === canonicalChunkJson(b)) continue;
      const aCoord = a === undefined ? null : listEntryChunkKey(listKey, a, manifest.width, manifest.height);
      const bCoord = b === undefined ? null : listEntryChunkKey(listKey, b, manifest.width, manifest.height);
      if ((a !== undefined && (aCoord === null || !changedCoords.has(aCoord)))
        || (b !== undefined && (bCoord === null || !changedCoords.has(bCoord)))) {
        return false;
      }
    }
    changedListKeys.add(listKey);
  }
  // Verify no cell changed outside changedCoords, and count expected cells inside changedCoords.
  let expectedChangedCellCount = 0;
  for (let i = 0; i < nextCellKeys.length; i += 1) {
    const key = nextCellKeys[i]!;
    const coord = tileCoordOf(key);
    if (coord === null) return false;
    const chunkCoord = `${coord.cx}:${coord.cy}`;
    if (changedCoords.has(chunkCoord)) {
      expectedChangedCellCount += 1;
      continue;
    }
    const nextCell = nextCells[key]!;
    const prevCell = prevCells[key];
    if (nextCell === prevCell) continue;
    if (prevCell === undefined || canonicalChunkJson(nextCell) !== canonicalChunkJson(prevCell)) return false;
  }
  for (const key of Object.keys(prevCells)) {
    if (Object.prototype.hasOwnProperty.call(nextCells, key)) continue;
    const coord = tileCoordOf(key);
    if (coord === null || !changedCoords.has(`${coord.cx}:${coord.cy}`)) return false;
  }
  // Index valid cell key sets from authored.keyOrders['cells.*'].
  const cellVariants = new Set<string>((authored.keyOrders['cells.*'] ?? []).map(keySetSignature));
  // Decode ONLY the changed chunks and verify their cells and records against head.document.
  const reconstructedCells = new Map<string, Record<string, ChunkJson>>();
  const changedListRecords = new Map<string, WorldChunkRecord[]>(LIST_KEYS.map(key => [WORLD_CHUNK_DOCUMENT_LIST_RECORDS[key], []]));
  for (const ch of changedHeads) {
    const bytes = readBlob(ch.contentHash);
    if (bytes === undefined) return false;
    let chunk;
    try { chunk = decodePublicationChunk(bytes, ch.contentHash, readBlob); } catch { return false; }
    if (chunk.cx !== ch.cx || chunk.cy !== ch.cy || chunk.spaceId !== manifest.spaceId) return false;
    if (chunk.documentSchema !== WORLD_CHUNK_DOCUMENT_SCHEMA || chunk.documentCells === undefined) return false;
    try { worldChunkBaseBiomes(chunk, biomePalette.length); } catch { return false; }
    const tile = (local: number): string => `${chunk.cx * WORLD_CHUNK_SIZE + local % WORLD_CHUNK_SIZE},${chunk.cy * WORLD_CHUNK_SIZE + Math.floor(local / WORLD_CHUNK_SIZE)}`;
    const { palette, cells: flat } = chunk.documentCells;
    for (let index = 0; index < flat.length; index += 2) {
      reconstructedCells.set(tile(flat[index]!), palette[flat[index + 1]!]!);
    }
    for (const [local, parts] of Object.entries(chunk.cellParts ?? {})) {
      const key = tile(Number(local));
      reconstructedCells.set(key, { ...(reconstructedCells.get(key) ?? {}), parts });
    }
    for (const rec of chunk.records) changedListRecords.get(rec.kind)?.push(rec);
  }
  if (reconstructedCells.size !== expectedChangedCellCount) return false;
  for (const [key, cell] of reconstructedCells) {
    const expected = nextCells[key];
    if (expected === undefined) return false;
    if (canonicalChunkJson(cell) !== canonicalChunkJson(expected)) return false;
    const keys = Object.keys(cell);
    if (keys.length > 0 && !cellVariants.has(keySetSignature(keys))) return false;
  }
  // Verify list records in changed chunks match head.document and cover every expected ordinal in changedCoords.
  for (const listKey of LIST_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(nextDoc, listKey)) continue;
    const list = nextDoc[listKey] as readonly unknown[];
    const kind = WORLD_CHUNK_DOCUMENT_LIST_RECORDS[listKey];
    const emitted = changedListRecords.get(kind)!;
    const expectedOrdinals = new Set<number>();
    if (changedCoords.size > 0) {
      for (let i = 0; i < list.length; i += 1) {
        const chunkCoord = listEntryChunkKey(listKey, list[i], manifest.width, manifest.height);
        if (chunkCoord !== null && changedCoords.has(chunkCoord)) expectedOrdinals.add(i);
      }
    }
    if (emitted.length !== expectedOrdinals.size) return false;
    const seen = new Set<number>();
    const hasOverride = authored.fields[listKey] !== undefined;
    for (const rec of emitted) {
      if (!expectedOrdinals.has(rec.ordinal) || seen.has(rec.ordinal)) return false;
      seen.add(rec.ordinal);
      if (!hasOverride && canonicalChunkJson(rec.value) !== canonicalChunkJson(list[rec.ordinal])) return false;
    }
    if (changedListKeys.has(listKey)) {
      // Every changed list entry's chunk was already proved in changedCoords and verified above.
      if (seen.size !== expectedOrdinals.size) return false;
    }
  }
  // Verify full SHA-256 and semantic hash over the exact pretty-printed wire document.
  const prettyJson = head.prettyJson ?? `${JSON.stringify(head.document, null, 2)}\n`;
  if (worldChunkHash(UTF8_ENCODER.encode(prettyJson)) !== authored.documentSha256) return false;
  if (semanticHashFromPrettyJson(prettyJson, revision, head.document) !== authored.semanticHash) return false;
  return true;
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

function makeArchiveVerifier(
  head: { readonly document: MapDocumentV3; readonly documentJson: string; readonly contentHash: string; readonly prettyJson?: string },
  revision: number,
  previous?: VerifiedPreviousArchive,
) {
  const mapId = head.document.id;
  return function verifyArchive(history: ChunkHistoryRevision, manifestJson: string, readBlob: BlobReader,
    stored: (ChunkHistoryRevision & { readonly documentJson: string }) | null): void {
    if (history.mapId !== mapId || history.revision !== revision || history.contentHash !== head.contentHash
      || stored === null || stored.mapId !== mapId || stored.revision !== revision || stored.contentHash !== head.contentHash) {
      throw new Error('chunk_history_head_mismatch');
    }
    if (stored.documentJson !== head.documentJson) {
      throw new Error('chunk_history_legacy_document_mismatch');
    }
    if (previous !== undefined) {
      const manifest = validateRuntimeManifest(JSON.parse(manifestJson));
      if (manifest.spaceId !== 0 || manifest.sourceRevision !== history.revision || manifest.sourceHash !== history.contentHash) {
        throw new Error('chunk_history_head_mismatch');
      }
      if (verifyArchiveIncremental(head, revision, manifest, readBlob, previous)) return;
    }
    const rebuilt = rebuildPinnedHistory(history, manifestJson, readBlob);
    if (JSON.stringify(rebuilt) !== head.documentJson) {
      throw new Error('chunk_history_legacy_document_mismatch');
    }
  };
}

/** Only for the head being written in this transaction. Check the rebuilt bytes
 * against the same canonical string we just hashed, without normalizing the
 * entire island a second time. No trust in the stored row or the incoming manifest. */
export function publicationMapHead(source: MapDocumentV3, revision: number) {
  const hint = publicationHeadHints.get(source);
  if (hint !== undefined) {
    publicationHeadHints.delete(source);
    const details = hint.precomputed !== undefined && hint.precomputed.revision === revision
      ? hint.precomputed
      : liveMapHeadDetails(source, revision, hint.alreadyNormalized === true);
    const verifyArchive = makeArchiveVerifier(details, revision, hint.previous);
    return { document: details.document, documentJson: details.documentJson, contentHash: details.contentHash, verifyArchive };
  }
  const head = liveMapHeadSource(source, revision);
  const verifyArchive = makeArchiveVerifier(head, revision);
  return { ...head, verifyArchive };
}

/**
 * Reconstructs a retained history document incrementally by patching only the chunks
 * that differ from the current committed live map (`current`). Always verifies
 * `authored.documentSha256`, `authored.semanticHash`, and `revision.contentHash`
 * over the full reconstructed document; falls back to full `verifiedChunkHistoryDocument`
 * on any precondition or hash mismatch.
 */
export function verifiedChunkHistoryDocumentIncremental(
  revision: ChunkHistoryRevision,
  manifestJson: string,
  readBlob: BlobReader,
  current: VerifiedPreviousArchive,
): MapDocumentV3 {
  try {
    const manifest = validateRuntimeManifest(JSON.parse(manifestJson));
    if (manifest.spaceId !== 0 || manifest.sourceRevision !== revision.revision || manifest.sourceHash !== revision.contentHash) {
      throw new Error('chunk_history_head_mismatch');
    }
    const currentManifest = validateRuntimeManifest(JSON.parse(current.manifestJson));
    const authored = authoredMetadata(manifest);
    const currentAuthored = authoredMetadata(currentManifest);
    const docMeta = manifest.metadata['document'];
    const biomePalette = manifest.metadata['biomePalette'];
    if (authored === null || currentAuthored === null || !isObject(docMeta) || !Array.isArray(biomePalette)
      || currentManifest.spaceId !== manifest.spaceId || currentManifest.width !== manifest.width
      || currentManifest.height !== manifest.height || currentManifest.chunks.length !== manifest.chunks.length
      || authored.keyOrderChoices['cells.*'] !== undefined) {
      return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
    }
    const curByCoord = new Map<string, WorldChunkManifest['chunks'][number]>(currentManifest.chunks.map(ch => [`${ch.cx}:${ch.cy}`, ch]));
    const changedHeads: WorldChunkManifest['chunks'][number][] = [];
    const changedCoords = new Set<string>();
    for (const ch of manifest.chunks) {
      const coord = `${ch.cx}:${ch.cy}`;
      const cur = curByCoord.get(coord);
      if (cur === undefined || cur.contentHash !== ch.contentHash || cur.byteLength !== ch.byteLength) {
        changedHeads.push(ch);
        changedCoords.add(coord);
      }
    }
    if (changedHeads.length > manifest.chunks.length / 2) {
      return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
    }
    // Check that all document lists have unchanged counts (otherwise fall back to full rebuild).
    const curDoc = current.document as unknown as Record<string, ChunkJson>;
    for (const listKey of LIST_KEYS) {
      const targetCount = authored.counts.lists[listKey];
      const curList = curDoc[listKey];
      if (targetCount !== (Array.isArray(curList) ? curList.length : undefined)) {
        return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
      }
    }
    // Build cell key order lookup from authored.keyOrders['cells.*'].
    const cellOrderByKeySet = new Map<string, readonly string[]>();
    for (const variant of authored.keyOrders['cells.*'] ?? []) {
      const sig = keySetSignature(variant);
      if (cellOrderByKeySet.has(sig)) return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
      cellOrderByKeySet.set(sig, variant);
    }
    // Clone current cells, remove cells inside changedCoords, then decode ONLY changedHeads.
    const cells: Record<string, MapDocumentV3CellOverride> = {};
    for (const [key, value] of Object.entries(current.document.cells)) {
      const coord = tileCoordOf(key);
      if (coord === null || !changedCoords.has(`${coord.cx}:${coord.cy}`)) cells[key] = value;
    }
    const changedListRecords = new Map<string, WorldChunkRecord[]>(LIST_KEYS.map(key => [WORLD_CHUNK_DOCUMENT_LIST_RECORDS[key], []]));
    let addedNewKeys = false;
    for (const ch of changedHeads) {
      const bytes = readBlob(ch.contentHash);
      if (bytes === undefined) throw new Error('chunk_document_blob_missing');
      const chunk = decodePublicationChunk(bytes, ch.contentHash, readBlob);
      if (chunk.cx !== ch.cx || chunk.cy !== ch.cy || chunk.spaceId !== manifest.spaceId) throw new Error('chunk_document_head_mismatch');
      if (chunk.documentSchema !== WORLD_CHUNK_DOCUMENT_SCHEMA || chunk.documentCells === undefined) {
        return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
      }
      worldChunkBaseBiomes(chunk, biomePalette.length);
      const tile = (local: number): string => `${chunk.cx * WORLD_CHUNK_SIZE + local % WORLD_CHUNK_SIZE},${chunk.cy * WORLD_CHUNK_SIZE + Math.floor(local / WORLD_CHUNK_SIZE)}`;
      const chunkCells = new Map<string, Record<string, ChunkJson>>();
      const { palette, cells: flat } = chunk.documentCells;
      for (let index = 0; index < flat.length; index += 2) {
        chunkCells.set(tile(flat[index]!), palette[flat[index + 1]!]!);
      }
      for (const [local, parts] of Object.entries(chunk.cellParts ?? {})) {
        const key = tile(Number(local));
        chunkCells.set(key, { ...(chunkCells.get(key) ?? {}), parts });
      }
      for (const [key, rawCell] of chunkCells) {
        const keys = Object.keys(rawCell);
        const order = keys.length === 0 ? [] : cellOrderByKeySet.get(keySetSignature(keys));
        if (order === undefined) return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
        const ordered: Record<string, ChunkJson> = {};
        for (const field of order) ordered[field] = rawCell[field]!;
        if (!Object.prototype.hasOwnProperty.call(cells, key)) addedNewKeys = true;
        cells[key] = ordered as unknown as MapDocumentV3CellOverride;
      }
      for (const rec of chunk.records) changedListRecords.get(rec.kind)?.push(rec);
    }
    if (Object.keys(cells).length !== authored.counts.cells) {
      return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
    }
    const sortedCells: Record<string, MapDocumentV3CellOverride> = addedNewKeys ? {} : cells;
    if (addedNewKeys) {
      for (const key of Object.keys(cells).sort((left, right) => left.localeCompare(right))) sortedCells[key] = cells[key]!;
    }
    const rootOrder = authored.keyOrders['']?.[0];
    if (rootOrder === undefined || authored.keyOrders['']!.length !== 1) {
      return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
    }
    const root: Record<string, unknown> = {};
    for (const key of rootOrder) {
      if (key === 'cells') { root[key] = sortedCells; continue; }
      const kind = (WORLD_CHUNK_DOCUMENT_LIST_RECORDS as Readonly<Record<string, string>>)[key];
      if (kind !== undefined) {
        const override = authored.fields[key];
        if (override !== undefined) { root[key] = override; continue; }
        const baseList = curDoc[key] as readonly ChunkJson[];
        const patched = changedListRecords.get(kind)!;
        if (patched.length === 0) { root[key] = baseList; continue; }
        const copy = [...baseList];
        for (const rec of patched) {
          if (rec.ordinal < 0 || rec.ordinal >= copy.length) return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
          copy[rec.ordinal] = rec.value;
        }
        root[key] = copy;
        continue;
      }
      const source = Object.prototype.hasOwnProperty.call(authored.fields, key) ? authored.fields
        : METADATA_KEYS.includes(key) ? docMeta : authored.fields;
      if (!Object.prototype.hasOwnProperty.call(source, key)) return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
      root[key] = source[key]!;
    }
    const candidate = root as unknown as MapDocumentV3;
    if (candidate.id !== revision.mapId || candidate.revision !== revision.revision
      || candidate.width !== manifest.width || candidate.height !== manifest.height) {
      return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
    }
    const prettyJson = `${JSON.stringify(candidate, null, 2)}\n`;
    if (worldChunkHash(UTF8_ENCODER.encode(prettyJson)) !== authored.documentSha256) {
      return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
    }
    if (semanticHashFromPrettyJson(prettyJson, revision.revision, candidate) !== authored.semanticHash) {
      return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
    }
    if (hashMapText(prettyJson) !== revision.contentHash) {
      return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
    }
    return candidate;
  } catch (error) {
    // Re-throw authoritative head/blob errors; fall back on any incremental mismatch.
    if (error instanceof Error && (error.message === 'chunk_history_head_mismatch' || error.message === 'chunk_document_blob_missing')) {
      throw error;
    }
    return verifiedChunkHistoryDocument(revision, manifestJson, readBlob);
  }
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
export function validatedChunkHistoryRestoreDocument<T extends string | MapDocumentV3>(
  source: T,
  validateRuntime: (document: T) => MapDocumentV3,
): MapDocumentV3 {
  validateRuntime(source); // Existing shape, content, size and authority guards must run first.
  if (typeof source !== 'string') return source;
  return normalizeMapDocumentV3(JSON.parse(source) as MapDocumentV3);
}

/** Identical restored mutation retries compare authored identities without current-content hydration. */
export function chunkHistoryRestoreRetryMatches(existingDocumentJson: string, document: MapDocumentV3): boolean {
  const existing = normalizeMapDocumentV3(JSON.parse(existingDocumentJson) as MapDocumentV3);
  return liveMapHeadSource(existing, 0).contentHash === liveMapHeadSource(document, 0).contentHash;
}

/** Restore advances only the map pin. Content-addressed blobs contain no map revision and are shared. */
export function repinChunkHistoryManifest(
  manifestJson: string,
  document: MapDocumentV3,
  nextRevision: number,
  precomputed?: { readonly contentHash: string; readonly documentSha256: string },
): string {
  const manifest: WorldChunkManifest = validateRuntimeManifest(JSON.parse(manifestJson));
  const authored = manifest.metadata['authoredDocument'] as unknown as WorldChunkAuthoredDocument;
  if (authored?.schema !== 1) throw new Error('chunk_history_document_missing');
  const next = precomputed ?? (() => {
    const head = liveMapHeadDetails(document, nextRevision, false);
    return { contentHash: head.contentHash, documentSha256: worldChunkHash(UTF8_ENCODER.encode(head.prettyJson)) };
  })();
  return canonicalChunkJson({ ...manifest, sourceRevision: nextRevision, sourceHash: next.contentHash,
    metadata: { ...manifest.metadata, authoredDocument: {
      ...authored, fields: { ...authored.fields, revision: nextRevision }, documentSha256: next.documentSha256,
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
