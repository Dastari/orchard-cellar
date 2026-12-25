import { CAVE_RAISED_CLIFF_TILE_SET } from './cave-autotile.js';
import type { RaisedTerrainTileSet } from './raised-terrain-autotile.js';
import type { DelveTheme } from './delve-themes.js';

/** The rock of every kind of Delve: one sheet for each, all laid out like the walls of the cave. */
export type DelveCliffFamilyId = `delve_${DelveTheme}`;
const wallRow = (id: string, frames: readonly [number, number, number], middleVariants: readonly number[]) => ({ id, frames, middleVariants, blocksMovement: true, blocksLight: true });
const cliffs = (theme: DelveTheme): RaisedTerrainTileSet => ({
  ...CAVE_RAISED_CLIFF_TILE_SET,
  assetId: `tile_delve_${theme}_wall`,
  faceProfiles: { tall: { rows: [wallRow('wall', [46, 43, 47], [44, 42]), wallRow('lower_wall', [53, 50, 54], [51, 49])] } },
});
const FAMILIES: Readonly<Record<DelveCliffFamilyId, RaisedTerrainTileSet>> = Object.freeze({
  delve_cave: cliffs('cave'), delve_volcanic: cliffs('volcanic'), delve_dungeon: cliffs('dungeon'),
  delve_roots: cliffs('roots'), delve_ice: cliffs('ice'), delve_drowned: cliffs('drowned'), delve_caps: cliffs('caps'), delve_sands: cliffs('sands'),
});
export const DELVE_CLIFF_FAMILY_IDS = Object.freeze(Object.keys(FAMILIES)) as readonly DelveCliffFamilyId[];
export function delveCliffTileSet(familyId: string): RaisedTerrainTileSet | null {
  return Object.hasOwn(FAMILIES, familyId) ? FAMILIES[familyId as DelveCliffFamilyId] : null;
}
