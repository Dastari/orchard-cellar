import { describe, expect, it } from 'vitest';
import {
  activeSurvivalLandmarks, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, generateSurvivalProceduralDecorations, liveMapHeadSource, parseMapDocumentV3,
  TOPSIDE_SPACE_ID,
} from '@orchard/sim';
import { terrainPictureRecord } from '@orchard/sim/terrain-pictures';
import { decodeWorldChunk, encodeWorldChunk } from '@orchard/sim/world-chunk';
import { validateRuntimeManifest, verifyRuntimeChunk } from '@orchard/sim/chunk-runtime';
import { manifestCarriesAuthoredDocument } from '@orchard/sim/world-chunk-document';
import { checkedChunk } from '../../../world/src/content/checked-chunks.js';
import { validateShadowBlob, validateShadowPublication } from '../../../world/src/content/chunk-shadow-runtime.js';
import type { LiveMapPublicationPhase } from './publication.js';
import { materializeLiveMapPublication } from './publication-materialize.js';
import { groundPicture, groundSquares } from '@orchard/engine/map-painting/ground-pictures';
import { mapPicturesIn } from './map-pictures.js';
import { captureWorldChunkSnapshot, materializeWorldChunks } from './materialize.js';
import { loadChunkMapHead } from './map-head.js';
import { paintedSquares } from './painted-parts.js';

/** Nightly (whole island, tens of seconds): what Studio publishes is what the atomic reducer accepts. */
describe('Studio chunk publication materialisation (static world S7b-3)', () => {
  it('pins the manifest to the predicted head, carries the authored document, passes the reducer checks and reads back', async () => {
    const registry = bootstrapContentRegistry();
    const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
    const head = liveMapHeadSource(createLiveIslandMapDocument({ landmarks }), 2);
    const base = parseMapDocumentV3(head.documentJson, landmarks);
    const edited = { ...base, generatedSuppressions: [...base.generatedSuppressions, 'resource-1'] };
    // Every asset the island's chunks reference, in one pack (the served index is generated, not in the checkout).
    const assetIds = new Set<string>();
    const recordRow = { mapId: 'live-island', revision: 2, documentJson: head.documentJson, contentHash: head.contentHash };
    const before = captureWorldChunkSnapshot(recordRow, registry), shown = materializeWorldChunks(before, recordRow, registry,
      { atlasPackIdsForAssets: ids => (ids.forEach(id => assetIds.add(id)), []) });
    // The world shows painted ground on four squares; the edit is a stone, so the ground below stays as it is.
    const squares = groundSquares(before.terrain), chunkOf = ({ squareX, squareY }: { readonly squareX: number; readonly squareY: number }): string => `${squareX >> 2},${squareY >> 2}`;
    const home = squares.map(chunkOf).find((name, _, all) => all.filter(other => other === name).length >= 4)!;
    const pictures = squares.filter(square => chunkOf(square) === home).slice(0, 4).map(square => groundPicture(square, { pieces: [{ layer: 'ground', level: 0, x: 0, y: 0, w: 16, h: 16, sheetX: 0, sheetY: 0, solid: true }] },
      { hash: 'a'.repeat(64), byteLength: 9, width: 512, height: 512 }));
    const publishedChunks = [encodeWorldChunk({ ...decodeWorldChunk(shown.blobs[shown.manifest.chunks.findIndex(({ cx, cy }) => `${cx},${cy}` === home)]!), records: pictures.map(terrainPictureRecord) })];
    const atlasIndexSource = JSON.stringify({ assetPacks: Object.fromEntries([...assetIds].map(id => [id, 'pack-all'])) });
    const phases: LiveMapPublicationPhase[] = [];
    const publication = materializeLiveMapPublication({
      head: { revision: 2, documentJson: head.documentJson }, deltaJson: JSON.stringify(createMapDocumentDelta(base, edited)),
      expectedRevision: 2, clientMutationId: 'm-1', contentRows: null, atlasIndexSource, publishedChunks,
    }, phase => phases.push(phase));
    expect(phases).toEqual(['predicting', 'materialising', 'verifying']);
    const expected = liveMapHeadSource(edited, 3);
    expect(publication.row).toMatchObject({ revision: 3, contentHash: expected.contentHash });
    const manifest = validateRuntimeManifest(JSON.parse(publication.manifestJson));
    expect([manifest.sourceRevision, manifest.sourceHash]).toEqual([3, expected.contentHash]);
    expect(manifestCarriesAuthoredDocument(manifest)).toBe(true);
    const blobs = new Map(publication.blobs.map(blob => [blob.contentHash, blob.bytes]));
    const chunks = manifest.chunks.map(chunk => verifyRuntimeChunk(blobs.get(chunk.contentHash)!, manifest, chunk.cx, chunk.cy));
    expect(mapPicturesIn(chunks).map(({ key }) => key).sort()).toEqual(pictures.map(({ key }) => key).sort());
    expect(publication.stalePictures).toHaveLength(squares.length - 4);
    // S7b-4: Studio reads the published map back from exactly these chunks.
    const readBack = await loadChunkMapHead('live-island', publication.manifestJson, async entry => blobs.get(entry.contentHash)!);
    const { painted, plants, forest, ...map } = readBack;
    expect(map).toEqual({ mapId: 'live-island', revision: 3, contentHash: expected.contentHash, documentJson: publication.row.documentJson });
    expect(painted).toEqual(paintedSquares(pictures)); expect(forest).toEqual([]);
    // The plants of the island come with the map, each once and as it grew.
    const grown = generateSurvivalProceduralDecorations(undefined, registry);
    expect(new Map(plants.map(({ id, kind, tileX, tileY }) => [id, `${kind}@${tileX},${tileY}`]))).toEqual(new Map(grown.map(({ id, kind, tileX, tileY }) => [id, `${kind}@${tileX},${tileY}`]))); expect(plants).toHaveLength(grown.length);
    expect(() => validateShadowPublication({ manifestJson: publication.manifestJson, contentHash: publication.registryContentHash, expectedRevision: 0 },
      { mapRevision: 3, mapHash: expected.contentHash, contentHash: registry.contentHash, shadowRevision: 0 }, hash => { const bytes = blobs.get(hash); return bytes && checkedChunk(validateShadowBlob(bytes), bytes.length); })).not.toThrow();
  }, 300_000);
});
