import { streetlampState } from '@orchard/sim/streetlamp';
import { atlasFrames, type LoadedAsset } from '@orchard/ui';
import { LEGACY_LANDMARK_ASSET_NAMES } from './legacy-landmark-assets.js';
import type { PointLight } from './lighting.js';

/** The country house: three rooms upstairs, the two wings, the ground floor and the two lanterns beside the door. */
const COUNTRY_HOUSE = [[-66, -44, 1.6], [30, -44, 1.6], [83, -43, 1.2], [0, -41, 1.8], [-103, -27, 1.6], [121, -27, 1.6],
  [-84, -17, 1.8], [-30, -17, 1.8], [66, -17, 1.8], [-103, 0, 1.8], [103, 0, 1.8], [-11, -10, 1.8], [10, -10, 1.8]] as const;
/** Houses with a second drawing, `on`, in which a lamp burns behind the windows, and where that light comes from:
 * pixels from the foot point, and how far each light reaches in tiles. */
const LIT_HOUSES: Readonly<Record<string, readonly (readonly [x: number, y: number, radiusTiles: number])[]>> = {
  building_cf_farmhouse: [[-8, -63, 1.4], [20, -32, 2.2], [-25, -31, 1.6], [3, -29, 1.2]],
  building_cf_barn: [[33, -34, 2]],
  building_country_house: COUNTRY_HOUSE, building_country_house_rose: COUNTRY_HOUSE,
  building_old_stone_gatehouse: [[-15, -92, 1.6], [-15, -37, 1.1]],
};

/** Do people light their windows at this time of day? The same hours as the town lamps. Windows seen from inside turn dark by it too, so a room and its front always agree. */
export const windowsLitAt = (calendarTick: bigint): boolean => streetlampState('{}', calendarTick).lit;

/** The animation a piece inside a house shows: a window has a second drawing, `night`, for the hours in which the windows of the houses are lit. */
export const insidePicture = ({ metadata }: Pick<LoadedAsset, 'metadata'>, animation: string, windowsLit: boolean): string =>
  windowsLit && atlasFrames(metadata, 'night').length > 0 ? 'night' : animation;

/** The drawing of a house for this time of day, or null when the house has only one. */
export const litHousePicture = (assetName: string | undefined, windowsLit: boolean): 'on' | 'base' | null =>
  assetName !== undefined && Object.hasOwn(LIT_HOUSES, assetName) ? windowsLit ? 'on' : 'base' : null;

/** The light that falls out of a house's windows in the evening. `x` and `y` are the foot point of the house. */
export function litHouseLights(assetName: string | undefined, x: number, y: number, windowsLit: boolean, flipX = false): PointLight[] {
  if (litHousePicture(assetName, windowsLit) !== 'on') return [];
  return LIT_HOUSES[assetName!]!.map(([dx, dy, radiusTiles]) => ({
    worldX: x + (flipX ? -dx : dx), worldY: y + dy, receiverDirectionWorldY: y, radiusTiles, strengthPerMille: 900, color: { r: 255, g: 178, b: 92 },
  }));
}

/** The same for a house that stands on the map as a landmark, by the kind of the landmark. */
export const litLandmarkLights = (kind: string, x: number, y: number, windowsLit: boolean, flipX = false): PointLight[] =>
  litHouseLights((LEGACY_LANDMARK_ASSET_NAMES as Readonly<Record<string, string>>)[kind], x, y, windowsLit, flipX);
