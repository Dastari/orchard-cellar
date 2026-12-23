import { authorityDayProgress, clockMinutesAtDayProgress } from '@orchard/sim/time';

/** A lamp behind a window: warmer and dimmer than a street lamp. */
export const WINDOW_LIGHT = { r: 255, g: 176, b: 92 } as const;

/** [left, top, width, height] in native pixels of the house's own drawing. */
export type WindowPane = readonly [number, number, number, number];
export interface HouseWindows {
  /** Drawing of the lit panes alone. Its top left corner lies on `x`, `y` of the house. */
  readonly art: string;
  readonly x: number;
  readonly y: number;
  readonly panes: readonly WindowPane[];
}

// Printed by scripts/willowharbour-village/windows.mjs, which also makes the art.
const INN: HouseWindows = { art: 'building_windows_inn', x: 29, y: 60, panes: [[29, 77, 7, 10], [50, 77, 7, 10], [74, 91, 3, 3], [91, 60, 10, 12], [108, 91, 8, 10], [135, 77, 7, 10], [156, 77, 7, 10]] };
const ORCHARD_COTTAGE: HouseWindows = { art: 'building_windows_orchard_cottage', x: 25, y: 61, panes: [[25, 64, 3, 3], [55, 61, 8, 10], [76, 61, 8, 10]] };
const FISHERMAN_HUT: HouseWindows = { art: 'building_windows_fisherman_hut', x: 38, y: 75, panes: [[38, 78, 4, 4], [61, 75, 7, 10]] };
const FARMHOUSE: HouseWindows = { art: 'building_windows_farmhouse', x: 37, y: 60, panes: [[37, 95, 6, 5], [43, 60, 10, 12], [60, 91, 8, 10]] };
const HOUSES: ReadonlyMap<string, HouseWindows> = new Map(Object.entries({
  building_cf_hearth_inn: INN,
  building_cf_hearth_guild: { art: 'building_windows_guild', x: 29, y: 60, panes: [[29, 77, 7, 10], [50, 77, 7, 10], [91, 60, 10, 12], [108, 91, 8, 10]] },
  building_cf_hearth_garden_cottage: { art: 'building_windows_garden_cottage', x: 38, y: 60, panes: [[38, 94, 4, 4], [43, 60, 10, 12], [60, 91, 8, 10]] },
  building_cf_hearth_orchard_cottage: ORCHARD_COTTAGE,
  building_cf_hearth_general_store: { art: 'building_windows_general_store', x: 36, y: 60, panes: [[36, 94, 8, 9], [43, 60, 10, 12], [60, 91, 8, 10], [87, 77, 7, 10], [108, 77, 7, 10]] },
  building_cf_hearth_furnisher: { art: 'building_windows_furnisher', x: 55, y: 61, panes: [[55, 61, 8, 10], [76, 61, 8, 10]] },
  building_cf_hearth_smith: { art: 'building_windows_smith', x: 43, y: 60, panes: [[43, 60, 10, 12], [56, 91, 12, 10], [83, 97, 10, 7], [108, 77, 7, 10]] },
  building_cf_hearth_carpenter: { art: 'building_windows_carpenter', x: 29, y: 60, panes: [[29, 77, 7, 10], [50, 77, 7, 10], [91, 60, 10, 12], [108, 91, 8, 10]] },
  building_cf_fisherman_hut: FISHERMAN_HUT,
  building_cf_farmhouse: FARMHOUSE,
  // The river houses are the same buildings under other roofs.
  building_village_river_hut: FISHERMAN_HUT,
  building_village_river_cottage: ORCHARD_COTTAGE,
  building_village_farmhouse: FARMHOUSE,
}));

/** The burning part of each lamp's lit drawing. */
const LAMP_GLASS: ReadonlyMap<string, WindowPane> = new Map(Object.entries({
  prop_village_lamp_garden: [5, 8, 6, 7],
  prop_village_lamp_quay: [23, 20, 5, 6],
  prop_village_lamp_yard: [5, 13, 6, 4],
  structure_village_lighthouse: [25, 17, 15, 12],
} satisfies Record<string, WindowPane>));

/** Where a lamp's flame shows through its glass, or undefined for any other drawing. */
export function lampGlass(assetName: string): WindowPane | undefined { return LAMP_GLASS.get(assetName); }

/** The lit windows of a house someone lives or works in, or undefined for any other drawing. */
export function houseWindows(assetName: string): HouseWindows | undefined { return HOUSES.get(assetName); }

/** Whether the room behind one window has a lamp burning. Rooms light up one after
 * another at dusk, from twenty to six until seven. Each goes dark at a time of its own
 * between half past ten and one; the inn keeps its lamps an hour and a half longer. */
export function windowIsLit(assetName: string, tileX: number, tileY: number, pane: number, calendarTick: bigint): boolean {
  let seed = Math.imul(tileX * 73_856_093 ^ tileY * 19_349_663 ^ (pane + 1) * 83_492_791, 0x9e3779b1);
  seed = Math.imul(seed ^ seed >>> 15, 0x85ebca6b) >>> 0;
  const minutes = (clockMinutesAtDayProgress(authorityDayProgress(calendarTick)) + 12 * 60) % (24 * 60);
  const on = 5 * 60 + 40 + seed % 80;
  const off = 10 * 60 + 30 + (seed >>> 8) % 150 + (assetName === 'building_cf_hearth_inn' ? 90 : 0);
  return minutes >= on && minutes < off;
}
