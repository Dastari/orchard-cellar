import { objectBounds, type MapObjectInstance, type MapPrefabDocumentV2 } from '@orchard/sim';
import { highFires } from './high-fires.js';
import { litHouseLightComponents } from './window-lights.js';
import { maximumPermille, offsetTiles, type MapRecordsExtent } from './chunk-map-records.js';

/** The outer edges of a drawing and of the light of its high fires, in pixels from its anchor. A height starts at the back edge of
 * the feet, and a flicker widens a light by a fraction of a tile. */
function pictureEdges(assetName: string): readonly number[] {
  const { height, feet } = objectBounds(assetName) ?? { height: 0, feet: [] };
  return [
    ...highFires(assetName).map(([x, y, radius]) => Math.max(Math.abs(x), Math.abs(y)) + (radius + 1) * 16),
    ...litHouseLightComponents(assetName).map(({ offsetX = 0, offsetY = 0, radiusTiles }) => Math.max(Math.abs(offsetX), Math.abs(offsetY)) + (radiusTiles + 1) * 16),
    ...feet.flatMap((box, index) => [...box.map(Math.abs), Math.abs(box[1] ?? 0) + (typeof height === 'number' ? height : height?.[index] ?? 0)]),
  ];
}

/** Measures every object of a map, enabled or not, for the manifest and for chunkMapRecordsReach. */
export function mapRecordsExtent(document: { readonly prefabs: readonly MapPrefabDocumentV2[]; readonly objects: readonly Pick<MapObjectInstance, 'prefabId' | 'scale'>[] }): MapRecordsExtent {
  const scales = new Map<string, number>();
  for (const { prefabId, scale = 1 } of document.objects) if (scale > (scales.get(prefabId) ?? 1)) scales.set(prefabId, scale);
  let pictureTiles = 0;
  for (const prefab of document.prefabs) {
    const scale = scales.get(prefab.id) ?? 1, drawn = scale * maximumPermille(prefab) / 1000;
    for (const placement of prefab.placements ?? []) {
      const names = [placement.assetName, ...(prefab.presentation?.rules ?? []).filter(rule => rule.placementId === placement.id).map(rule => rule.appearance.assetName)];
      const pixels = Math.max(0, ...names.flatMap(name => pictureEdges(name)));
      pictureTiles = Math.max(pictureTiles, Math.ceil(offsetTiles(prefab, placement) * scale + pixels * drawn / 16) + 1);
    }
  }
  return { objectScales: Object.fromEntries([...scales].sort(([a], [b]) => a < b ? -1 : 1)), pictureTiles };
}
