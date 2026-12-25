/**
 * The heavy half of a Studio chunk publication (static world S7b-3): predict the head the server
 * commits and materialise and verify its chunks. Runs in `publication.worker.ts`; kept out of the
 * main Studio bundle.
 */
import {
  activeSurvivalLandmarks, bootstrapContentRegistry, buildContentRegistry, defaultBiomeForSurface, liveMapHeadSource,
  mapDocumentUsesSurvivalIslandBase, parseMapDocumentV3, SURVIVAL_BIOMES, SURVIVAL_WORLD_SEED, SURVIVAL_WORLD_VERSION,
  survivalBiomeAt, TOPSIDE_SPACE_ID,
  type CellPart, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3, type MapSurfaceKind, type SurvivalBiome,
} from '@orchard/sim';
import { CHUNK_MANIFEST_MAX_LENGTH } from '@orchard/sim/chunk-runtime';
import { canonicalChunkJson, decodeWorldChunk, worldChunkHash } from '@orchard/sim/world-chunk';
import { liveIslandTerrain, type LiveMapDocumentRow } from '@orchard/engine/live-map-runtime';
import { terrainForWorld } from '@orchard/engine/terrain';
import { prepareLiveMapPublication } from '../../../world/src/live-map-publication.js';
import type { GroundTerrain } from '@orchard/engine/map-painting/ground-pictures';
import { assertLooksWanted } from '@orchard/engine/map-painting/land-tiles';
import { keepWoodPictures, type WoodTerrain } from '@orchard/engine/map-painting/wood-pictures';
import { terrainPictureRecord } from '@orchard/sim/terrain-pictures';
import { currentRepaintBase, repaint } from './repaint.js';
import { mapPicturesIn, withMapPictures } from './map-pictures.js';
import { assertMapRecordsReach, captureWorldChunkSnapshot, materializeWorldChunks, verifyWorldChunkParity } from './materialize.js';
import {
  LIVE_ISLAND_PUBLICATION_MAP_ID, type LiveMapPublicationInput, type LiveMapPublicationPhase, type MaterializedLiveMapPublication,
} from './publication.js';

export function publicationRegistry(contentRows: readonly ContentDefinitionRow[] | null): ContentRegistry {
  if (contentRows === null) return bootstrapContentRegistry();
  const built = buildContentRegistry([...contentRows]);
  if (!built.report.valid) throw new Error('live_content_registry_invalid');
  return built.registry;
}

const BIOME_INDEX = new Map<string, number>(SURVIVAL_BIOMES.map((biome, index) => [biome, index]));

function survivalSurfaceForBiome(biome: SurvivalBiome): MapSurfaceKind {
  if (biome === 'water' || biome === 'freshwater' || biome === 'waterfall' || biome === 'oasis_water') return 'water';
  if (biome === 'beach' || biome === 'desert_shore' || biome === 'black_beach') return 'sand';
  if (biome === 'highland' || biome === 'ridge' || biome === 'desert_ridge' || biome === 'coastal_cliff') return 'stone';
  if (biome === 'dirt_terrace' || biome === 'dirt_ridge') return 'dirt';
  return 'grass';
}

/** Fast terrain projection with exact `biomes`, `elevations` and `cellParts` for fail-fast picture/look checks
 * before compiling collisions or painting squares. */
export function terrainForPictureChecks(document: MapDocumentV3): GroundTerrain & WoodTerrain {
  const { width, height } = document;
  const length = width * height;
  const generatedIsland = mapDocumentUsesSurvivalIslandBase(document);
  const seed = document.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED;
  const generatorVersion = document.provenance.generatorVersion ?? SURVIVAL_WORLD_VERSION;
  let biomes: Uint8Array;
  let elevations: Int16Array;
  if (generatedIsland) {
    const generated = terrainForWorld(seed, generatorVersion);
    biomes = generated.biomes.slice();
    elevations = generated.elevations.slice();
  } else {
    biomes = new Uint8Array(length).fill(BIOME_INDEX.get(document.baseBiome) ?? 0);
    elevations = new Int16Array(length).fill(document.baseElevation);
  }
  let cellParts: Map<number, readonly CellPart[]> | undefined;
  for (const [key, cell] of Object.entries(document.cells)) {
    const sep = key.indexOf(',');
    if (sep <= 0) continue;
    const tileX = Number(key.slice(0, sep));
    const tileY = Number(key.slice(sep + 1));
    if (!Number.isInteger(tileX) || !Number.isInteger(tileY) || tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) continue;
    const index = tileY * width + tileX;
    if (cell.elevation !== undefined) elevations[index] = cell.elevation;
    if (cell.biome !== undefined) {
      biomes[index] = BIOME_INDEX.get(cell.biome) ?? 0;
    } else if (cell.surface !== undefined || cell.feature !== undefined) {
      const surface = cell.feature === 'river' ? 'water'
        : cell.feature === 'path' ? 'dirt'
          : cell.surface ?? (generatedIsland ? survivalSurfaceForBiome(survivalBiomeAt(seed, tileX, tileY)) : document.baseSurface);
      biomes[index] = BIOME_INDEX.get(defaultBiomeForSurface(surface)) ?? 0;
    }
    if (cell.parts !== undefined && cell.parts.length > 0) {
      cellParts ??= new Map();
      cellParts.set(index, cell.parts);
    }
  }
  return { width, height, biomes, elevations, dirtTerraces: new Uint8Array(0), ...(cellParts === undefined ? {} : { cellParts }) };
}

function predictLiveMapHeadDocuments(
  input: Pick<LiveMapPublicationInput, 'head' | 'deltaJson' | 'expectedRevision' | 'clientMutationId'>,
  registry: ContentRegistry,
): { readonly previous: MapDocumentV3; readonly document: MapDocumentV3; readonly row: LiveMapDocumentRow } {
  if (input.head.revision !== input.expectedRevision) throw new Error('live_map_revision_conflict');
  const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
  const previous = parseMapDocumentV3(input.head.documentJson, landmarks);
  let document: MapDocumentV3 | null = prepareLiveMapPublication(input.deltaJson, input.expectedRevision, input.clientMutationId,
    () => ({ revision: input.head.revision, clientMutationId: '', document: previous }),
    json => parseMapDocumentV3(json, landmarks));
  if (document === null) throw new Error('live_map_publication_unchanged');
  if (document.id !== LIVE_ISLAND_PUBLICATION_MAP_ID) throw new Error('live_map_id_mismatch');
  if (document.combatRegions === undefined && previous.combatRegions !== undefined) document = { ...document, combatRegions: previous.combatRegions };
  const head = liveMapHeadSource(document, input.expectedRevision + 1);
  return {
    previous,
    document: head.document,
    row: { mapId: LIVE_ISLAND_PUBLICATION_MAP_ID, revision: input.expectedRevision + 1, documentJson: head.documentJson, contentHash: head.contentHash },
  };
}

/**
 * The head `publishLiveMapWithChunks` commits for this edit, derived exactly as the server derives it:
 * `prepareLiveMapPublication` over the head parsed with the active topside landmarks, the previous
 * combat policy kept when the edit leaves it unspecified (`commitLiveMapSnapshot`), then
 * `liveMapHeadSource` at the next revision.
 */
export function predictLiveMapHead(input: Pick<LiveMapPublicationInput, 'head' | 'deltaJson' | 'expectedRevision' | 'clientMutationId'>,
  registry: ContentRegistry): LiveMapDocumentRow {
  return predictLiveMapHeadDocuments(input, registry).row;
}

export interface MaterializeLiveMapPublicationOptions {
  /** Derive the repaint base from `input.head` lazily after fail-fast checks pass. */
  readonly repaintBaseFromHead?: boolean;
}

/**
 * Materialise and verify the chunk publication for this edit: one materialisation (with the S7a
 * authored-document extension, so Studio can read the map back from the chunks) and one full
 * parity check against the server reference. Throws rather than return an unverified publication.
 */
export function materializeLiveMapPublication(input: LiveMapPublicationInput,
  onPhase: (phase: LiveMapPublicationPhase) => void = () => undefined,
  options: MaterializeLiveMapPublicationOptions = {}): MaterializedLiveMapPublication {
  onPhase('predicting');
  const registry = publicationRegistry(input.contentRows);
  const { previous: previousDocument, document: nextDocument, row } = predictLiveMapHeadDocuments(input, registry);
  assertMapRecordsReach(row, registry);
  const atlasIndex = JSON.parse(input.atlasIndexSource) as { readonly assetPacks?: Readonly<Record<string, unknown>> };
  const atlasPackIdsForAssets = (assetIds: readonly string[]): readonly string[] => assetIds.map(id => {
    const pack = atlasIndex.assetPacks?.[id];
    if (typeof pack !== 'string') throw new Error(`Atlas index has no pack for ${id}`);
    return pack;
  });
  const assetRevision = worldChunkHash(new TextEncoder().encode(input.atlasIndexSource));
  const previous = [...mapPicturesIn((input.publishedChunks ?? []).map(bytes => decodeWorldChunk(bytes))), ...input.painted ?? []];
  // Fail fast: every refusal that needs no painting or full collision compilation runs first.
  const nextCheckTerrain = terrainForPictureChecks(nextDocument);
  let baseCheckTerrainCache: (GroundTerrain & WoodTerrain) | undefined;
  const baseCheckTerrain = () => (baseCheckTerrainCache ??= terrainForPictureChecks(previousDocument));
  assertLooksWanted(baseCheckTerrain, nextCheckTerrain, [], input.newLooks);
  if (input.repaint) {
    keepWoodPictures(nextCheckTerrain, previous, options.repaintBaseFromHead ? baseCheckTerrain() : currentRepaintBase());
  }
  onPhase('materialising');
  const raw = captureWorldChunkSnapshot(row, registry);
  const lives: LiveMapDocumentRow = { mapId: LIVE_ISLAND_PUBLICATION_MAP_ID, revision: input.head.revision, documentJson: input.head.documentJson, contentHash: worldChunkHash(new TextEncoder().encode(input.head.documentJson)) };
  const wanted = (stale: Parameters<typeof assertLooksWanted>[2]): void => { assertLooksWanted(() => liveIslandTerrain(lives, registry), raw.terrain, stale, input.newLooks); };
  let repaintBase = currentRepaintBase();
  if (input.repaint) {
    if (options.repaintBaseFromHead) {
      const base = liveIslandTerrain(lives, registry);
      if (!base) throw new Error('terrain_picture_base_missing');
      repaintBase = base;
    }
    onPhase('painting');
  }
  const painted = input.repaint ? repaint(raw.terrain, previous, repaintBase) : null;
  const { snapshot, fit } = painted
    ? { snapshot: { ...raw, records: [...raw.records, ...painted.pictures.map(terrainPictureRecord)] }, fit: { stale: [] } }
    : withMapPictures(raw, previous);
  if (!input.repaint) wanted(fit.stale);
  const result = materializeWorldChunks(snapshot, row, registry, { atlasPackIdsForAssets, assetRevision, includeAuthoredDocument: true });
  onPhase('verifying');
  verifyWorldChunkParity(snapshot, result);
  const manifestJson = canonicalChunkJson(result.manifest) + '\n';
  if (manifestJson.length > CHUNK_MANIFEST_MAX_LENGTH) throw new Error('chunk_manifest_too_large');
  return {
    row,
    manifestJson,
    registryContentHash: registry.contentHash,
    blobs: result.blobs.map((bytes, index) => ({ contentHash: result.manifest.chunks[index]!.contentHash, bytes })),
    stalePictures: fit.stale,
    ...(painted && { images: painted.images }),
  };
}

