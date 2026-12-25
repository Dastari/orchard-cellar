import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  activeSurvivalLandmarks, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, liveMapHeadSource, mapDocumentSemanticHash,
  parseMapDocumentV3, TOPSIDE_SPACE_ID,
} from '@orchard/sim';
import { CHUNK_MANIFEST_MAX_LENGTH } from '@orchard/sim/chunk-runtime';
import { publishLiveMapWithChunks, type LiveMapPublicationPort, type LiveMapPublicationProgress } from './publication.js';
import { predictLiveMapHead } from './publication-materialize.js';

const registry = bootstrapContentRegistry();
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
const head = liveMapHeadSource(createLiveIslandMapDocument({ landmarks }), 4);
const base = parseMapDocumentV3(head.documentJson, landmarks);
const edited = { ...base, generatedSuppressions: [...base.generatedSuppressions, 'resource-1'] };
const deltaJson = JSON.stringify(createMapDocumentDelta(base, edited));
const request = { head: { revision: 4, documentJson: head.documentJson }, deltaJson, expectedRevision: 4, clientMutationId: 'm-1', contentRows: null };

describe('Studio chunk publication (static world S7b-3)', () => {
  it('predicts the head the server commits for the edit: the next revision of the edited document', () => {
    const row = predictLiveMapHead(request, registry);
    const expected = liveMapHeadSource(edited, 5);
    expect(row).toEqual({ mapId: 'live-island', revision: 5, documentJson: expected.documentJson, contentHash: expected.contentHash });
    expect(mapDocumentSemanticHash(parseMapDocumentV3(row.documentJson, landmarks))).toBe(mapDocumentSemanticHash(edited));
    expect(() => predictLiveMapHead({ ...request, expectedRevision: 3 }, registry)).toThrow('live_map_revision_conflict');
  });

  it('carries the combat policy through an edit that does not touch it (a delta cannot drop it)', () => {
    const regions = [{ id: 'r1', spaceId: TOPSIDE_SPACE_ID, policy: 'sanctuary' as const, minX: 10, minY: 10, maxX: 20, maxY: 20 }];
    const withPolicy = liveMapHeadSource({ ...base, combatRegions: regions }, 4);
    const policyBase = parseMapDocumentV3(withPolicy.documentJson, landmarks);
    const target = { ...policyBase, generatedSuppressions: [...policyBase.generatedSuppressions, 'resource-2'] };
    const row = predictLiveMapHead({ ...request, head: { revision: 4, documentJson: withPolicy.documentJson },
      deltaJson: JSON.stringify(createMapDocumentDelta(policyBase, target)) }, registry);
    expect(parseMapDocumentV3(row.documentJson, landmarks).combatRegions).toEqual(regions);
  });

  it('mirrors the server commit it predicts (pinned source)', () => {
    const index = readFileSync(new URL('../../../world/src/index.ts', import.meta.url), 'utf8');
    const commit = index.slice(index.indexOf('function commitLiveMapSnapshot('), index.indexOf('function isAuthoredLandmarkPlaceable('));
    expect(commit).toContain('if (preserveUnspecifiedPolicy && existing !== null) document = keepUnspecifiedPolicy(document, () => readHead(existing.documentJson), work);');
    const policy = readFileSync(new URL('../../../world/src/live-map-publication.ts', import.meta.url), 'utf8');
    expect(policy).toContain('if (document.combatRegions !== undefined) return document;'); expect(policy).toContain('({ ...document, combatRegions })');
    expect(commit).toContain('const { document: canonical, documentJson, contentHash, verifyArchive } = work.once(\'head\', [document, revision], () => publicationMapHead(document, revision));');
    expect(commit).toContain('archiveLiveMapChunkRevision(ctx, history, verifyArchive, publicationBlobs, work)');
    const archive = readFileSync(new URL('../../../world/src/live-map-chunk-history.ts', import.meta.url), 'utf8');
    const head = archive.slice(archive.indexOf('export function publicationMapHead('), archive.indexOf('export function verifiedChunkHistoryDocument('));
    expect(head).toContain('const head = liveMapHeadSource(source, revision);');
    expect(head).toContain('return { ...head, verifyArchive };');
    const reducer = index.slice(index.indexOf('export const publishLiveMapWithChunks'), index.indexOf('export const adminMoveHomestead ='));
    expect(reducer).toContain('const blobs = blobsOfPublication(ctx, work);');
    expect(reducer).toContain('requireIslandHarmsNobody(ctx, before, requireServableChunkPublication(ctx, blobs), work);');
    expect(reducer).toContain('commitLiveMapSnapshot(ctx, prepared.document, input.expectedRevision, input.clientMutationId, {');
    expect(reducer).toContain('afterHead: commitChunks, publicationBlobs: blobs, readHead: prepared.readHead');
    const prepared = index.slice(index.indexOf('function preparedLiveMapPublication('), index.indexOf('export const publishLiveMapWithChunks'));
    expect(prepared).toContain('readHead = liveMapHeadReader(ctx, mapId, work)');
    expect(index.slice(index.indexOf('function liveMapHeadReader('), index.indexOf('function commitLiveMapSnapshot('))).toContain('mapId === LIVE_ISLAND_MAP_ID ? activeTopsideLandmarks(ctx) : undefined');
  });

  it('stages only the blobs the current publication lacks, once each, then commits map and chunks together', async () => {
    const blob = (hash: string) => ({ contentHash: hash, bytes: new TextEncoder().encode(hash) });
    const staged: string[] = [];
    const commit = vi.fn(async () => undefined);
    const port: LiveMapPublicationPort = {
      publishedChunks: async () => ({ revision: 7, contentHashes: new Set(['a', 'b']), assetRevision: 'art-1', blobs: async () => [new Uint8Array([7])] }),
      atlasIndex: async () => '{"assetPacks":{}}',
      assetRevisionOf: () => 'art-1',
      materialize: async (input, onPhase) => {
        expect(input.atlasIndexSource).toBe('{"assetPacks":{}}');
        // What the world shows now goes along, for the painted ground in it.
        expect(input.publishedChunks).toEqual([new Uint8Array([7])]);
        onPhase('materialising'); onPhase('verifying');
        return { row: { mapId: 'live-island', revision: 5, documentJson: '{}', contentHash: 'h' }, manifestJson: 'manifest\n', registryContentHash: 'content-1',
          blobs: [blob('a'), blob('c'), blob('b'), blob('c'), blob('d')], stalePictures: [{ squareX: 3, squareY: 4 }] };
      },
      stageBlob: async bytes => { staged.push(new TextDecoder().decode(bytes)); },
      commit,
    };
    const progress: LiveMapPublicationProgress[] = [];
    expect(await publishLiveMapWithChunks(request, port, value => progress.push(value))).toEqual({ stalePictures: [{ squareX: 3, squareY: 4 }] });
    expect(staged).toEqual(['c', 'd']);
    expect(commit).toHaveBeenCalledWith({ mapId: 'live-island', expectedRevision: 4, documentJson: deltaJson, clientMutationId: 'm-1',
      manifestJson: 'manifest\n', contentHash: 'content-1', expectedChunkRevision: 7 });
    expect(progress.map(({ phase, done }) => done === undefined ? phase : `${phase}:${done}`)).toEqual(
      ['predicting', 'materialising', 'verifying', 'uploading:0', 'uploading:1', 'uploading:2', 'committing']);
  });

  it('commits nothing when a stage fails', async () => {
    const commit = vi.fn(async () => undefined);
    await expect(publishLiveMapWithChunks(request, {
      publishedChunks: async () => ({ revision: 0, contentHashes: new Set(), assetRevision: null, blobs: async () => [] }), atlasIndex: async () => '{}', assetRevisionOf: () => 'x',
      materialize: async () => ({ row: { mapId: 'live-island', revision: 5, documentJson: '{}', contentHash: 'h' }, manifestJson: 'm', registryContentHash: 'c',
        blobs: [{ contentHash: 'x', bytes: new Uint8Array(1) }] }),
      stageBlob: async () => { throw new Error('chunk_blob_too_large'); }, commit,
    })).rejects.toThrow('chunk_blob_too_large');
    expect(commit).not.toHaveBeenCalled();
  });

  it('refuses before building when the served art is not the live publication\'s (the release lane republishes first)', async () => {
    const materialize = vi.fn();
    await expect(publishLiveMapWithChunks(request, {
      publishedChunks: async () => ({ revision: 3, contentHashes: new Set(), assetRevision: 'art-1', blobs: async () => [new Uint8Array([7])] }), atlasIndex: async () => '{}',
      assetRevisionOf: () => 'art-2', materialize, stageBlob: async () => undefined, commit: async () => undefined,
    })).rejects.toThrow('chunk_asset_revision_changed');
    expect(materialize).not.toHaveBeenCalled();
  });

  it('refuses an oversized chunk manifest (> 4 MiB) before staging any pictures or blobs', async () => {
    const stagePictures = vi.fn(async () => undefined);
    const stageBlob = vi.fn(async () => undefined);
    const commit = vi.fn(async () => undefined);
    const oversized = 'x'.repeat(CHUNK_MANIFEST_MAX_LENGTH + 1);
    await expect(publishLiveMapWithChunks({ ...request, repaint: true }, {
      publishedChunks: async () => ({ revision: 3, contentHashes: new Set(), assetRevision: 'art-1', blobs: async () => [] }),
      atlasIndex: async () => '{}', assetRevisionOf: () => 'art-1',
      materialize: async () => ({
        row: { mapId: 'live-island', revision: 5, documentJson: '{}', contentHash: 'h' },
        manifestJson: oversized, registryContentHash: 'c',
        blobs: [{ contentHash: 'b1', bytes: new Uint8Array([1]) }], images: [new Uint8Array([2])],
      }),
      stagePictures, stageBlob, commit,
    })).rejects.toThrow('chunk_manifest_too_large');
    expect(stagePictures).not.toHaveBeenCalled();
    expect(stageBlob).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    const workerSource = readFileSync(new URL('./publication-materialize.ts', import.meta.url), 'utf8');
    expect(workerSource).toContain('if (manifestJson.length > CHUNK_MANIFEST_MAX_LENGTH) throw new Error(\'chunk_manifest_too_large\');');
  });
});
