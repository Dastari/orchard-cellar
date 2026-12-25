/** What a map stores for a painted house: one kind of object for the tiles of each stone, and one for each part. Which of
 * its pictures a part shows is chosen by the house it hangs on (map-houses.ts). */
import { HOUSE_LOOKS, HOUSE_PART_NAMES, housePartSheet, houseSheet, type HouseLook, type HousePartName } from './house-set.js';
import { HOUSE_TILE_PROPERTIES, housePartProperties } from './map-houses.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';

export const HOUSE_LOOK_NAMES: Readonly<Record<HouseLook, string>> = { pale: 'Pale house', old: 'Old dark house', later: 'Old dark house, cooler stone', fortress: 'Fortress, river stone', palace: 'Palace, cream stone', fortress_snow: 'Fortress under snow', palace_snow: 'Palace under snow' };
export const HOUSE_PART_TITLES: Readonly<Record<HousePartName, string>> = {
  window: 'Window', slim: 'Slim window', wide: 'Wide window', slit: 'Slit window', tall: 'Hall window', attic: 'Gable window', door: 'Front door', sign: 'House sign', lamp: 'Wall lamp', steps: 'Front steps',
  balcony: 'Balcony on columns', buttress: 'Buttress', ivy: 'Climber', dormer: 'Dormer', chimney: 'Chimney', spike: 'Tower spike',
};
/** The number of a picture in the list of all pictures, and which list that is. */
export type HousePicture = (assetName: string) => { readonly assetId: number; readonly revision: string };

const single = (id: string, title: string, assetName: string, picture: HousePicture, presentation: NonNullable<MapPrefabDocumentV2['presentation']>, solid: boolean): MapPrefabDocumentV2 => {
  const { assetId, revision } = picture(assetName);
  return {
    schemaVersion: 2, kind: 'map_prefab', id, title, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: revision, tags: ['building', 'studio.house'], collection: null, behaviors: [{ kind: 'static' }],
    placements: [{ id: 'visual', assetId, assetName, visual: { kind: 'variant', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
    // A part takes no ground of its own: it shares the tile of the wall it hangs on.
    cells: solid ? [{ id: 'cell-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: 0xffff }] : [],
    presentation,
  };
};
export const houseTilePrefabId = (look: HouseLook): string => `house-tile-${look}`;
export const housePartPrefabId = (name: HousePartName): string => `house-part-${name}`;
export const houseTilePrefab = (look: HouseLook, picture: HousePicture): MapPrefabDocumentV2 => single(houseTilePrefabId(look), HOUSE_LOOK_NAMES[look], houseSheet(look, 'wall'), picture, { properties: HOUSE_TILE_PROPERTIES, rules: [] }, true);
export const housePartPrefab = (name: HousePartName, picture: HousePicture): MapPrefabDocumentV2 => single(housePartPrefabId(name), HOUSE_PART_TITLES[name], housePartSheet(name, 'old', 'normal'), picture, { properties: housePartProperties(name), rules: [] }, false);
export const housePrefabs = (picture: HousePicture): readonly MapPrefabDocumentV2[] => [...HOUSE_LOOKS.map(look => houseTilePrefab(look, picture)), ...HOUSE_PART_NAMES.map(name => housePartPrefab(name, picture))];
