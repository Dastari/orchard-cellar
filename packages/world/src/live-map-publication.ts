import {
  applyMapDocumentDelta, mapDocumentSemanticHash, mapDocumentSemanticHashNormalized, parseMapDocumentDelta,
  terrainPlacementRefusal, type MapDocumentDelta, type MapDocumentV3,
} from '@orchard/sim';

// Native authored island art brings the reviewed 832×832 map to ~5.5 MB.
// Bound both the delta and reconstructed snapshot; CAS/full validation remain.
export const LIVE_MAP_MAX_DOCUMENT_CHARACTERS = 16_000_000;

/** Scope to one publication. The placement, policy and resource checks read
 * the same stored JSON. A changed row must always go back through validation. */
export function publicationHeadReader(parse: (json: string) => MapDocumentV3): (json: string) => MapDocumentV3 {
  let last: { json: string; document: MapDocumentV3 } | undefined;
  return json => {
    if (last?.json === json) return last.document;
    const document = parse(json);
    last = { json, document };
    return document;
  };
}

interface LiveMapPublicationHead {
  readonly revision: number;
  readonly clientMutationId: string;
  readonly document: MapDocumentV3;
}

export interface FastLiveMapDeltaHooks {
  readonly apply: (base: MapDocumentV3, delta: MapDocumentDelta) => { readonly document: MapDocumentV3; readonly changedCellKeys?: readonly string[] };
  readonly validateDocument: (document: MapDocumentV3, changedCellKeys?: readonly string[]) => MapDocumentV3;
}

function checkPlacement(current: LiveMapPublicationHead | null, document: MapDocumentV3): MapDocumentV3 {
  if (current !== null) {
    const refusal = terrainPlacementRefusal(current.document, document);
    if (refusal) throw new Error(`invalid_live_map_terrain:${refusal.code}:${refusal.tileX},${refusal.tileY}:L${refusal.contourLevel}`);
  }
  return document;
}

/** Pure preparation inside the reducer transaction. No writes occur until all
 * checks pass. null acknowledges an identical already-committed delta retry. */
export function prepareLiveMapPublication(
  payload: string,
  expectedRevision: number,
  clientMutationId: string,
  head: () => LiveMapPublicationHead | null,
  validate: (documentJson: string) => MapDocumentV3,
  fastDelta?: FastLiveMapDeltaHooks,
): MapDocumentV3 | null {
  if (payload.length < 2 || payload.length > LIVE_MAP_MAX_DOCUMENT_CHARACTERS) {
    throw new Error('invalid_live_map_size');
  }
  let value: unknown;
  try { value = JSON.parse(payload); } catch { throw new Error('invalid_live_map_document'); }
  if (typeof value !== 'object' || value === null || !('mapDeltaVersion' in value)) {
    const document = validate(payload);
    return checkPlacement(head(), document);
  }
  const delta = parseMapDocumentDelta(value);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/u.test(clientMutationId)) {
    throw new Error('invalid_live_map_mutation_id');
  }
  const current = head();
  if (current === null) throw new Error('live_map_delta_base_unavailable');
  if (current.clientMutationId === clientMutationId) {
    const currentHash = fastDelta !== undefined
      ? mapDocumentSemanticHashNormalized(current.document)
      : mapDocumentSemanticHash(current.document);
    if (currentHash === delta.targetHash) return null;
    throw new Error('live_map_mutation_id_reused');
  }
  if (current.revision !== expectedRevision) throw new Error('live_map_revision_conflict');
  if (fastDelta !== undefined) {
    const applied = fastDelta.apply(current.document, delta);
    const document = fastDelta.validateDocument(applied.document, applied.changedCellKeys);
    if (mapDocumentSemanticHashNormalized(document) !== delta.targetHash) throw new Error('live_map_delta_target_mismatch');
    return checkPlacement(current, document);
  }
  const documentJson = applyMapDocumentDelta(current.document, delta);
  if (documentJson.length > LIVE_MAP_MAX_DOCUMENT_CHARACTERS) throw new Error('invalid_live_map_size');
  const document = validate(documentJson);
  if (mapDocumentSemanticHash(document) !== delta.targetHash) throw new Error('live_map_delta_target_mismatch');
  return checkPlacement(current, document);
}
