import type { MapBiomeId } from './biomes.js';
import { cellPartIsPainted, type CellPart, type CellPartSlot } from './map-cell-parts.js';
import type { MapFeatureKind, MapSurfaceKind } from './map-document.js';
import { MADE_WAY_LAND, madeWayOf } from './made-ways.js';
import type { MapPoint } from './map-editing.js';
import { pavingFamilyOf } from './paving-ground.js';

/**
 * Painting a whole land: snow, swamp, desert and so on (wiki: Roadmap/Studio Redesign, The land brush). Ground, paths, water, cliffs and woods under the
 * stroke keep their SHAPE and take the look of the new land. What is not named in `parts` stays as it looks.
 *
 * The map only says which land a tile is and how wide the belt to the next land is. How one land thins out into the other is worked out by the painter of the
 * pictures. The names of lands and of their parts are handed in, so neither the server nor the game has to carry the table of lands.
 */
export type LandPart = 'ground' | 'path' | 'water' | 'rock' | 'wood';
export const LAND_PARTS: readonly LandPart[] = ['ground', 'path', 'water', 'rock', 'wood'];
/** What a land takes by itself, where nobody has chosen another kind. */
export interface LandUsual { readonly water: string; readonly rock: string; readonly belt: number; /** Its first wood; a land without woods has none. */ readonly wood?: string; /** The land whose paths it lays, if it has none of its own. */ readonly paths?: string }
export interface LandPaint {
  readonly kind: 'land';
  readonly land: string;
  /** What feet, animals and plants find there. */
  readonly biome: MapBiomeId; readonly surface: MapSurfaceKind;
  /** The parts to paint: `own` for what the land takes by itself, or the name of another kind. */
  readonly parts: Readonly<Partial<Record<LandPart, string>>>;
  /** Tiles in which this land and its neighbours run into each other, 0 to 8. 0 is a hard edge. */
  readonly belt: number;
  /** What every land takes by itself. A part that is left out must go on looking like the land that lay there before. */
  readonly usual: Readonly<Record<string, LandUsual>>;
}
export const LAND_BELT_WIDEST = 8;
/** How far a tile looks for another land, in the widest belt. */
export const LAND_BELT_REACH = LAND_BELT_WIDEST / 2;

interface Cell { readonly biome: MapBiomeId; readonly surface: MapSurfaceKind; readonly feature: MapFeatureKind; readonly elevation: number; readonly parts: readonly CellPart[] | undefined }

const DESERT: ReadonlySet<string> = new Set(['desert', 'desert_shore', 'desert_ridge', 'oasis', 'oasis_water']), VOLCANIC: ReadonlySet<string> = new Set(['volcanic_ash', 'lava', 'black_beach']);
const family = (parts: readonly CellPart[] | undefined, slot: CellPartSlot): string | undefined => parts?.find(part => part.slot === slot)?.family;
/** The land a tile belongs to: as painted, or as its biome says on a map that nobody has painted with lands. */
export const landOfCell = ({ biome, parts }: Pick<Cell, 'biome' | 'parts'>): string => family(parts, 'land') ?? (DESERT.has(biome) ? 'desert' : VOLCANIC.has(biome) ? 'volcanic' : 'green');
/** True on a tile somebody has painted with a land. */
export const landIsWritten = (parts: readonly CellPart[] | undefined): boolean => family(parts, 'land') !== undefined;

/** Today's paving that has a like kind in every land. Quays, piers and mown grass were laid for one place and stay. */
const PATH_OF_PAVING: Readonly<Record<string, string>> = { village_setts: 'cobble', village_brick: 'brick', village_yard: 'dirt', village_soot: 'dirt', village_trail: 'track', village_crag: 'track' };
/** A trodden trail takes its colours from the ground below it. */
const COLOURLESS = 'path:trodden';
const isPath = (slot: string): boolean => slot.startsWith('path:') && slot !== COLOURLESS;
const fresh = (cell: Cell): boolean => cell.biome === 'freshwater' || cell.biome === 'waterfall' || cell.biome === 'oasis_water';
const wet = (cell: Cell): boolean => cell.surface === 'water' || cell.feature === 'river';
/** The sea belongs to no land. */
const sea = (cell: Cell): boolean => cell.biome === 'water' && wet(cell);

/** One tile under the stroke. `cliff`: it carries a wall, so its rock is seen. */
export function applyLandPaint<T extends Cell>(cell: T, { land, biome, surface, parts: wanted, belt, usual }: LandPaint, cliff: boolean): T {
  if (sea(cell)) return cell;
  const old = landOfCell(cell), known = usual[old], water = wet(cell), paints = wanted.ground !== undefined;
  const next = new Map<CellPartSlot, CellPart>((cell.parts ?? []).map(part => [part.slot, part]));
  const set = (slot: CellPartSlot, name: string | undefined) => { if (name === undefined) next.delete(slot); else next.set(slot, { slot, family: name }); };

  if (paints) {
    // A part that is left out had its look from the old land, so that look is written down before the land goes.
    if (water && fresh(cell) && wanted.water === undefined) set('kind_of_water', family(cell.parts, 'kind_of_water') ?? known?.water);
    if (cliff && wanted.rock === undefined) set('rock', family(cell.parts, 'rock') ?? known?.rock);
    if (wanted.path === undefined) for (const { slot, family: name } of cell.parts ?? []) if (isPath(slot) && name === 'own') set(slot, known?.paths ?? old);
    set('land', land); setBelt(next, belt, usual[land]?.belt);
    if (!water) {
      set('ground', wanted.ground === 'own' ? undefined : wanted.ground); set('order', undefined);
      for (const slot of [...next.keys()]) if (slot.startsWith('layer:')) next.delete(slot);
    }
  }
  const own = paints || old === land;
  if (water && fresh(cell) && wanted.water !== undefined) set('kind_of_water', wanted.water !== 'own' ? wanted.water : own ? undefined : usual[land]?.water);
  if (cliff && wanted.rock !== undefined) set('rock', wanted.rock !== 'own' ? wanted.rock : own ? undefined : usual[land]?.rock);
  if (wanted.wood !== undefined) { const wood = family(cell.parts, 'forest'), name = wanted.wood === 'own' ? usual[land]?.wood : wanted.wood; if (wood !== undefined && wood !== 'under' && wood !== 'covered' && name !== undefined) set('forest', name); }
  if (wanted.path !== undefined) {
    const style = usual[land]?.paths ?? land, paving = pavingFamilyOf(cell.parts), kind = paving === null ? undefined : PATH_OF_PAVING[paving.id];
    const lay = (from: CellPartSlot, like: string) => { next.delete(from); set(`path:${wanted.path === 'own' ? like : wanted.path!}`, style); };
    if (kind !== undefined) lay('surface', kind);
    else for (const { slot } of cell.parts ?? []) if (isPath(slot) && (slot !== 'path:boards' || wanted.path === 'own' || !water)) lay(slot, style === MADE_WAY_LAND ? slot.slice('path:'.length) : madeWayOf([{ slot }])?.like ?? slot.slice('path:'.length));
  }

  // Paved tiles stay paved and banks stay banks: only their look changes. Boards and the like keep the ground they lie on.
  const bare = paints && !water && cell.biome !== 'paving' && cell.biome !== 'freshwater';
  const changed = { ...cell, ...(bare ? { biome, surface: cell.feature === 'none' ? surface : cell.surface, surfaceFamily: undefined } : {}), parts: next.size === 0 ? undefined : [...next.values()] };
  return JSON.stringify(changed) === JSON.stringify(cell) ? cell : changed;
}

/** A tile beside the stroke, close enough that the belt runs into it. */
export function applyLandBelt<T extends Cell>(cell: T, { land, parts, belt, usual }: LandPaint): T {
  const old = landOfCell(cell); if (parts.ground === undefined || old === land || sea(cell)) return cell;
  const next = new Map<CellPartSlot, CellPart>((cell.parts ?? []).map(part => [part.slot, part])); setBelt(next, belt, usual[old]?.belt);
  const list = next.size === 0 ? undefined : [...next.values()];
  return JSON.stringify(list) === JSON.stringify(cell.parts) ? cell : { ...cell, parts: list };
}
function setBelt(parts: Map<CellPartSlot, CellPart>, belt: number, usual: number | undefined): void {
  const wide = Math.max(0, Math.min(LAND_BELT_WIDEST, Math.round(belt)));
  if (wide === usual) parts.delete('belt'); else parts.set('belt', { slot: 'belt', family: String(wide) });
}

/** The tiles round a tile that see it across a belt of the widest kind. */
export const LAND_BELT_AROUND: readonly MapPoint[] = Object.freeze(Array.from({ length: (LAND_BELT_REACH * 2 + 1) ** 2 }, (_, at) => ({ tileX: at % (LAND_BELT_REACH * 2 + 1) - LAND_BELT_REACH, tileY: Math.floor(at / (LAND_BELT_REACH * 2 + 1)) - LAND_BELT_REACH }))
  .filter(({ tileX, tileY }) => (tileX !== 0 || tileY !== 0) && Math.sqrt(tileX * tileX + tileY * tileY) - .5 < LAND_BELT_REACH));

/** A tile that a painter of lands draws: every ground has an edge of its own there, whatever lies beside it. */
export const landIsPainted = (parts: readonly CellPart[] | undefined): boolean => landIsWritten(parts) || (parts ?? []).some(({ slot }) => slot !== COLOURLESS && cellPartIsPainted(slot) && isPath(slot));
