import type { CellPart } from './map-cell-parts.js';
import type { MapSurfaceKind } from './map-document.js';
import type { SurvivalBiome } from './survival-biomes.js';

/**
 * Paved and trodden ground. A map cell names its family in the `surface` cell part; which picture it shows follows
 * from its neighbours, so a street is painted like grass and joins by itself. Families stand in rank order: where two
 * meet, the stronger one lays its border stones on the weaker.
 */
export interface PavingFamily {
  readonly id: string;
  readonly label: string;
  readonly assetId: string;
  /** Stone, brick, planks or packed earth on a cell of its own, instead of a worn line in the grass. */
  readonly paved: boolean;
  /** Runs to the very edge of the sea: a quay or a pier. */
  readonly meetsSea: boolean;
  /** Trodden ways only: runs on into paved ground without a border. */
  readonly opensToPaved: boolean;
  /** What a brush writes with it. */
  readonly surface: MapSurfaceKind;
  readonly biome: SurvivalBiome;
}
const paved = (id: string, label: string, surface: MapSurfaceKind = 'stone', meetsSea = false): PavingFamily => ({
  id: `village_${id}`, label, assetId: `tile_village_${id}`, paved: true, meetsSea, opensToPaved: true, surface, biome: 'paving' });
const trodden = (id: string, label: string, opensToPaved = true): PavingFamily => ({
  id: `village_${id}`, label, assetId: `tile_village_${id}`, paved: false, meetsSea: false, opensToPaved, surface: 'grass', biome: 'meadow' });

export const PAVING_FAMILIES: readonly PavingFamily[] = Object.freeze([
  trodden('trail', 'Forest trail', false), trodden('crag', 'Crag path'), trodden('mown', 'Mown grass'),
  paved('yard', 'Packed earth', 'dirt'), paved('soot', 'Sooty earth', 'dirt'), paved('worn', 'Worn quay stone', 'stone', true), paved('brick', 'Brick path'),
  paved('setts', 'Setts'), paved('deck', 'Pier planks', 'stone', true),
]);
const BY_ID: ReadonlyMap<string, PavingFamily> = new Map(PAVING_FAMILIES.map((family) => [family.id, family]));
const RANK: ReadonlyMap<PavingFamily, number> = new Map(PAVING_FAMILIES.map((family, rank) => [family, rank]));

export function pavingFamilyOf(parts: readonly CellPart[] | undefined): PavingFamily | null {
  const part = parts?.find(({ slot }) => slot === 'surface');
  return part?.family === undefined ? null : BY_ID.get(part.family) ?? null;
}

/** What the rules ask about one cell. */
export interface PavingCell {
  readonly family: PavingFamily | null;
  /** The cell lies in the paving biome; without a family it is older paving, such as the ground under a bridge. */
  readonly paving: boolean;
  readonly sea: boolean;
  readonly elevation: number;
}
export interface PavingLayer { readonly assetId: string; readonly group: 'blob' | 'over' | 'full' | 'sill'; readonly frame: number }

/** Neighbour masks of the 47 blob frames, in frame order. Bits: N 1, E 2, S 4, W 8, NE 16, SE 32, SW 64, NW 128. */
const BLOB = [0, 1, 2, 3, 19, 4, 5, 6, 38, 7, 23, 39, 55, 8, 9, 137, 10, 11, 27, 139, 155, 12, 76, 13, 77, 141, 205, 14, 46, 78,
  110, 15, 31, 47, 63, 79, 95, 111, 127, 143, 159, 175, 191, 207, 223, 239, 255];
const FRAME_OF_MASK = new Map(BLOB.map((mask, frame) => [mask, frame]));
const AROUND = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]] as const;
const plain = (cell: PavingCell): boolean => cell.paving && cell.family === null;
const CLOSED = 46, FULL_VARIANTS = 7;
/** Sides N, E, S, W with the direction their border runs in; then the four corners NE, SE, SW, NW. */
const SIDES = [[0, -1, 1, 0], [1, 0, 0, 1], [0, 1, 1, 0], [-1, 0, 0, 1]] as const;
const CORNERS = [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const;

function joins(own: PavingFamily, elevation: number, other: PavingCell): boolean {
  if (own.paved) return other.family?.paved === true || plain(other) || own.meetsSea && other.sea;
  if (other.elevation !== elevation) return false;
  return plain(other) || other.family !== null && (!other.family.paved || own.opensToPaved);
}

/** The pictures of one cell, lowest first. `at` reads a neighbour by offset, `variant` is any stable number of the cell. */
export function pavingLayers(at: (dx: number, dy: number) => PavingCell, variant: number): readonly PavingLayer[] {
  const own = at(0, 0), family = own.family;
  if (family === null) return [];
  let mask = 0;
  AROUND.forEach(([dx, dy], bit) => { if (joins(family, own.elevation, at(dx, dy))) mask |= 1 << bit; });
  for (const [corner, sides] of [[16, 3], [32, 6], [64, 12], [128, 9]] as const) if ((mask & sides) !== sides) mask &= ~corner;
  const frame = FRAME_OF_MASK.get(mask)!, open = frame === CLOSED && (!family.paved || variant % 10 >= 3);
  const layers: PavingLayer[] = [open ? { assetId: family.assetId, group: 'full', frame: Math.floor(variant / 10) % FULL_VARIANTS }
    // Paved cells carry their own turf at the rim; a way trodden into grass or sand lets that ground show.
    : { assetId: family.assetId, group: family.paved && own.paving ? 'blob' : 'over', frame }];
  if (!family.paved) return layers;
  const stronger = (dx: number, dy: number): PavingFamily | null => {
    const other = at(dx, dy).family;
    return other?.paved === true && RANK.get(other)! > RANK.get(family)! ? other : null;
  };
  const hard = (dx: number, dy: number): boolean => { const cell = at(dx, dy); return cell.family?.paved === true || plain(cell); };
  SIDES.forEach(([dx, dy, ex, ey], side) => {
    const other = stronger(dx, dy);
    if (other !== null) layers.push({ assetId: other.assetId, group: 'sill', frame: side * 4 + (hard(-ex, -ey) ? 0 : 1) + (hard(ex, ey) ? 0 : 2) });
  });
  CORNERS.forEach(([dx, dy], corner) => {
    const other = stronger(dx, dy);
    if (other !== null && stronger(dx, 0) === null && stronger(0, dy) === null && hard(dx, 0) && hard(0, dy)) {
      layers.push({ assetId: other.assetId, group: 'sill', frame: 16 + corner });
    }
  });
  return layers;
}
