import { streetlampState } from '@orchard/sim/streetlamp';
import { LEGACY_LANDMARK_ASSET_NAMES } from './legacy-landmark-assets.js';
import type { PointLight } from './lighting.js';

/** Houses with a second drawing, `on`, in which a lamp burns behind the windows, and where that light comes from:
 * pixels from the foot point, and how far each light reaches in tiles. */
const LIT_HOUSES: Readonly<Record<string, readonly (readonly [x: number, y: number, radiusTiles: number])[]>> = {
  building_cf_farmhouse: [[-8, -63, 1.4], [20, -32, 2.2], [-25, -31, 1.6], [3, -29, 1.2]],
  building_cf_barn: [[33, -34, 2]],
};

/** Do people light their windows at this time of day? The same hours as the town lamps. */
export const windowsLitAt = (calendarTick: bigint): boolean => streetlampState('{}', calendarTick).lit;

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
