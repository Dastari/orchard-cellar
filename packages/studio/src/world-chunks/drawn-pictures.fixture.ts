import { createMapPrefabDocument, MANUAL_OBJECT_CONNECTION_TAG, type MapDocumentV3 } from '@orchard/sim';
import { connectedObjectResolvedFrame, mapObjectConnectionMasks } from '@orchard/sim/connected-objects';
import { WORLD_CHUNK_SIZE } from '@orchard/sim/world-chunk';

export type Piece = readonly [asset: string, tileX: number, tileY: number, manual?: boolean];

/** A map with these pieces standing on it, each of one tile and one picture; `manual` ones were laid by hand in Studio and join nothing. */
export function withPieces(map: MapDocumentV3, pieces: readonly Piece[]): MapDocumentV3 {
  const id = (asset: string, manual = false) => `${manual ? 'manual-' : ''}${asset.replaceAll('_', '-')}`;
  const prefabs = new Map(pieces.map(([asset, , , manual]) => [id(asset, manual), {
    ...createMapPrefabDocument({ id: id(asset, manual), title: asset, tags: manual ? [MANUAL_OBJECT_CONNECTION_TAG] : [] }),
    placements: [{ id: 'visual', assetId: 1, assetName: asset, tileX: 0, tileY: 0, elevation: 0, layer: 'object' as const, quarterTurns: 0 as const, flipX: false,
      visual: { kind: 'variant' as const, name: 'base', frameIndex: 0 } }],
  }]));
  return { ...map, prefabs: [...map.prefabs, ...prefabs.values()], objects: [...map.objects, ...pieces.map(([asset, tileX, tileY, manual], index) => ({ id: `piece-${index}`,
    prefabId: id(asset, manual), prefabRevision: 0, tileX, tileY, layer: 'objects' as const, elevation: 0, flipX: false, quarterTurns: 0 as const, enabled: true }))] };
}

/** The pictures the objects of a map are drawn with, by square `cx:cy`, asked the way the renderer asks (engine: map-object-presentation.ts and
 * `drawConnectedObject`): one that joins its neighbours takes the sheet of its family, any other the pictures of its prefab. */
export function drawnPictures(document: MapDocumentV3): ReadonlyMap<string, ReadonlySet<string>> {
  const result = new Map<string, Set<string>>(), masks = mapObjectConnectionMasks(document), prefabs = new Map(document.prefabs.map(prefab => [prefab.id, prefab]));
  for (const { id, prefabId, tileX, tileY } of document.objects) {
    const key = `${Math.floor(tileX / WORLD_CHUNK_SIZE)}:${Math.floor(tileY / WORLD_CHUNK_SIZE)}`, joined = masks.get(id), pictures = result.get(key) ?? new Set<string>();
    result.set(key, pictures);
    if (joined === undefined) for (const { assetName } of prefabs.get(prefabId)?.placements ?? []) pictures.add(assetName);
    // Which of its pictures a piece gets hangs on its place, so all of them are asked for.
    else for (let place = 0; place < 64; place++) pictures.add(connectedObjectResolvedFrame(joined.family, joined.mask, undefined, place * 7919, 'summer')!.assetId);
  }
  return result;
}
