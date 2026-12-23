import { authorityDayProgress, clockMinutesAtDayProgress } from '@orchard/sim/time';
import { LEGACY_LANDMARK_ASSET_NAMES } from './legacy-landmark-assets.js';
import type { PointLight } from './lighting.js';

interface LitHouse {
  /** Hours of the clock between which somebody has light, over midnight when the second is the smaller one. */
  readonly from: number;
  readonly until: number;
  /** Where the light comes from: pixels from the foot point, and how far it reaches in tiles. Windows side by side share one, in their middle. */
  readonly lights: readonly (readonly [x: number, y: number, radiusTiles: number])[];
}
/** Houses with a second drawing, `on`, in which a lamp burns behind the windows. A farm keeps its lamps on like the town;
 * in the village every house has its own evening, so that the windows go dark one after the other. */
const LIT_HOUSES: Readonly<Record<string, LitHouse>> = {
  building_cf_farmhouse: { from: 18, until: 6, lights: [[-8, -63, 1.4], [20, -32, 2.2], [-25, -31, 1.6], [3, -29, 1.2]] },
  building_cf_barn: { from: 18, until: 6, lights: [[33, -34, 2]] },
  building_willow_inn: { from: 17.5, until: 2, lights: [[0, -75, 1.4], [-6, -47, 2.2], [0, -16, 2.6], [46, -17, 1.6], [-49, -16, 1.4]] },
  building_willow_archive: { from: 17, until: 23, lights: [[0, -61, 3], [42, -109, 2], [49, -78, 1.2], [18, -19, 1.2]] },
  building_willow_provisions: { from: 17, until: 20.5, lights: [[4, -46, 1.8], [-25, -10, 2], [11, -17, 1.2]] },
  building_willow_fisher_house: { from: 18, until: 22, lights: [[22, -42, 1.2], [26, -14, 1.6]] },
  building_cf_hearth_smith: { from: 17.5, until: 21.5, lights: [[8, -45, 1.4], [24, -15, 1.4], [48, -10, 2]] },
  building_cf_hearth_carpenter: { from: 18, until: 22.5, lights: [[-34, -29, 1.4], [24, -15, 1.6]] },
  building_cf_hearth_furnisher: { from: 17, until: 21, lights: [[40, -13, 1.6]] },
  building_cf_hearth_garden_cottage: { from: 18.5, until: 23, lights: [[24, -15, 1.6], [0, -15, 1.2]] },
  building_cf_hearth_orchard_cottage: { from: 18, until: 22, lights: [[19, -13, 1.4], [40, -13, 1.4], [-14, -14, 1.2]] },
  building_cf_windmill: { from: 18, until: 20.5, lights: [[0, -50, 1.4], [-12, -17, 1.2]] },
  building_village_farmhouse: { from: 17.5, until: 21.5, lights: [[8, -45, 1.4], [24, -15, 1.6], [0, -14, 1.2]] },
  building_village_river_cottage: { from: 19, until: 0, lights: [[40, -13, 1.6], [-14, -14, 1.2]] },
  building_village_river_hut: { from: 18, until: 1, lights: [[25, -15, 1.6], [-1, -15, 1.2]] },
};
const litHouse = (assetName: string | undefined): LitHouse | null =>
  assetName !== undefined && Object.hasOwn(LIT_HOUSES, assetName) ? LIT_HOUSES[assetName]! : null;

/** The hour of the clock, 0 to 24, that windows go by. */
export const windowHour = (calendarTick: bigint): number => clockMinutesAtDayProgress(authorityDayProgress(calendarTick)) / 60;

/** The drawing of a house at this hour, or null when the house has only one. */
export function litHousePicture(assetName: string | undefined, hour: number): 'on' | 'base' | null {
  const house = litHouse(assetName);
  if (house === null) return null;
  return (house.from < house.until ? hour >= house.from && hour < house.until : hour >= house.from || hour < house.until) ? 'on' : 'base';
}

/** The light that falls out of a house's windows in the evening. `x` and `y` are the foot point of the house. */
export function litHouseLights(assetName: string | undefined, x: number, y: number, hour: number, flipX = false): PointLight[] {
  if (litHousePicture(assetName, hour) !== 'on') return [];
  return litHouse(assetName)!.lights.map(([dx, dy, radiusTiles]) => ({
    worldX: x + (flipX ? -dx : dx), worldY: y + dy, receiverDirectionWorldY: y, radiusTiles, strengthPerMille: 900, color: { r: 255, g: 178, b: 92 },
  }));
}

/** The same for a house that stands on the map as a landmark, by the kind of the landmark. */
export const litLandmarkLights = (kind: string, x: number, y: number, hour: number, flipX = false): PointLight[] =>
  litHouseLights((LEGACY_LANDMARK_ASSET_NAMES as Readonly<Record<string, string>>)[kind], x, y, hour, flipX);
