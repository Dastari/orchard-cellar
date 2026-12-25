/** What a map stores for a camp (camp-stamps.ts): one plain prefab for each look of each piece, made when a map first needs it. Rows of logs and rails join by themselves, like every fence. */
import { CAMP_SIGNS, type CampPiece, type PlacedCamp } from './camp-stamps.js';
import type { ObjectContentDefinition } from './content/object-definition.js';
import type { HousePicture } from './house-prefabs.js';
import type { MapObjectInstance } from './map-document-v3.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';

const COLLECTION = { id: 'camps', label: 'Camps', color: '#a07a4c' } as const, ANIMATED = 'prop_camp_banner', UNDERFOOT = 'b';
export const campPrefabId = (object: string): string => object.slice('object:'.length).replaceAll('_', '-');

export function campPrefab({ sign, object, asset }: CampPiece, content: (id: string) => ObjectContentDefinition | undefined, picture: HousePicture): MapPrefabDocumentV2 {
  const row = content(object); if (row === undefined) throw new Error(`${object} is no object of the game`);
  const { assetId, revision } = picture(asset), name = row.components.sprite?.animationByState?.default ?? 'base', solid = sign !== UNDERFOOT;
  const kind = CAMP_SIGNS[sign]?.family !== undefined || !solid ? 'variant' as const : asset === ANIMATED ? 'animation' as const : 'state' as const;
  return {
    schemaVersion: 2, kind: 'map_prefab', id: campPrefabId(object), title: row.displayName, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: revision,
    tags: ['camp', 'studio.camp'], collection: COLLECTION, behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId, assetName: asset, visual: { kind, name, frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: solid ? 'object' : 'ground', quarterTurns: 0, flipX: false }],
    cells: solid ? [{ id: 'cell-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: 0xffff }] : [],
  };
}

/** A placed camp as objects of a map, and the prefabs it does not know yet. `stamp` begins the names of the objects: nothing else on the map may have the same. */
export function campObjects({ pieces }: PlacedCamp, elevation: number, known: ReadonlyMap<string, number>, content: (id: string) => ObjectContentDefinition | undefined, picture: HousePicture, stamp: string): { readonly prefabs: readonly MapPrefabDocumentV2[]; readonly objects: readonly MapObjectInstance[] } {
  const fresh = new Map<string, MapPrefabDocumentV2>();
  const objects = pieces.map((piece, index): MapObjectInstance => {
    const prefabId = campPrefabId(piece.object);
    if (!known.has(prefabId) && !fresh.has(prefabId)) fresh.set(prefabId, campPrefab(piece, content, picture));
    return { quarterTurns: 0, flipX: false, enabled: true, id: `camp-${stamp}-${String(index).padStart(3, '0')}`, prefabId, prefabRevision: known.get(prefabId) ?? fresh.get(prefabId)!.revision, tileX: piece.tileX, tileY: piece.tileY, elevation, layer: piece.sign === UNDERFOOT ? 'ground' : 'objects' };
  });
  return { prefabs: [...fresh.values()], objects };
}
