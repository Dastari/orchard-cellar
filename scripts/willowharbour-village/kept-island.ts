import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createEmptyMapDocument, migrateMapDocumentV2, normalizeMapDocumentV3, objectBounds, type MapDocumentV3, type MapPrefabDocumentV2 } from '../../packages/sim/src/index.js';

/** Some prefabs stand only in the world's map: older pieces, whose name is in their id. Whatever has feet by now is solid. */
function older(id: string): MapPrefabDocumentV2 {
  const name = id.replace(/^hearth-village-/u, 'building-cf-hearth-').replace(/^(?:manual-)?hearth-|^willow-industry-/u, '').replace(/-[0-9a-f]{8}$/u, '').replaceAll('-', '_');
  return {
    schemaVersion: 2, kind: 'map_prefab', id, title: name, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: 'art', tags: [], collection: { id: 'village', label: 'Village', color: '#d8b38a' }, behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId: 1, assetName: name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
    cells: (objectBounds(name)?.feet.length ?? 0) === 0 ? [] : [{ id: 'foot', tileX: 0, tileY: 0, elevation: 0, collisionMask: 65535 }],
  };
}
/** The island as it is kept beside its tools, alone in the sea. Feet come from today's `object-bounds.json`. */
export function keptIsland(): MapDocumentV3 {
  const { cells, prefabs, objects, transitions } = JSON.parse(gunzipSync(readFileSync(new URL('./island.json.gz', import.meta.url))).toString()) as Pick<MapDocumentV3, 'cells' | 'prefabs' | 'objects' | 'transitions'>;
  const here = new Set(prefabs.map(({ id }) => id)), absent = [...new Set(objects.map(({ prefabId }) => prefabId))].filter(id => !here.has(id));
  return normalizeMapDocumentV3({ ...migrateMapDocumentV2(createEmptyMapDocument({ id: 'kept-island', title: 'Kept island', width: 480, height: 480 })), cells, prefabs: [...prefabs, ...absent.map(older)], objects, transitions });
}
