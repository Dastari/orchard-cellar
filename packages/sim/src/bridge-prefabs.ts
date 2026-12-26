/** What a map stores for a bridge: one plain prefab for each drawing of each piece, made when a map first needs it. */
import type { BridgePiece } from './bridge-set.js';
import type { HousePicture } from './house-prefabs.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';

const COLLECTION = { id: 'bridges', label: 'Bridges', color: '#a89878' } as const;
const NAMES: readonly (readonly [RegExp, string])[] = [
  [/_deck_/u, 'Way over a bridge'], [/_pier$/u, 'Pier of a bridge'], [/_lantern_/u, 'Bridge lantern'], [/_stone_.*_end$/u, 'End of a stone bridge'], [/_oak_.*_end$/u, 'End of an oak bridge'], [/_stone_/u, 'Stone bridge'], [/_oak_/u, 'Oak bridge'],
];
const PIER_MASKS = { left: 0x1111, right: 0x8888, both: 0x9999 } as const;
/** A name for one drawing of one piece. The same on every map. */
export const bridgePrefabId = ({ asset, frame }: Pick<BridgePiece, 'asset' | 'frame'>): string => `${asset.replace(/^prop_/u, '').replaceAll('_', '-')}-${frame}`;
export const isBridgePrefabId = (id: string): boolean => /^bridge-(?:deck|lantern|stone|oak)-/u.test(id);

export function bridgePrefab({ asset, frame, layer, solid, pier }: Pick<BridgePiece, 'asset' | 'frame' | 'layer' | 'solid' | 'pier'>, picture: HousePicture): MapPrefabDocumentV2 {
  const { assetId, revision } = picture(asset), lamp = asset.startsWith('prop_bridge_lantern_');
  return {
    schemaVersion: 2, kind: 'map_prefab', id: bridgePrefabId({ asset, frame }), title: NAMES.find(([name]) => name.test(asset))![1], width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: revision,
    tags: ['bridge', 'studio.bridge', ...(lamp ? ['light'] : [])], collection: COLLECTION, behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId, assetName: asset, visual: { kind: 'variant', name: 'base', frameIndex: frame }, tileX: 0, tileY: 0, elevation: 0, layer: layer === 'ground' ? 'ground' : 'object', quarterTurns: 0, flipX: false }],
    // The walls take ground, a pier the four pixels at the border where it stands, the way and the lanterns on the walls take none.
    cells: solid ? [{ id: 'cell-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: pier === undefined ? 0xffff : PIER_MASKS[pier] }] : [],
  };
}
