/** What a map stores for a piece of the high lands: one plain prefab for each picture of each piece, made when a map first needs it. */
import type { HousePicture } from './house-prefabs.js';
import type { MapObjectInstance } from './map-document-v3.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';
import type { NorthPiece } from './north-set.js';

const COLLECTION = { id: 'high-lands', label: 'High lands', color: '#8a9aa8' } as const;
const words = (asset: string): string => { const name = asset.replace(/^prop_north_/u, '').replaceAll('_', ' '); return name[0]!.toUpperCase() + name.slice(1); };
/** A name for one picture of one piece. The same on every map. */
export const northPrefabId = ({ asset, visual }: Pick<NorthPiece, 'asset' | 'visual'>): string => `${asset.replace(/^prop_/u, '').replaceAll('_', '-')}-${visual.kind === 'variant' ? visual.frameIndex : visual.name}`;
export const isNorthPrefabId = (id: string): boolean => id.startsWith('north-');

export function northPrefab({ asset, visual, layer, solid }: Omit<NorthPiece, 'tileX' | 'tileY'>, picture: HousePicture): MapPrefabDocumentV2 {
  const { assetId, revision } = picture(asset);
  return {
    schemaVersion: 2, kind: 'map_prefab', id: northPrefabId({ asset, visual }), title: words(asset), width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: revision,
    tags: ['north', 'studio.north'], collection: COLLECTION, behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId, assetName: asset, visual: visual.kind === 'animation' ? { ...visual, frameIndex: 0 } : visual, tileX: 0, tileY: 0, elevation: 0, layer: layer === 'ground' ? 'ground' : 'object', quarterTurns: 0, flipX: false }],
    cells: solid ? [{ id: 'cell-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: 0xffff }] : [],
  };
}

/** Pieces as objects of a map, and the prefabs it does not know yet. `stamp` begins the names of the objects: nothing else on the map may have the same. */
export function northObjects(pieces: readonly NorthPiece[], elevation: number, known: ReadonlyMap<string, number>, picture: HousePicture, stamp: string): { readonly prefabs: readonly MapPrefabDocumentV2[]; readonly objects: readonly MapObjectInstance[] } {
  const fresh = new Map<string, MapPrefabDocumentV2>();
  const objects = pieces.map((piece, index): MapObjectInstance => {
    const prefabId = northPrefabId(piece); let prefabRevision = known.get(prefabId) ?? fresh.get(prefabId)?.revision;
    if (prefabRevision === undefined) { const prefab = northPrefab(piece, picture); fresh.set(prefabId, prefab); prefabRevision = prefab.revision; }
    return { quarterTurns: 0, flipX: false, enabled: true, id: `north-${stamp}-${String(index).padStart(4, '0')}`, prefabId, prefabRevision, tileX: piece.tileX, tileY: piece.tileY, elevation, layer: piece.layer };
  });
  return { prefabs: [...fresh.values()], objects };
}
