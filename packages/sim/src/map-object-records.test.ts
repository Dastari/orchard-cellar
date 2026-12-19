import { expect, it } from 'vitest';
import { mapObjectPrefab } from './map-object-records.js';
import { createMapPrefabDocument } from './map-prefab.js';
import type { MapObjectInstance } from './map-document-v3.js';

it('resolves exact prefab revisions in document order and isolates replacement catalogs', () => {
  const first = createMapPrefabDocument({ id: 'gate', title: 'Gate' });
  const second = { ...first, revision: first.revision + 1 };
  const replacement = { ...second, title: 'New gate' };
  const object: MapObjectInstance = {
    id: 'door', prefabId: first.id, prefabRevision: second.revision, tileX: 0, tileY: 0,
    elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true,
  };
  const prefabs = [first, second, replacement];
  expect(mapObjectPrefab({ prefabs }, object)).toBe(second);
  expect(mapObjectPrefab({ prefabs }, { ...object, prefabRevision: first.revision })).toBe(first);
  expect(mapObjectPrefab({ prefabs }, { ...object, prefabRevision: 999 })).toBeNull();
  expect(mapObjectPrefab({ prefabs }, { ...object, prefabId: 'absent' })).toBeNull();
  expect(mapObjectPrefab({ prefabs: [replacement] }, object)).toBe(replacement);
  expect(mapObjectPrefab({ prefabs }, object)).toBe(second);
});
