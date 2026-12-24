import { createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, type MapDocumentV3, type MapPrefabDocumentV2 } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import type { MapEditorController } from '../map/editor-controller.js';
import type { MapEditorModel } from '../map/model.js';
import type { MapEditorRenderer } from '../map/editor-renderer.js';
import { MapPaintSession } from './session.js';
import { mapThings } from './things.js';

const prefab = (title: string, assetName: string, layer: 'ground' | 'object', tags: readonly string[] = []): MapPrefabDocumentV2 => ({ schemaVersion: 2, kind: 'map_prefab', id: title.toLowerCase().replaceAll(/[ ,]+/gu, '-'), title, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: 'test', tags,
  collection: { id: 'test', label: 'Test', color: '#4c495e' }, behaviors: [{ kind: 'static' }], cells: [], placements: [{ id: 'visual', assetId: 1, assetName, visual: { kind: 'variant', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer, quarterTurns: 0, flipX: false }] });
const edge = prefab('Quay edge, south', 'prop_cinder_harbour_edge_south', 'ground'), chair = prefab('Chair', 'prop_cf_camp_chair', 'object');

describe('things of the map', () => {
  it('go where they belong, also when nobody has used them yet', () => {
    let mine: MapDocumentV3 = normalizeMapDocumentV3({ ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'things', title: 'Things', width: 16, height: 16 })), prefabs: [edge, chair] });
    const model = { document: () => mine, publishedDocument: () => mine, baseRevision: () => mine.revision, dirty: () => false, publishing: () => false, terrainIdentity: () => mine, conflictRevision: () => null, acceptDocument: (next: MapDocumentV3) => { mine = next; } };
    const session = new MapPaintSession(model as unknown as MapEditorModel, { liveMarkers: () => [] } as unknown as MapEditorController, { cancelTerrainStroke: () => undefined, inspectionTerrain: () => null } as unknown as MapEditorRenderer, () => undefined), at = { tileX: 4, tileY: 4 };
    expect(session.thingAt(edge, at, 'a').layer).toBe('ground'); expect(session.thingAt(chair, at, 'b').layer).toBe('objects');
  });
  it('keep a harbour set together in the palette, its lamps and walls too', () => {
    const things = mapThings({ objects: [], prefabs: [edge, prefab('Quay lamp', 'prop_cinder_harbour_lamp', 'object'), prefab('Quay wall', 'prop_cinder_harbour_wall', 'ground'), prefab('Lamp', 'prop_cf_lamp', 'object'), prefab('Jetty', 'prop_cinder_harbour_jetty_across', 'ground', ['studio.smart-family'])] });
    expect(Object.fromEntries(things.map(({ name, kind }) => [name, kind]))).toEqual({ Jetty: 'walls', Lamp: 'lights', 'Quay edge, south': 'harbour', 'Quay lamp': 'harbour', 'Quay wall': 'harbour' });
  });
});
