import type { MapBiomeId } from './biomes.js';
import { applyLandBelt, applyLandPaint, landIsPainted, LAND_BELT_AROUND, LAND_BELT_REACH, type LandPaint } from './land-paint.js';
import { canonicalCellParts, cellPartContourLevel, upsertCellPart, type CellPart } from './map-cell-parts.js';
import {
  canonicalCell, mapCellKey, resolvedMapCellAt, type MapCellOverride, type MapFeatureKind, type MapSurfaceKind,
} from './map-document.js';
import {
  resolvedMapBiomeAt, terrainDocumentForMapV3, type MapDocumentV3, type MapDocumentV3CellOverride,
} from './map-document-v3.js';
import type { MapPoint } from './map-editing.js';
import { mapObjectCollisionCells } from './map-object-records.js';
import { MADE_WAY_LAND, MADE_WAYS } from './made-ways.js';
import { PAVING_FAMILIES, pavingFamilyOf } from './paving-ground.js';
import { northRampBanks, TERRAIN_ELEVATION_LIMIT, TERRAIN_WALL_STEPS } from './terrain-elevation.js';
import { surveyTerrain, terrainFaultMessage, type TerrainFaultKind, type TerrainSurveyBox } from './terrain-survey.js';
import type { TerrainSurfaceFamilyId } from './terrain-tilesets.js';

/**
 * Painting terrain. A stroke is a set of tiles and one thing to do with them; everything around it follows by itself:
 * the bank beside fresh water, the beach beside the sea, the waterfall where a river leaves high ground.
 *
 * The result is a pure function of the map the stroke began on and the tiles it covers. So the same shape gives the same
 * map in whatever order it was painted, a step only has to look at the tiles near the new ones, and taking a stroke back
 * is dropping it. Nothing is made wider and nothing is refused: a shape the tiles cannot draw is painted all the same and
 * named by `faults()`. Only the tiles that carry stairs keep their height and stay dry, and `held()` lists them.
 */
export type TerrainPaint =
  | { readonly kind: 'ground'; readonly biome: MapBiomeId; readonly surface: MapSurfaceKind; readonly surfaceFamily?: TerrainSurfaceFamilyId }
  | { readonly kind: 'water'; readonly biome: 'freshwater' | 'water' }
  | { readonly kind: 'path'; readonly family: string }
  | { readonly kind: 'forest'; readonly family: 'covered' | 'under' }
  | LandPaint
  | { readonly kind: 'height'; readonly change: number; readonly cliffFamily?: string }
  | { readonly kind: 'level'; readonly elevation: number; readonly cliffFamily?: string };

export const TERRAIN_PAINT_FAULT_KINDS = ['bank_without_ground'] as const;
export type TerrainPaintFaultKind = TerrainFaultKind | typeof TERRAIN_PAINT_FAULT_KINDS[number];
export interface TerrainPaintFault extends MapPoint {
  readonly kind: TerrainPaintFaultKind; readonly detail: string;
  /** True when the map had this fault here before the stroke. */
  readonly before: boolean;
}

/** What painting needs to know of one tile. */
interface Cell {
  readonly biome: MapBiomeId; readonly surface: MapSurfaceKind; readonly feature: MapFeatureKind; readonly elevation: number;
  readonly cliffFamily: string | undefined; readonly surfaceFamily: TerrainSurfaceFamilyId | undefined; readonly parts: readonly CellPart[] | undefined;
}

const GRASS: readonly MapBiomeId[] = ['meadow', 'plains', 'forest', 'valley', 'highland', 'ridge'];
const GRASSES: ReadonlySet<string> = new Set(GRASS);
const FRESH: ReadonlySet<string> = new Set(['freshwater', 'waterfall', 'water']);
/** Rows of the rocks a fall runs over, for every level it drops. */
const FALL_ROWS = 2;
/** The highest drop one waterfall takes: as high as a wall may be. */
const FALL_LEVELS = TERRAIN_WALL_STEPS.highest;
/** Sand between grass and the sea. */
const COAST = 2;
/** How far a painted tile can change another: two tiles all around, and down the rocks of a waterfall. */
const REACH = 2, REACH_DOWN = REACH + FALL_ROWS * FALL_LEVELS;
/** Room the survey needs around the tiles it is asked about to see a whole ledge, bank or waterfall. */
const SURVEY_ROOM = 2;

const clamp = (value: number, size: number) => Math.max(0, Math.min(size - 1, value));
const wetSurface = (cell: Cell): boolean => cell.surface === 'water' || cell.feature === 'river';
/** Water itself, not the grass bank that is drawn with it. */
const freshWater = (cell: Cell): boolean => wetSurface(cell) && (cell.biome === 'freshwater' || cell.biome === 'waterfall');
/** Grass one can walk on. The generator writes the rock under its high ground, but what shows there is grass too. */
const plainGrass = (cell: Cell): boolean => (cell.surface === 'grass' || cell.surface === 'stone' && (cell.biome === 'highland' || cell.biome === 'ridge')) && cell.feature === 'none' && pavingFamilyOf(cell.parts) === null
  && (GRASSES.has(cell.biome) || cell.biome === 'freshwater');

/** Water with its bank, on a map that has them written. */
const riverbed = (cell: Cell): boolean => freshWater(cell) || plainGrass(cell) && cell.biome === 'freshwater';

function applyPaint(cell: Cell, paint: Exclude<TerrainPaint, LandPaint>): Cell {
  if (paint.kind === 'forest') {
    if (!cell.parts?.some(p => p.slot === 'forest') || wetSurface(cell)) return cell;
    return { ...cell, parts: upsertCellPart(cell.parts.filter(p => p.slot !== 'solid'), { slot: 'forest', family: paint.family }) };
  }
  if (paint.kind === 'height' || paint.kind === 'level') {
    const elevation = Math.max(-TERRAIN_ELEVATION_LIMIT, Math.min(TERRAIN_ELEVATION_LIMIT, paint.kind === 'level' ? paint.elevation : cell.elevation + paint.change));
    if (elevation === cell.elevation) return cell;
    // A picture chosen by hand for one step of the old cliff does not fit the new one.
    return { ...cell, elevation, cliffFamily: paint.cliffFamily ?? cell.cliffFamily, parts: cell.parts?.filter(({ slot }) => cellPartContourLevel(slot) === null) };
  }
  const bare = cell.parts?.filter(({ slot }) => cellPartContourLevel(slot) !== null);
  if (paint.kind === 'ground') return { ...cell, biome: paint.biome, surface: paint.surface, feature: 'none', surfaceFamily: paint.surfaceFamily, parts: bare };
  if (paint.kind === 'water') return { ...cell, biome: paint.biome, surface: 'water', feature: 'none', surfaceFamily: undefined, parts: bare };
  const way = MADE_WAYS.find(({ id }) => id === paint.family);
  // It lies on the ground that is there. Only fire has to make room for it: a strip of ash across a river of lava is a bridge.
  if (way !== undefined) return wetSurface(cell) ? cell : { ...cell, biome: cell.biome === 'lava' ? 'volcanic_ash' : cell.biome,
    parts: upsertCellPart(cell.parts?.filter(({ slot }) => slot !== 'surface' && !slot.startsWith('path:')), { slot: `path:${way.id}`, family: MADE_WAY_LAND }) };
  const family = PAVING_FAMILIES.find(({ id }) => id === paint.family);
  if (family === undefined) throw new RangeError(`unknown_path:${paint.family}`);
  return { ...cell, biome: !family.paved && GRASSES.has(cell.biome) ? cell.biome : family.biome, surface: family.surface, feature: 'none', surfaceFamily: undefined,
    parts: upsertCellPart(bare, { slot: 'surface', family: family.id }) };
}

/** Tiles that carry stairs: the steps, and the cliff on both sides that holds them. */
export function stairSupportTiles(document: Pick<MapDocumentV3, 'transitions' | 'stairRuns'>): ReadonlySet<string> {
  const held = new Set<string>();
  for (const transition of document.transitions ?? []) for (const [x, y] of [[transition.lowerTileX, transition.lowerTileY], [transition.upperTileX, transition.upperTileY]] as const) held.add(mapCellKey(x, y));
  for (const bank of northRampBanks(document.transitions ?? [])) {
    for (let x = bank.left - 2; x <= bank.right + 2; x += 1) for (let y = bank.lowerTileY - 2; y <= bank.lowerTileY; y += 1) held.add(mapCellKey(x, y));
  }
  return held;
}

const same = (a: Cell, b: Cell): boolean => a === b || a.biome === b.biome && a.surface === b.surface && a.feature === b.feature && a.elevation === b.elevation
  && a.cliffFamily === b.cliffFamily && a.surfaceFamily === b.surfaceFamily && (a.parts === b.parts || JSON.stringify(a.parts ?? []) === JSON.stringify(b.parts ?? []));

export interface TerrainPaintStep {
  /** Tiles that look or behave differently than before this step. */
  readonly changed: readonly MapPoint[];
}

export class TerrainStroke {
  readonly #base = new Map<number, Cell>();
  readonly #painted = new Map<number, Cell>();
  /** The painted map where it differs from the map the stroke began on. */
  readonly #result = new Map<number, Cell>();
  readonly #held = new Set<number>();
  readonly #faults = new Map<number, TerrainPaintFault>();
  readonly #oldFaults = new Map<number, ReadonlySet<string>>();
  readonly #terrain: ReturnType<typeof terrainDocumentForMapV3>;
  readonly #stairs: ReadonlySet<string>;
  readonly #width: number;
  readonly #height: number;

  /** `stairs` may be handed in by an editor that begins many strokes on one map. */
  constructor(readonly document: MapDocumentV3, readonly paint: TerrainPaint, stairs?: ReadonlySet<string>) {
    this.#terrain = terrainDocumentForMapV3(document);
    this.#stairs = stairs ?? stairSupportTiles(document);
    this.#width = document.width; this.#height = document.height;
  }

  get size(): number { return this.#painted.size; }
  get empty(): boolean { return this.#result.size === 0; }
  covers(tileX: number, tileY: number): boolean { return this.#painted.has(this.#at(tileX, tileY)); }
  held(): readonly MapPoint[] { return [...this.#held].map(index => this.#point(index)); }

  /** Paints more tiles. Tiles already under the stroke are left alone, so going over a hill twice raises it once. */
  add(points: Iterable<MapPoint>): TerrainPaintStep {
    const fresh: number[] = [];
    for (const { tileX, tileY } of points) {
      if (!Number.isInteger(tileX) || !Number.isInteger(tileY) || !this.#inside(tileX, tileY)) continue;
      const index = this.#at(tileX, tileY);
      if (this.#painted.has(index)) continue;
      if (this.paint.kind !== 'ground' && this.paint.kind !== 'path' && this.paint.kind !== 'land' && this.#stairs.has(mapCellKey(tileX, tileY))) { this.#held.add(index); continue; }
      const base = this.#baseAt(tileX, tileY);
      this.#painted.set(index, this.paint.kind === 'land' ? applyLandPaint(base, this.paint, this.#carriesWall(tileX, tileY)) : applyPaint(base, this.paint)); fresh.push(index);
    }
    if (fresh.length === 0) return { changed: [] };
    const near = new Set<number>();
    for (const index of fresh) {
      const { tileX, tileY } = this.#point(index);
      // A land changes no height and no shape of water, but its belt reaches further.
      const reach = this.paint.kind === 'land' ? LAND_BELT_REACH : REACH, down = this.paint.kind === 'land' ? LAND_BELT_REACH : REACH_DOWN;
      for (let y = Math.max(0, tileY - reach); y <= Math.min(this.#height - 1, tileY + down); y += 1) {
        for (let x = Math.max(0, tileX - reach); x <= Math.min(this.#width - 1, tileX + reach); x += 1) near.add(this.#at(x, y));
      }
    }
    const changed: MapPoint[] = [];
    for (const index of near) {
      const { tileX, tileY } = this.#point(index), base = this.#baseAt(tileX, tileY), before = this.#result.get(index) ?? base, after = this.#settled(tileX, tileY);
      if (same(before, after)) continue;
      if (same(base, after)) this.#result.delete(index); else this.#result.set(index, after);
      changed.push({ tileX, tileY });
    }
    this.#surveyAround(changed);
    return { changed };
  }

  /** The tile as the stroke leaves it. The map goes on past its edge as it ends. */
  cellAt(tileX: number, tileY: number): Readonly<Cell> { if (!this.#inside(tileX, tileY)) return this.cellAt(clamp(tileX, this.#width), clamp(tileY, this.#height)); return this.#result.get(this.#at(tileX, tileY)) ?? this.#baseAt(tileX, tileY); }
  /** What the stroke writes: a whole cell for every tile it changes, and nothing for the others. */
  cells(): ReadonlyMap<string, MapDocumentV3CellOverride> { return new Map([...this.#result.keys()].map(index => { const point = this.#point(index); return [mapCellKey(point.tileX, point.tileY), this.override(point.tileX, point.tileY)!]; })); }
  override(tileX: number, tileY: number): MapDocumentV3CellOverride | undefined {
    const index = this.#at(tileX, tileY), cell = this.#result.get(index), key = mapCellKey(tileX, tileY), written = this.document.cells[key];
    if (cell === undefined) return written;
    // Painted ground is open again; a tile that was only lifted keeps what was closed by hand.
    if (this.paint.kind === 'forest' && written) {
      const { collision, collisionReason, ...rest } = written;
      return { ...(collision === 'force_block' && collisionReason === 'forest' ? rest : written), parts: cell.parts! };
    }
    const repainted = this.#painted.has(index) && this.paint.kind !== 'land' && this.paint.kind !== 'height' && this.paint.kind !== 'level';
    const closed = repainted ? {} : { collision: written?.collision, collisionReason: written?.collisionReason };
    const override = cell.elevation === this.#baseAt(tileX, tileY).elevation ? { terrainOverride: written?.terrainOverride } : {};
    // `canonicalCell` leaves out what is undefined.
    return { ...canonicalCell({ ...closed, ...override, ledge: written?.ledge, elevation: cell.elevation, surface: cell.surface, feature: cell.feature, cliffFamily: cell.cliffFamily,
      surfaceFamily: cell.surfaceFamily, parts: canonicalCellParts(cell.parts) } as MapCellOverride), biome: cell.biome };
  }

  /** Every place under and beside the stroke that no tile can draw as it is. */
  faults(): readonly TerrainPaintFault[] { return [...this.#faults.values()].sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX); }

  /** The map with the stroke on it. Things that stood on lifted ground stand on it again. */
  finish(): MapDocumentV3 {
    if (this.empty) return this.document;
    const cells = { ...this.document.cells };
    for (const [key, cell] of this.cells()) cells[key] = cell;
    const { objects, landmarks, anchors } = this.document;
    const lift = <T extends { readonly tileX: number; readonly tileY: number; readonly elevation: number }>(things: readonly T[]): readonly T[] => {
      let moved = false;
      const next = things.map(thing => {
        const cell = this.#result.get(this.#at(thing.tileX, thing.tileY)); if (cell === undefined) return thing;
        const by = cell.elevation - this.#baseAt(thing.tileX, thing.tileY).elevation; if (by === 0) return thing;
        moved = true; return { ...thing, elevation: thing.elevation + by };
      });
      return moved ? next : things;
    };
    return { ...this.document, revision: this.document.revision + 1, cells, objects: lift(objects), landmarks: lift(landmarks), anchors: lift(anchors) };
  }

  /** Things on the map that the stroke leaves half on one height and half on another, or standing in new water. */
  unsettled(): readonly { readonly id: string; readonly reason: 'uneven' | 'wet' }[] {
    const found: { id: string; reason: 'uneven' | 'wet' }[] = [];
    for (const object of this.document.objects) {
      const tiles = mapObjectCollisionCells(this.document, object).filter(({ collisionMask }) => collisionMask !== 0);
      const under = tiles.length > 0 ? tiles : object.enabled && object.layer !== 'ground' ? [object] : [];
      if (!under.some(({ tileX, tileY }) => this.#inside(tileX, tileY) && this.#result.has(this.#at(tileX, tileY)))) continue;
      const levels = new Set(under.map(({ tileX, tileY }) => this.cellAt(tileX, tileY).elevation)), before = new Set(under.map(({ tileX, tileY }) => this.#baseAt(tileX, tileY).elevation));
      if (levels.size > 1 && before.size === 1) found.push({ id: object.id, reason: 'uneven' });
      else if (under.some(({ tileX, tileY }) => wetSurface(this.cellAt(tileX, tileY)) && !wetSurface(this.#baseAt(tileX, tileY)))) found.push({ id: object.id, reason: 'wet' });
    }
    return found;
  }

  /** Tiles nothing can grow on any more: new water with its banks, sand and paving where grass was, and both sides of a new cliff
   * with the rocks below it. And the tiles that were water and are dry now. `clearWildGrowth` takes it from here. */
  closed(): { readonly closed: readonly MapPoint[]; readonly drained: readonly MapPoint[] } {
    // Everything grows on in another land; its trees change with it.
    if (this.paint.kind === 'land' || this.paint.kind === 'forest') return { closed: [], drained: [] };
    const closed = new Set<number>(), drained: MapPoint[] = [], steps = new Set<number>();
    const green = (cell: Cell) => plainGrass(cell) && cell.biome !== 'freshwater' || cell.biome === 'savanna' && !wetSurface(cell) && pavingFamilyOf(cell.parts) === null;
    for (const [index, cell] of this.#result) {
      const point = this.#point(index), base = this.#baseAt(point.tileX, point.tileY);
      if (wetSurface(cell) ? !wetSurface(base) : green(base) && !green(cell) || pavingFamilyOf(cell.parts) !== null && this.#painted.has(index)) closed.add(index);
      if (wetSurface(base) && !wetSurface(cell)) drained.push(point);
      if (cell.elevation === base.elevation) continue;
      for (let dy = -1; dy <= FALL_ROWS * FALL_LEVELS; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (this.#inside(point.tileX + dx, point.tileY + dy)) steps.add(this.#at(point.tileX + dx, point.tileY + dy));
    }
    const rock = (tileX: number, tileY: number, height: (x: number, y: number) => number): boolean => {
      const own = height(tileX, tileY);
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (height(tileX + dx, tileY + dy) !== own) return true;
      for (let up = 2; up <= FALL_ROWS * FALL_LEVELS; up += 1) { const above = height(tileX, tileY - up); if (above !== own) return above > own && up <= FALL_ROWS * (above - own); }
      return false;
    };
    for (const index of steps) {
      const { tileX, tileY } = this.#point(index);
      if (rock(tileX, tileY, (x, y) => this.cellAt(clamp(x, this.#width), clamp(y, this.#height)).elevation) && !rock(tileX, tileY, (x, y) => this.#clampedBase(x, y).elevation)) closed.add(index);
    }
    return { closed: [...closed].map(index => this.#point(index)), drained };
  }

  #at(tileX: number, tileY: number): number { return tileY * this.#width + tileX; }
  #point(index: number): MapPoint { return { tileX: index % this.#width, tileY: Math.floor(index / this.#width) }; }
  #inside(tileX: number, tileY: number): boolean { return tileX >= 0 && tileY >= 0 && tileX < this.#width && tileY < this.#height; }
  #baseAt(tileX: number, tileY: number): Cell {
    if (!this.#inside(tileX, tileY)) return this.#clampedBase(tileX, tileY);
    const index = this.#at(tileX, tileY), known = this.#base.get(index);
    if (known !== undefined) return known;
    const written = this.document.cells[mapCellKey(tileX, tileY)], { surface, feature, elevation } = resolvedMapCellAt(this.#terrain, tileX, tileY);
    const cell: Cell = { biome: resolvedMapBiomeAt(this.document, tileX, tileY), surface, feature, elevation, cliffFamily: written?.cliffFamily, surfaceFamily: written?.surfaceFamily, parts: written?.parts };
    this.#base.set(index, cell); return cell;
  }
  /** The tile as painted, before anything around it follows. The map goes on past its edge as it ends. */
  #paintedAt(tileX: number, tileY: number): Cell {
    const x = Math.max(0, Math.min(this.#width - 1, tileX)), y = Math.max(0, Math.min(this.#height - 1, tileY));
    return this.#painted.get(this.#at(x, y)) ?? this.#baseAt(x, y);
  }
  #isPainted(tileX: number, tileY: number): boolean { return this.#inside(tileX, tileY) && this.#painted.has(this.#at(tileX, tileY)); }
  #around(tileX: number, tileY: number, reach: number, matches: (cell: Cell, x: number, y: number) => boolean): boolean {
    for (let y = tileY - reach; y <= tileY + reach; y += 1) for (let x = tileX - reach; x <= tileX + reach; x += 1) if ((x !== tileX || y !== tileY) && matches(this.#paintedAt(x, y), x, y)) return true;
    return false;
  }
  /** Water that has no open square of its own, so that its banks would close over it. */
  #closed(tileX: number, tileY: number): boolean {
    return !squareOf(tileX, tileY, (x, y) => FRESH.has(this.#paintedAt(x, y).biome));
  }
  /** Grass that carries the edge of the water beside it: beside new water, and beside old water that a stroke made too narrow
   * to carry its own. Other old rivers keep the banks they were drawn with. */
  #bank(tileX: number, tileY: number, cell: Cell): boolean {
    if (!plainGrass(cell)) return false;
    if (cell.biome === 'freshwater') return this.#around(tileX, tileY, 1, other => other.elevation === cell.elevation && freshWater(other));
    return this.#around(tileX, tileY, 1, (other, x, y) => other.elevation === cell.elevation && wetSurface(other) && other.biome === 'freshwater'
      && (this.paint.kind === 'water' && this.#isPainted(x, y) || (this.#isPainted(x, y) || this.#around(x, y, 1, (_, i, j) => this.#isPainted(i, j))) && this.#closed(x, y)));
  }
  #river(tileX: number, tileY: number): boolean { const cell = this.#paintedAt(tileX, tileY); return freshWater(cell) || this.#bank(tileX, tileY, cell); }
  #falls(tileX: number, tileY: number, at: (x: number, y: number) => Cell, river: (x: number, y: number) => boolean): boolean {
    const { elevation } = at(tileX, tileY);
    // The crest: the last tile of the river before it drops. The cliff under it is drawn as water from here down.
    if (river(tileX, tileY + 1) && at(tileX, tileY + 1).elevation < elevation) return true;
    for (let up = 1; up <= FALL_ROWS * FALL_LEVELS; up += 1) {
      const above = at(tileX, tileY - up);
      if (above.elevation < elevation || !river(tileX, tileY - up)) return false;
      if (above.elevation > elevation) return up <= FALL_ROWS * (above.elevation - elevation);
    }
    return false;
  }
  /** The tile as painted, with the belt between two lands on both sides of their border. */
  #landed(tileX: number, tileY: number): Cell {
    const cell = this.#paintedAt(tileX, tileY), paint = this.paint;
    return paint.kind !== 'land' || this.#isPainted(tileX, tileY) || !LAND_BELT_AROUND.some(({ tileX: x, tileY: y }) => this.#isPainted(tileX + x, tileY + y)) ? cell : applyLandBelt(cell, paint);
  }
  /** Rock shows on it, or on a hollow beside it. */
  #carriesWall(tileX: number, tileY: number): boolean {
    const { elevation } = this.#baseAt(tileX, tileY); if (elevation > 0) return true;
    for (let y = -1; y <= 1; y += 1) for (let x = -1; x <= 1; x += 1) if (this.#clampedBase(tileX + x, tileY + y).elevation !== elevation) return true;
    return false;
  }
  /** The tile with its surroundings taken into account. */
  #settled(tileX: number, tileY: number): Cell {
    if (this.paint.kind === 'forest') return this.#paintedAt(tileX, tileY);
    const cell = this.#landed(tileX, tileY), wet = freshWater(cell);
    if (!wet && !plainGrass(cell)) return cell;
    const bank = !wet && this.#bank(tileX, tileY, cell);
    if (wet || bank) {
      if (this.#falls(tileX, tileY, (x, y) => this.#paintedAt(x, y), (x, y) => this.#river(x, y))) return cell.biome === 'waterfall' ? cell : { ...cell, biome: 'waterfall', surface: 'water', feature: 'none' };
      // A waterfall whose cliff or river the stroke took away is a river again; one that never followed the rule stays.
      if (cell.biome === 'waterfall' && this.#falls(tileX, tileY, (x, y) => this.#clampedBase(x, y), (x, y) => riverbed(this.#clampedBase(x, y)))) {
        // A fall takes its banks along, so its outer tiles are banks again.
        const inside = [-1, 1].every(side => freshWater(this.#clampedBase(tileX + side, tileY)));
        return { ...cell, biome: 'freshwater', ...(inside ? {} : { surface: 'grass' as const }) };
      }
    }
    if (wet) return cell;
    const sea = this.paint.kind === 'water' ? (x: number, y: number) => this.#isPainted(x, y) : (this.paint.kind === 'ground' || this.paint.kind === 'land' && this.paint.parts.ground !== undefined) && this.#isPainted(tileX, tileY) ? () => true : null;
    if (sea !== null && this.#around(tileX, tileY, COAST, (other, x, y) => other.elevation === cell.elevation && other.biome === 'water' && wetSurface(other) && sea(x, y))) return { ...cell, biome: 'beach', surface: 'sand', surfaceFamily: undefined };
    if (bank) return cell.biome === 'freshwater' ? cell : { ...cell, biome: 'freshwater', surface: 'grass' };
    // The river beside this bank is gone, so it is a meadow again, of the kind around it.
    return cell.biome === 'freshwater' && this.#hadWater(tileX, tileY) ? { ...cell, biome: this.#grassAround(tileX, tileY) } : cell;
  }
  #clampedBase(tileX: number, tileY: number): Cell { return this.#baseAt(Math.max(0, Math.min(this.#width - 1, tileX)), Math.max(0, Math.min(this.#height - 1, tileY))); }
  #hadWater(tileX: number, tileY: number): boolean {
    for (let y = -1; y <= 1; y += 1) for (let x = -1; x <= 1; x += 1) if (freshWater(this.#clampedBase(tileX + x, tileY + y))) return true;
    return false;
  }
  #grassAround(tileX: number, tileY: number): MapBiomeId {
    const found = new Map<MapBiomeId, number>();
    for (let y = -2; y <= 2; y += 1) for (let x = -2; x <= 2; x += 1) { const { biome } = this.#paintedAt(tileX + x, tileY + y); if (GRASSES.has(biome)) found.set(biome, (found.get(biome) ?? 0) + 1); }
    return GRASS.reduce((best, biome) => (found.get(biome) ?? 0) > (found.get(best) ?? 0) ? biome : best, 'meadow' as MapBiomeId);
  }

  #surveyAround(changed: readonly MapPoint[]): void {
    if (changed.length === 0) return;
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const { tileX, tileY } of changed) { box.minX = Math.min(box.minX, tileX); box.maxX = Math.max(box.maxX, tileX); box.minY = Math.min(box.minY, tileY); box.maxY = Math.max(box.maxY, tileY); }
    const wide: TerrainSurveyBox = { minX: Math.max(0, box.minX - SURVEY_ROOM), minY: Math.max(0, box.minY - FALL_ROWS * 2), maxX: Math.min(this.#width - 1, box.maxX + SURVEY_ROOM), maxY: Math.min(this.#height - 1, box.maxY + FALL_ROWS * 2) };
    for (let y = wide.minY; y <= wide.maxY; y += 1) for (let x = wide.minX; x <= wide.maxX; x += 1) this.#faults.delete(this.#at(x, y));
    const before = terrainPaintFaults(this.#width, this.#height, (x, y) => this.#baseAt(x, y), this.document, wide);
    for (const { kind, detail, tileX, tileY } of before) {
      const index = this.#at(tileX, tileY); this.#oldFaults.set(index, new Set([...(this.#oldFaults.get(index) ?? []), `${kind}|${detail}`]));
    }
    for (const fault of terrainPaintFaults(this.#width, this.#height, (x, y) => this.cellAt(x, y), this.document, wide)) {
      const index = this.#at(fault.tileX, fault.tileY); if (this.#faults.has(index)) continue;
      this.#faults.set(index, { ...fault, before: this.#oldFaults.get(index)?.has(`${fault.kind}|${fault.detail}`) === true });
    }
  }
}

const SQUARES = [[0, 0], [-1, 0], [0, -1], [-1, -1]] as const, CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;
/** True when the tile lies in a square of two by two tiles that all match. */
const squareOf = (tileX: number, tileY: number, matches: (x: number, y: number) => boolean): boolean => SQUARES.some(([left, top]) => CORNERS.every(([dx, dy]) => matches(tileX + left + dx, tileY + top + dy)));

/** The box, grown until no waterfall runs over its edge: half a fall looks like one that never meets its river. */
function wholeFalls(box: TerrainSurveyBox, width: number, height: number, falls: (x: number, y: number) => boolean): TerrainSurveyBox {
  let { minX, minY, maxX, maxY } = box;
  const row = (y: number) => { for (let x = minX; x <= maxX; x += 1) if (falls(x, y)) return true; return false; };
  const column = (x: number) => { for (let y = minY; y <= maxY; y += 1) if (falls(x, y)) return true; return false; };
  for (let grown = true; grown;) {
    grown = false;
    if (minY > 0 && row(minY)) { minY -= 1; grown = true; }
    if (maxY < height - 1 && row(maxY)) { maxY += 1; grown = true; }
    if (minX > 0 && column(minX)) { minX -= 1; grown = true; }
    if (maxX < width - 1 && column(maxX)) { maxX += 1; grown = true; }
  }
  return { minX, minY, maxX, maxY };
}

/** What only the drawn tiles cannot show. A painter of lands gives every ground an edge of its own, down to a single tile. */
const OF_TILES: ReadonlySet<TerrainFaultKind> = new Set(['ground_too_thin', 'ground_border_missing', 'ground_on_cliff_rim']);

/** Every tile of the box that has a fault, by the rules of the terrain survey and one of painting itself. */
function terrainPaintFaults(width: number, height: number, cellAt: (x: number, y: number) => Cell, document: Pick<MapDocumentV3, 'transitions'>, box: TerrainSurveyBox): Omit<TerrainPaintFault, 'before'>[] {
  const found: Omit<TerrainPaintFault, 'before'>[] = [];
  const inBox = (x: number, y: number) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
  const near = (document.transitions ?? []).filter(({ lowerTileX: x, lowerTileY: y }) => x >= box.minX - 8 && x <= box.maxX + 8 && y >= box.minY - 4 && y <= box.maxY + 4);
  const ownEdges = (x: number, y: number) => { for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (landIsPainted(cellAt(x + dx, y + dy).parts)) return true; return false; };
  const survey = wholeFalls(box, width, height, (x, y) => cellAt(x, y).biome === 'waterfall');
  for (const { kind, detail, tiles } of surveyTerrain({ width, height, transitions: near, biomeAt: (x, y) => cellAt(x, y).biome, elevationAt: (x, y) => cellAt(x, y).elevation }, survey)) {
    for (const [tileX, tileY] of tiles) if (inBox(tileX, tileY) && !(OF_TILES.has(kind) && ownEdges(tileX, tileY))) found.push({ kind, detail, tileX, tileY });
  }
  for (let y = Math.max(1, box.minY); y <= Math.min(height - 2, box.maxY); y += 1) for (let x = Math.max(1, box.minX); x <= Math.min(width - 2, box.maxX); x += 1) {
    const cell = cellAt(x, y);
    if (cell.surface !== 'grass' || cell.biome !== 'freshwater') continue;
    let land = false;
    for (let dy = -1; dy <= 1 && !land; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (!FRESH.has(cellAt(x + dx, y + dy).biome)) { land = true; break; }
    if (!land) found.push({ kind: 'bank_without_ground', detail: 'grass', tileX: x, tileY: y });
  }
  return found;
}

/** The faults of a finished map in one place, by the same rules a stroke is judged by. */
export function terrainPaintFaultsOf(document: MapDocumentV3, box: TerrainSurveyBox): readonly Omit<TerrainPaintFault, 'before'>[] {
  const terrain = terrainDocumentForMapV3(document), known = new Map<number, Cell>();
  return terrainPaintFaults(document.width, document.height, (x, y) => {
    const tileX = Math.max(0, Math.min(document.width - 1, x)), tileY = Math.max(0, Math.min(document.height - 1, y)), index = tileY * document.width + tileX;
    let cell = known.get(index);
    if (cell === undefined) { const { surface, feature, elevation } = resolvedMapCellAt(terrain, tileX, tileY); cell = { biome: resolvedMapBiomeAt(document, tileX, tileY), surface, feature, elevation, cliffFamily: undefined, surfaceFamily: undefined, parts: document.cells[mapCellKey(tileX, tileY)]?.parts }; known.set(index, cell); }
    return cell;
  }, document, box);
}

export const terrainPaintFaultMessage = (fault: Pick<TerrainPaintFault, 'kind' | 'detail'>): string => fault.kind === 'bank_without_ground'
  ? 'Grass between two waters needs three tiles. This looks like water, but it is grass' : terrainFaultMessage({ kind: fault.kind, detail: fault.detail });

/** Tiles under a brush, one to a hundred wide. A round brush of one to three tiles is a square, like the tiles are. */
export function terrainBrush(center: MapPoint, size: number, shape: 'round' | 'square' = 'round'): readonly MapPoint[] {
  const wide = Math.max(1, Math.min(100, Math.floor(size))), from = -Math.floor((wide - 1) / 2), middle = from + (wide - 1) / 2, reach = (wide / 2) ** 2;
  const points: MapPoint[] = [];
  for (let y = from; y < from + wide; y += 1) for (let x = from; x < from + wide; x += 1) {
    if (shape === 'round' && wide > 3 && (x - middle) ** 2 + (y - middle) ** 2 > reach) continue;
    points.push({ tileX: center.tileX + x, tileY: center.tileY + y });
  }
  return points;
}
