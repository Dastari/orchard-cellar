import { afterEach, expect, it, vi } from 'vitest';
import { activeSurvivalLandmarks, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, liveMapHeadSource, parseMapDocumentV3, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { liveIslandTerrain } from '@orchard/engine/live-map-runtime';
import type { LiveMapPublicationPhase } from './publication.js';
import * as repainting from './repaint.js';
import { materializeLiveMapPublication } from './publication-materialize.js';

afterEach(() => { repainting.setRepaintBase(undefined); vi.restoreAllMocks(); });

it('refuses a changed forest before it lays out or paints the island (BUG-228)', () => {
  const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), head = liveMapHeadSource(createLiveIslandMapDocument({ landmarks }), 2);
  const base = parseMapDocumentV3(head.documentJson, landmarks), forest = Object.fromEntries([0, 1, 2, 3].flatMap(x => [0, 1, 2, 3].map(y => [`${400 + x},${400 + y}`, { parts: [{ slot: 'forest', family: 'oak' }] }])));
  repainting.setRepaintBase(liveIslandTerrain({ mapId: 'live-island', revision: 2, documentJson: head.documentJson, contentHash: head.contentHash }, registry)!);
  const phases: LiveMapPublicationPhase[] = [], paint = vi.spyOn(repainting, 'repaint');
  expect(() => materializeLiveMapPublication({ head: { revision: 2, documentJson: head.documentJson }, deltaJson: JSON.stringify(createMapDocumentDelta(base, { ...base, cells: { ...base.cells, ...forest } as never })),
    expectedRevision: 2, clientMutationId: 'm-1', contentRows: null, atlasIndexSource: '{"assetPacks":{}}', repaint: true }, phase => phases.push(phase))).toThrow(/terrain_picture_missing_wood:\d+,\d+/u);
  expect(phases).toEqual(['predicting']); expect(paint).not.toHaveBeenCalled();
}, 60_000);
