import { MAP_BIOME_IDS, type MapBiomeId } from './biomes.js';
import type { SpaceLandmarkDefinition } from './content/world-definition.js';
import { cellPartContourLevel, parseCellParts } from './map-cell-parts.js';
import { canonicalCell, mapDocumentUsesSurvivalIslandBase, type MapCellOverride } from './map-document.js';
import { mapDocumentV3Hash, normalizeMapDocumentV3, parseMapDocumentV3Value, type MapDocumentV3, type MapDocumentV3CellOverride } from './map-document-v3.js';
import { hashMapText } from './map-text-hash.js';
import { settleMapRegions, type MapRegion } from './map-regions.js';

/** Keys, never array offsets: unrelated objects/terrain are absent from uploads. */
const COLLECTIONS = [
  'cells', 'objects', 'prefabs', 'landmarks', 'layers', 'anchors', 'scenery',
  'transitions', 'stairRuns', 'combatRegions', 'generatedSuppressions', 'resourcePlacements', 'entityStates', 'regions',
] as const;
type Collection = typeof COLLECTIONS[number];
const METADATA = [
  'title', 'width', 'height', 'tileSize', 'themeId', 'baseElevation', 'baseSurface',
  'defaultCliffFamily', 'defaultSurfaceFamily', 'baseBiome', 'provenance',
] as const;
type Metadata = typeof METADATA[number];

export interface MapDocumentDelta {
  readonly mapDeltaVersion: 1;
  readonly baseHash: string;
  readonly targetHash: string;
  readonly metadata?: Partial<Record<Metadata, unknown>>;
  readonly collections?: Partial<Record<Collection, Readonly<Record<string, unknown>>>>;
}

export function mapDocumentSemanticHash(document: MapDocumentV3): string {
  // The parser hydrates landmark roles from its current content registry. Studio
  // and authority may have different bundled catalogs; those derived roles must
  // not make an otherwise identical base/target fail the publication receipt.
  // Full document validation still assigns the authority's current roles.
  return mapDocumentV3Hash({ ...document, revision: 0, landmarks: document.landmarks.map(landmark => {
    const authored = { ...landmark };
    delete authored.role;
    return authored;
  }) });
}

/** Semantic hash for an already-normalized `MapDocumentV3` (just returned by
 * `parseMapDocumentV3` or `normalizeMapDocumentV3` without mutation): stripping
 * `role` preserves landmark sort order and setting `revision: 0` changes no
 * collections, so a second whole-island normalization is unnecessary. */
export function mapDocumentSemanticHashNormalized(document: MapDocumentV3): string {
  let hasRole = false;
  for (let i = 0; i < document.landmarks.length; i += 1) {
    if (document.landmarks[i]!.role !== undefined) { hasRole = true; break; }
  }
  const landmarks = hasRole
    ? document.landmarks.map(landmark => {
      if (landmark.role === undefined) return landmark;
      const authored = { ...landmark };
      delete authored.role;
      return authored;
    })
    : document.landmarks;
  return hashMapText(`${JSON.stringify({ ...document, revision: 0, landmarks }, null, 2)}\n`);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectionKey(collection: Collection, value: unknown): string {
  if (collection === 'generatedSuppressions' && typeof value === 'string') return value;
  if (!record(value)) throw new Error('invalid_live_map_delta_entry');
  // These terrain primitives have no persistent ID; their canonical value is
  // their identity. Changing one removes the old primitive and inserts the new.
  if (collection === 'transitions' || collection === 'stairRuns') {
    return JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))));
  }
  if (typeof value['id'] !== 'string') throw new Error('invalid_live_map_delta_entry');
  return value['id'];
}

function entries(document: MapDocumentV3, collection: Collection): Map<string, unknown> {
  if (collection === 'cells') return new Map(Object.entries(document.cells));
  const values = document[collection] ?? [];
  const result = new Map(values.map(value => [collectionKey(collection, value), value]));
  if (result.size !== values.length) throw new Error('duplicate_live_map_delta_key');
  return result;
}

/** Diff final state, so undo, restored drafts and generated neighbors need no
 * command replay or extra persisted base snapshot. */
export function createMapDocumentDelta(base: MapDocumentV3, target: MapDocumentV3): MapDocumentDelta {
  if (base.id !== target.id || base.schemaVersion !== target.schemaVersion) {
    throw new Error('live_map_delta_identity_mismatch');
  }
  base = normalizeMapDocumentV3(base);
  target = normalizeMapDocumentV3(target);
  // Like snapshot publication, omission must never accidentally clear an
  // existing authority policy. An intentional clear uses an explicit [].
  if (base.combatRegions !== undefined && target.combatRegions === undefined) {
    throw new Error('live_map_delta_policy_requires_explicit_empty_array');
  }
  const metadata = Object.fromEntries(METADATA.flatMap(key => (
    JSON.stringify(base[key]) === JSON.stringify(target[key]) ? [] : [[key, target[key] ?? null]]
  )));
  const collections: Partial<Record<Collection, Record<string, unknown>>> = {};
  for (const collection of COLLECTIONS) {
    const previous = entries(base, collection);
    const next = entries(target, collection);
    const changed = Object.fromEntries([
      ...[...previous.keys()].filter(key => !next.has(key)).map(key => [key, null]),
      ...[...next].filter(([key, value]) => JSON.stringify(previous.get(key)) !== JSON.stringify(value)),
    ]);
    if (Object.keys(changed).length > 0
      || (collection === 'combatRegions' && base.combatRegions === undefined && target.combatRegions !== undefined)) {
      collections[collection] = changed;
    }
  }
  return {
    mapDeltaVersion: 1,
    baseHash: mapDocumentSemanticHash(base), targetHash: mapDocumentSemanticHash(target),
    ...(Object.keys(metadata).length === 0 ? {} : { metadata }),
    ...(Object.keys(collections).length === 0 ? {} : { collections }),
  };
}

/** Envelope validation precedes any reconstruction. Full document/terrain and
 * target-hash validation remains mandatory at the authority boundary. */
export function parseMapDocumentDelta(value: unknown): MapDocumentDelta {
  if (!record(value) || value['mapDeltaVersion'] !== 1
    || Object.keys(value).some(key => !['mapDeltaVersion', 'baseHash', 'targetHash', 'metadata', 'collections'].includes(key))
    || typeof value['baseHash'] !== 'string' || !/^[0-9a-f]{8}$/u.test(value['baseHash'])
    || typeof value['targetHash'] !== 'string' || !/^[0-9a-f]{8}$/u.test(value['targetHash'])) {
    throw new Error('invalid_live_map_delta');
  }
  const metadata = value['metadata'];
  if (metadata !== undefined && (!record(metadata)
    || Object.keys(metadata).some(key => !METADATA.includes(key as Metadata)))) {
    throw new Error('invalid_live_map_delta_metadata');
  }
  const collections = value['collections'];
  if (collections !== undefined) {
    if (!record(collections)) throw new Error('invalid_live_map_delta_collection');
    for (const [name, changes] of Object.entries(collections)) {
      if (!COLLECTIONS.includes(name as Collection) || !record(changes)) {
        throw new Error('invalid_live_map_delta_collection');
      }
      for (const [key, entry] of Object.entries(changes)) {
        if (key.length === 0 || key.length > 512 || ['__proto__', 'prototype', 'constructor'].includes(key)) {
          throw new Error('invalid_live_map_delta_key');
        }
        if (name === 'cells') {
          if (!/^(0|[1-9]\d*),(0|[1-9]\d*)$/u.test(key) || (entry !== null && !record(entry))) {
            throw new Error('invalid_live_map_delta_cell');
          }
        } else if (entry !== null && collectionKey(name as Collection, entry) !== key) {
          throw new Error('live_map_delta_key_mismatch');
        }
      }
    }
  }
  return value as unknown as MapDocumentDelta;
}

/** Returns JSON for the normal document parser, never a trusted typed document. */
export function applyMapDocumentDelta(base: MapDocumentV3, delta: MapDocumentDelta): string {
  delta = parseMapDocumentDelta(delta);
  if (mapDocumentSemanticHash(base) !== delta.baseHash) throw new Error('live_map_delta_base_mismatch');
  const result: Record<string, unknown> = { ...base, ...delta.metadata };
  for (const [name, changes] of Object.entries(delta.collections ?? {})) {
    const collection = name as Collection;
    const values = entries(base, collection);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) {
        if (!values.delete(key)) throw new Error('live_map_delta_missing_key');
      } else values.set(key, value);
    }
    result[collection] = collection === 'cells' ? Object.fromEntries(values) : [...values.values()];
  }
  return JSON.stringify(result);
}

function validateAndCanonicalizeDeltaCell(
  value: Record<string, unknown>,
  generated: boolean,
  baseBiome: MapBiomeId,
): MapDocumentV3CellOverride | null {
  if ('parts' in value && value['parts'] !== undefined) {
    const parts = parseCellParts(value['parts']);
    if (parts === null) throw new Error('Map cell parts are invalid');
    if (value['terrainOverride'] !== undefined && parts.some(({ slot }) => cellPartContourLevel(slot) !== null)) {
      throw new Error('Map cell has both a terrain override and a contour part');
    }
  }
  const biome = value['biome'];
  if (biome !== undefined && !MAP_BIOME_IDS.includes(biome as MapBiomeId)) {
    throw new TypeError('Map V3 biome override is invalid');
  }
  const cell: MapCellOverride & { biome?: MapBiomeId } = canonicalCell(value as MapCellOverride);
  if (biome !== undefined && (generated || biome !== baseBiome)) {
    cell.biome = biome as MapBiomeId;
  } else if (Object.keys(cell).length === 0) {
    return null;
  }
  return cell;
}

/**
 * Applies a parsed delta onto an already-parsed, normalized `base` document
 * without serializing and re-parsing the entire 10 MB island.
 * - Cell-only deltas validate and canonicalize every changed cell directly and
 *   preserve untouched cell references (`changedCellKeys` returned so callers
 *   can scope shape validation to modified cells).
 * - Any metadata or non-cell collection change runs full `parseMapDocumentV3Value`
 *   in memory (still skipping the 10 MB `JSON.stringify` + `JSON.parse` round-trip).
 */
export function applyMapDocumentDeltaToNormalized(
  base: MapDocumentV3,
  delta: MapDocumentDelta,
  authoredLandmarks?: readonly SpaceLandmarkDefinition[],
): { readonly document: MapDocumentV3; readonly changedCellKeys?: readonly string[] } {
  delta = parseMapDocumentDelta(delta);
  if (mapDocumentSemanticHashNormalized(base) !== delta.baseHash) throw new Error('live_map_delta_base_mismatch');
  const collectionNames = Object.keys(delta.collections ?? {});
  const cellOnly = (delta.metadata === undefined || Object.keys(delta.metadata).length === 0)
    && collectionNames.every(name => name === 'cells');
  if (cellOnly) {
    const changes = delta.collections?.cells;
    if (changes === undefined || Object.keys(changes).length === 0) {
      return { document: base, changedCellKeys: [] };
    }
    const generated = mapDocumentUsesSurvivalIslandBase(base);
    const cells: Record<string, MapDocumentV3CellOverride> = { ...base.cells };
    const changedCellKeys: string[] = [];
    let addedNewKey = false;
    for (const [key, raw] of Object.entries(changes)) {
      const existed = Object.prototype.hasOwnProperty.call(cells, key);
      if (raw === null) {
        if (!existed) throw new Error('live_map_delta_missing_key');
        delete cells[key];
      } else {
        const canonical = validateAndCanonicalizeDeltaCell(raw as Record<string, unknown>, generated, base.baseBiome);
        if (canonical === null) {
          if (existed) delete cells[key];
        } else {
          if (!existed) addedNewKey = true;
          cells[key] = canonical;
          changedCellKeys.push(key);
        }
      }
    }
    if (addedNewKey) {
      const sorted: Record<string, MapDocumentV3CellOverride> = {};
      for (const key of Object.keys(cells).sort((left, right) => left.localeCompare(right))) {
        sorted[key] = cells[key]!;
      }
      return { document: { ...base, cells: sorted }, changedCellKeys };
    }
    return { document: { ...base, cells }, changedCellKeys };
  }
  const result: Record<string, unknown> = { ...base, ...delta.metadata };
  for (const [name, changes] of Object.entries(delta.collections ?? {})) {
    const collection = name as Collection;
    if (collection === 'cells') {
      const cells: Record<string, unknown> = { ...base.cells };
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) {
          if (!Object.prototype.hasOwnProperty.call(cells, key)) throw new Error('live_map_delta_missing_key');
          delete cells[key];
        } else {
          cells[key] = value;
        }
      }
      result['cells'] = cells;
      continue;
    }
    const values = entries(base, collection);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) {
        if (!values.delete(key)) throw new Error('live_map_delta_missing_key');
      } else values.set(key, value);
    }
    result[collection] = [...values.values()];
  }
  return { document: parseMapDocumentV3Value(result, authoredLandmarks) };
}

export interface MergedMapDocument {
  readonly document: MapDocumentV3;
  /** Things that both sides changed, each in another way. Mine is what the merged map carries. */
  readonly clashes: readonly { readonly collection: string; readonly key: string }[];
}
/** My changes to `base`, put on top of what somebody else has made of it meanwhile (`theirs`). */
export function mergeMapDocuments(base: MapDocumentV3, mine: MapDocumentV3, theirs: MapDocumentV3): MergedMapDocument {
  const { metadata, collections } = createMapDocumentDelta(base, mine), clashes: { collection: string; key: string }[] = [];
  const same = (one: unknown, two: unknown): boolean => JSON.stringify(one) === JSON.stringify(two);
  base = normalizeMapDocumentV3(base); theirs = normalizeMapDocumentV3(theirs);
  const result: Record<string, unknown> = { ...theirs };
  for (const [key, value] of Object.entries(metadata ?? {})) {
    const name = key as Metadata; if (!same(base[name], theirs[name]) && !same(value, theirs[name] ?? null)) clashes.push({ collection: 'map', key });
    result[key] = value ?? undefined;
  }
  for (const [name, changes] of Object.entries(collections ?? {})) {
    const collection = name as Collection, before = entries(base, collection), now = entries(theirs, collection);
    for (const [key, value] of Object.entries(changes)) {
      if (!same(before.get(key), now.get(key)) && !same(value, now.get(key) ?? null)) clashes.push({ collection, key });
      if (value === null) now.delete(key); else now.set(key, value);
    }
    result[collection] = collection === 'cells' ? Object.fromEntries(now) : [...now.values()];
  }
  // Two people may have painted the same tiles for two different regions: mine keep them.
  if (collections?.regions !== undefined) {
    const merged = result['regions'] as readonly MapRegion[], before = entries(base, 'regions'), now = entries(theirs, 'regions');
    const settled = settleMapRegions(merged, new Set(Object.keys(collections.regions)));
    for (const region of merged) {
      const kept = settled.find(({ id }) => id === region.id);
      const lost = kept === undefined || !same(kept.rows, region.rows) || kept.parentId !== region.parentId;
      if (lost && !same(before.get(region.id), now.get(region.id)) && !clashes.some(clash => clash.collection === 'regions' && clash.key === region.id)) {
        clashes.push({ collection: 'regions', key: region.id });
      }
    }
    result['regions'] = settled;
  }
  return { document: normalizeMapDocumentV3({ ...result, revision: theirs.revision + 1 } as unknown as MapDocumentV3), clashes };
}
