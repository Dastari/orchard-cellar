import type { ObjectContentDefinition } from '@orchard/sim';
import { daylightHoursAtTick } from '@orchard/sim/celestial-lighting';
import { streetlampState } from '@orchard/sim/streetlamp';
import { authorityDayProgress, clockMinutesAtDayProgress } from '@orchard/sim/time';
import { atlasFrames, type LoadedAsset } from '@orchard/ui';
import { LEGACY_LANDMARK_ASSET_NAMES } from './legacy-landmark-assets.js';
import type { PointLight } from './lighting.js';

type ObjectLight = NonNullable<ObjectContentDefinition['components']['light']> & {
  readonly offsetX?: number;
  readonly facing?: PointLight['facing'];
};

interface LitHouse {
  /** Hours of the clock between which somebody has light, over midnight when the second is the smaller one. */
  readonly from: number;
  readonly until: number;
  /** A second time with light, for those who are up before the sun. */
  readonly early?: readonly [from: number, until: number];
  /** True for farm/country houses whose windows follow seasonal sunrise and sunset like the town lamps (World-D4). */
  readonly townClock?: boolean;
  /** Where the light comes from: pixels from the foot point, and how far it reaches in tiles. Windows side by side share one, in their middle. */
  readonly lights: readonly (readonly [x: number, y: number, radiusTiles: number])[];
  /** Out in the country no street lamp shines on the front. There, on the map, the lantern of the house lights it and the ground before it: just above the foot, for higher up
   * the house stands in its own light. */
  readonly yard?: readonly [x: number, y: number, radiusTiles: number];
}

/** The country house: three rooms upstairs, the two wings, the ground floor and the two lanterns beside the door. */
const COUNTRY_HOUSE = [[-66, -44, 1.6], [30, -44, 1.6], [83, -43, 1.2], [0, -41, 1.8], [-103, -27, 1.6], [121, -27, 1.6],
  [-84, -17, 1.8], [-30, -17, 1.8], [66, -17, 1.8], [-103, 0, 1.8], [103, 0, 1.8], [-11, -10, 1.8], [10, -10, 1.8]] as const;

const WINDOW_LIGHT = { color: [255, 196, 110] as const, intensityPerMille: 1900, profile: 'steady' as const, facing: 'down' as const };

/** Houses with a second drawing, `on`, in which a lamp burns behind the windows. A farm, country house or gatehouse
 * keeps its lamps on like the town; in the village every house has its own evening, so that the windows go dark one after the other. */
const LIT_HOUSES: Readonly<Record<string, LitHouse>> = {
  building_cf_farmhouse: { from: 18, until: 6, townClock: true, lights: [[-8, -63, 1.4], [20, -32, 2.2], [-25, -31, 1.6], [3, -29, 1.2]], yard: [8, -9, 3.6] },
  building_cf_barn: { from: 18, until: 6, townClock: true, lights: [[33, -34, 2]], yard: [8, -9, 3] },
  building_country_house: { from: 18, until: 6, townClock: true, lights: COUNTRY_HOUSE },
  building_country_house_rose: { from: 18, until: 6, townClock: true, lights: COUNTRY_HOUSE },
  building_old_stone_gatehouse: { from: 18, until: 6, townClock: true, lights: [[-15, -92, 1.6], [-15, -37, 1.1]] },
  building_willow_inn: { from: 17.5, until: 2, lights: [[0, -75, 1.4], [-6, -47, 2.2], [0, -16, 2.6], [46, -17, 1.6], [-49, -16, 1.4]] },
  building_willow_archive: { from: 17, until: 23, lights: [[0, -61, 3], [42, -109, 2], [49, -78, 1.2], [18, -19, 1.2]] },
  building_willow_provisions: { from: 17, until: 20.5, lights: [[4, -46, 1.8], [-25, -10, 2.4], [11, -17, 2.4]] },
  building_willow_fisher_house: { from: 18, until: 22, lights: [[22, -42, 1.2], [26, -14, 1.6]] },
  building_willow_workshop: { from: 17, until: 21, lights: [[36, -45, 2.6], [36, -16, 4.5], [-19, -18, 3.4], [9, -20, 3.8]] },
  building_cf_hearth_smith: { from: 17.5, until: 21.5, lights: [[8, -45, 1.4], [24, -15, 1.4], [48, -10, 2]] },
  building_cf_hearth_carpenter: { from: 18, until: 22.5, lights: [[-34, -29, 1.4], [24, -15, 1.6]] },
  building_cf_hearth_furnisher: { from: 17, until: 21, lights: [[40, -13, 1.6]] },
  building_cf_hearth_garden_cottage: { from: 18.5, until: 23, lights: [[24, -15, 1.6], [0, -15, 1.2]] },
  building_cf_hearth_orchard_cottage: { from: 18, until: 22, lights: [[19, -13, 1.4], [40, -13, 1.4], [-14, -14, 1.2]] },
  building_willow_bakery: { from: 17, until: 21.5, early: [4.5, 7], lights: [[16, -43, 1.2], [-5, -41, 1.2], [-32, -42, 1.2], [-28, -13, 2.6], [11, -17, 1.8]] },
  building_willow_school: { from: 17, until: 22.5, lights: [[0, -59, 1.4], [-20, -26, 2.2], [19, -26, 2.2], [43, -18, 1.6], [63, -18, 1.6]] },
  building_willow_square: { from: 17, until: 23, lights: [[8, -77, 1.2], [-10, -40, 1.6], [9, -43, 1.6], [28, -43, 1.6], [26, -16, 2.2]] },
  building_willow_river: { from: 17.5, until: 1, lights: [[-35, -19, 3], [17, -31, 1.2], [23, -14, 1.8]] },
  building_willow_ropewalk: { from: 17.5, until: 21, lights: [[5, -63, 1.2], [-6, -37, 1.6], [17, -40, 1.6], [63, -22, 2.4], [128, -22, 2.4]] },
  // The last lamp of the village to go out.
  building_willow_tide: { from: 17.5, until: 3.5, lights: [[8, -22, 1.8], [35, -21, 2], [15, -39, 1.4]] },
  building_cf_windmill: { from: 18, until: 20.5, lights: [[0, -50, 1.4], [-12, -17, 1.2]] },
  building_village_farmhouse: { from: 17.5, until: 21.5, lights: [[8, -45, 1.4], [24, -15, 1.6], [0, -14, 1.2]] },
  building_village_river_cottage: { from: 19, until: 0, lights: [[40, -13, 1.6], [-14, -14, 1.2]] },
  building_village_river_hut: { from: 18, until: 1, lights: [[25, -15, 1.6], [-1, -15, 1.2]] },
};

const litHouse = (assetName: string | undefined): LitHouse | null =>
  assetName !== undefined && Object.hasOwn(LIT_HOUSES, assetName) ? LIT_HOUSES[assetName]! : null;

/** Do people light their windows at this time of day? The same hours as the town lamps. Windows seen from inside turn dark by it too, so a room and its front always agree. */
export const windowsLitAt = (calendarTick: bigint): boolean => streetlampState('{}', calendarTick).lit;

/** The animation a piece inside a house shows: a window has a second drawing, `night`, for the hours in which the windows of the houses are lit. */
export const insidePicture = ({ metadata }: Pick<LoadedAsset, 'metadata'>, animation: string, windowsLit: boolean): string =>
  windowsLit && atlasFrames(metadata, 'night').length > 0 ? 'night' : animation;

/** The hour of the clock, 0 to 24, that windows go by. */
export const windowHour = (calendarTick: bigint): number => clockMinutesAtDayProgress(authorityDayProgress(calendarTick)) / 60;

/** The drawing of a house at this hour, or null when the house has only one.
 * When `calendarTick` is supplied, town-clock houses follow seasonal sunrise and sunset like the town lamps (World-D4). */
export function litHousePicture(assetName: string | undefined, hour: number, calendarTick?: bigint): 'on' | 'base' | null {
  const house = litHouse(assetName);
  if (house === null) return null;
  if (house.townClock && calendarTick !== undefined) {
    const { sunrise, sunset } = daylightHoursAtTick(calendarTick);
    return (hour >= sunset || hour < sunrise) ? 'on' : 'base';
  }
  if (house.early !== undefined && hour >= house.early[0] && hour < house.early[1]) return 'on';
  return (house.from < house.until ? hour >= house.from && hour < house.until : hour >= house.from || hour < house.until) ? 'on' : 'base';
}

/** The window lights of a house as authored light components, for the shared map-object emitter index. */
export function litHouseLightComponents(assetName: string | undefined): readonly ObjectLight[] {
  const house = litHouse(assetName);
  return house === null ? [] : [...house.lights, ...house.yard === undefined ? [] : [house.yard]].map(([offsetX, offsetY, radiusTiles]) => ({ ...WINDOW_LIGHT, offsetX, offsetY, radiusTiles }));
}

/** The light that falls out of a house's windows in the evening. `x` and `y` are the foot point of the house. */
export function litHouseLights(assetName: string | undefined, x: number, y: number, hour: number, flipX = false, calendarTick?: bigint): PointLight[] {
  if (litHousePicture(assetName, hour, calendarTick) !== 'on') return [];
  return litHouse(assetName)!.lights.map(([dx, dy, radiusTiles]) => ({
    worldX: x + (flipX ? -dx : dx),
    worldY: y + dy,
    receiverDirectionWorldY: y,
    radiusTiles,
    color: { r: WINDOW_LIGHT.color[0], g: WINDOW_LIGHT.color[1], b: WINDOW_LIGHT.color[2] },
    strengthPerMille: 1000,
    intensityPerMille: WINDOW_LIGHT.intensityPerMille,
    profile: WINDOW_LIGHT.profile,
    facing: WINDOW_LIGHT.facing,
  }));
}

/** The same for a house that stands on the map as a landmark, by the kind of the landmark. */
export const litLandmarkLights = (kind: string, x: number, y: number, hour: number, flipX = false, calendarTick?: bigint): PointLight[] =>
  litHouseLights((LEGACY_LANDMARK_ASSET_NAMES as Readonly<Record<string, string>>)[kind], x, y, hour, flipX, calendarTick);
