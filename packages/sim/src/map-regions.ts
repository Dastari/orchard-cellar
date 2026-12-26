import type { WorldChunkManifest } from './world-chunk.js';

/**
 * Named regions of the island map: which name a tile carries.
 *
 * - an `island` is only a name that groups regions; it holds no tiles of its own;
 * - a `region` holds tiles, and may belong to an island;
 * - a `place` holds tiles inside its region (a camp, a farm);
 * - a `private` area lies over all of them, on the ground or on a deck. Its name is for whoever draws the map; who may be there says a content row
 *   (`private-areas.ts`).
 *
 * A region changes nothing but the name shown there. It is not a combat region
 * (`combat-regions.ts`, who may hurt whom) and not a discovery region (`explorer-skills.ts`).
 */
export type MapRegionKind = 'island' | 'region' | 'place' | 'private';
export const MAP_REGION_KINDS: readonly MapRegionKind[] = ['island', 'region', 'place', 'private'];

export interface MapRegion {
  readonly id: string;
  /** What players read. Only an island may stand without a name (''): then only the names of its regions show. */
  readonly name: string;
  readonly kind: MapRegionKind;
  /** The island of a region (optional) or the region of a place (required). */
  readonly parentId?: string;
  /** Only of a private area: on the deck over these tiles, not on the ground below. */
  readonly deck?: true;
  /** Overlay colour in the editor, `#rrggbb`. */
  readonly color?: string;
  /** One entry per map row, top to bottom: `[y, from, to, from, to, ...]`, both ends included,
   * left to right with a gap between runs. */
  readonly rows: readonly (readonly number[])[];
}

export const MAP_REGIONS_MAX = 256;
export const MAP_REGION_NAME_MAX = 40;
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const COLOR = /^#[0-9a-f]{6}$/u;
const KEYS: readonly string[] = ['id', 'name', 'kind', 'parentId', 'color', 'deck', 'rows'];

function validName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAP_REGION_NAME_MAX
    && value.trim() === value && !/[\p{Cc}\p{Cf}]/u.test(value);
}

/** Why these rows are not in the one form a set of tiles may have, or null. */
export function mapRowsError(rows: unknown, width: number, height: number): string | null {
  if (!Array.isArray(rows)) return 'rows';
  let lastY = -1;
  for (const row of rows as readonly unknown[]) {
    if (!Array.isArray(row) || row.length < 3 || row.length % 2 === 0 || !row.every(value => Number.isSafeInteger(value))) return 'rows';
    const values = row as readonly number[], y = values[0]!;
    if (y <= lastY || y >= height) return 'row_order';
    lastY = y;
    // Runs that touch are one run: a set of tiles has exactly one form, so equal regions compare equal.
    let free = 0;
    for (let index = 1; index < values.length; index += 2) {
      const from = values[index]!, to = values[index + 1]!;
      if (from < free || to < from || to >= width) return 'runs';
      free = to + 2;
    }
  }
  return null;
}

interface Run { readonly from: number; readonly to: number; readonly region: MapRegion }
/** Runs of all regions of one kind by row, left to right. */
function runsByRow(regions: readonly MapRegion[], kind: MapRegionKind): Map<number, Run[]> {
  const result = new Map<number, Run[]>();
  for (const region of regions) if (region.kind === kind) for (const row of region.rows) {
    let runs = result.get(row[0]!);
    if (runs === undefined) { runs = []; result.set(row[0]!, runs); }
    for (let index = 1; index < row.length; index += 2) runs.push({ from: row[index]!, to: row[index + 1]!, region });
  }
  for (const runs of result.values()) runs.sort((left, right) => left.from - right.from);
  return result;
}
function regionInRow(runs: readonly Run[] | undefined, tileX: number): MapRegion | null {
  if (runs === undefined || !Number.isFinite(tileX)) return null;
  let low = 0, high = runs.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1, run = runs[middle]!;
    if (tileX < run.from) high = middle - 1; else if (tileX > run.to) low = middle + 1; else return run.region;
  }
  return null;
}

/** Everything that makes a list of regions unusable: one short code per fault. */
export function validateMapRegions(regions: readonly MapRegion[], width: number, height: number): readonly string[] {
  const errors: string[] = [], byId = new Map<string, MapRegion>();
  if (regions.length > MAP_REGIONS_MAX) errors.push('too_many_map_regions');
  for (const region of regions) {
    if (!ID.test(region.id)) errors.push(`invalid_map_region_id:${region.id}`);
    if (byId.has(region.id)) errors.push(`duplicate_map_region:${region.id}`);
    byId.set(region.id, region);
    if (!validName(region.name) && !(region.kind === 'island' && region.name === '')) errors.push(`invalid_map_region_name:${region.id}`);
    if (!MAP_REGION_KINDS.includes(region.kind)) errors.push(`invalid_map_region_kind:${region.id}`);
    if (region.color !== undefined && !COLOR.test(region.color)) errors.push(`invalid_map_region_color:${region.id}`);
    if (region.deck !== undefined && (region.deck !== true || region.kind !== 'private')) errors.push(`invalid_map_region_deck:${region.id}`);
    const fault = mapRowsError(region.rows, width, height);
    if (fault !== null) errors.push(`invalid_map_region_${fault}:${region.id}`);
    else if (region.kind === 'island' && region.rows.length > 0) errors.push(`map_region_island_has_tiles:${region.id}`);
  }
  for (const region of regions) {
    const parent = region.parentId === undefined ? undefined : byId.get(region.parentId);
    const wanted = region.kind === 'place' ? 'region' : region.kind === 'region' ? 'island' : null;
    if (region.parentId === undefined ? region.kind === 'place' : parent === undefined || parent.kind !== wanted) {
      errors.push(`invalid_map_region_parent:${region.id}`);
    }
  }
  if (errors.length > 0) return errors;
  const around = runsByRow(regions, 'region');
  const layers = [around, runsByRow(regions, 'place'), runsByRow(regions.filter(({ deck }) => deck !== true), 'private'), runsByRow(regions.filter(({ deck }) => deck === true), 'private')];
  for (const layer of layers) {
    const overlaps = new Set<string>();
    for (const runs of layer.values()) {
      for (let index = 1; index < runs.length; index++) {
        if (runs[index]!.from <= runs[index - 1]!.to) overlaps.add(`${runs[index - 1]!.region.id}:${runs[index]!.region.id}`);
      }
    }
    for (const pair of overlaps) errors.push(`map_region_overlap:${pair}`);
  }
  for (const place of regions) if (place.kind === 'place' && place.rows.some(row => {
    const runs = (around.get(row[0]!) ?? []).filter(run => run.region.id === place.parentId);
    for (let index = 1; index < row.length; index += 2) if (!runs.some(run => run.from <= row[index]! && run.to >= row[index + 1]!)) return true;
    return false;
  })) errors.push(`map_region_place_outside_region:${place.id}`);
  return errors;
}

/** Untrusted map data; returns the regions sorted by id, each with its keys in one order. */
export function parseMapRegions(value: unknown, width: number, height: number): readonly MapRegion[] {
  if (!Array.isArray(value) || value.length > MAP_REGIONS_MAX) throw new TypeError('invalid_map_regions');
  const regions = value.map((entry: unknown): MapRegion => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) throw new TypeError('invalid_map_region');
    const row = entry as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || Object.keys(row).some(key => !KEYS.includes(key))
      || !(row['parentId'] === undefined || typeof row['parentId'] === 'string')
      || !(row['color'] === undefined || typeof row['color'] === 'string')
      || !(row['deck'] === undefined || row['deck'] === true) || !Array.isArray(row['rows'])) throw new TypeError('invalid_map_region');
    return { id: row['id'], name: row['name'] as string, kind: row['kind'] as MapRegionKind,
      ...(row['parentId'] === undefined ? {} : { parentId: row['parentId'] }),
      ...(row['color'] === undefined ? {} : { color: row['color'] }),
      ...(row['deck'] === undefined ? {} : { deck: true as const }),
      rows: (row['rows'] as readonly unknown[]).map(line => Array.isArray(line) ? [...line as number[]] : line as number[]) };
  });
  const errors = validateMapRegions(regions, width, height);
  if (errors.length > 0) throw new TypeError(errors.join(';'));
  return regions.sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

interface RegionIndex {
  readonly byId: ReadonlyMap<string, MapRegion>;
  readonly region: ReadonlyMap<number, readonly Run[]>;
  readonly place: ReadonlyMap<number, readonly Run[]>;
  readonly ground: ReadonlyMap<number, readonly Run[]>;
  readonly deck: ReadonlyMap<number, readonly Run[]>;
}
/** Region lists are never changed in place: a new list is a new index. */
const indexes = new WeakMap<readonly MapRegion[], RegionIndex>();
function indexOf(regions: readonly MapRegion[]): RegionIndex {
  let index = indexes.get(regions);
  if (index === undefined) {
    index = { byId: new Map(regions.map(region => [region.id, region])), region: runsByRow(regions, 'region'), place: runsByRow(regions, 'place'),
      ground: runsByRow(regions.filter(({ deck }) => deck !== true), 'private'), deck: runsByRow(regions.filter(({ deck }) => deck === true), 'private') };
    indexes.set(regions, index);
  }
  return index;
}

/**
 * The region at a tile, the same answer for the world and the client. Without a `kind`:
 * the smallest one with a name of its own (a place, else its region). With a `kind`:
 * the island, region or place there. Null where nobody has painted one, such as the open sea.
 */
export function mapRegionAt(regions: readonly MapRegion[], tileX: number, tileY: number, kind?: Exclude<MapRegionKind, 'private'>): MapRegion | null {
  const index = indexOf(regions), x = Math.floor(tileX), y = Math.floor(tileY);
  if (kind === 'place' || kind === undefined) {
    const place = regionInRow(index.place.get(y), x);
    if (place !== null || kind === 'place') return place;
  }
  const region = regionInRow(index.region.get(y), x);
  if (kind !== 'island') return region;
  return region?.parentId === undefined ? null : index.byId.get(region.parentId) ?? null;
}

/** The private area painted on the ground of a tile, or on the deck over it. */
export function mapPrivateRegionAt(regions: readonly MapRegion[], tileX: number, tileY: number, deck = false): MapRegion | null {
  if (regions.length === 0) return null;
  return regionInRow(indexOf(regions)[deck ? 'deck' : 'ground'].get(Math.floor(tileY)), Math.floor(tileX));
}

/** Whether a tile lies in the island, region or place with this id ("reach the Watchwood"). */
export function mapRegionContains(regions: readonly MapRegion[], id: string, tileX: number, tileY: number): boolean {
  const wanted = indexOf(regions).byId.get(id);
  if (wanted?.kind === 'private') return mapPrivateRegionAt(regions, tileX, tileY, wanted.deck === true)?.id === id;
  return wanted !== undefined && mapRegionAt(regions, tileX, tileY, wanted.kind as Exclude<MapRegionKind, 'private'>)?.id === id;
}

const NONE: readonly MapRegion[] = Object.freeze([]);
/** The regions published with a chunk manifest; none for a map from before they existed. The same
 * list object for the same manifest, so `mapRegionAt` builds its index once per publication. */
export function worldChunkMapRegions(manifest: WorldChunkManifest): readonly MapRegion[] {
  const document = manifest.metadata['document'];
  const regions = document !== null && typeof document === 'object' && !Array.isArray(document)
    ? (document as Readonly<Record<string, unknown>>)['regions'] : undefined;
  return Array.isArray(regions) ? regions as unknown as readonly MapRegion[] : NONE;
}

/** The rows of a set of tiles, in the one valid form. */
export function mapRegionRows(width: number, height: number, holds: (tileX: number, tileY: number) => boolean): readonly (readonly number[])[] {
  const rows: number[][] = [];
  for (let y = 0; y < height; y++) {
    const row = [y];
    for (let x = 0; x < width; x++) {
      if (!holds(x, y)) continue;
      const from = x;
      while (x + 1 < width && holds(x + 1, y)) x++;
      row.push(from, x);
    }
    if (row.length > 1) rows.push(row);
  }
  return rows;
}

export function mapRegionTileCount(region: Pick<MapRegion, 'rows'>): number {
  let count = 0;
  for (const row of region.rows) for (let index = 1; index < row.length; index += 2) count += row[index + 1]! - row[index]! + 1;
  return count;
}

function cutRows(rows: MapRegion['rows'], keeps: (tileX: number, tileY: number) => boolean): MapRegion['rows'] {
  const result: number[][] = [];
  for (const row of rows) {
    const y = row[0]!, next = [y];
    for (let index = 1; index < row.length; index += 2) for (let x = row[index]!; x <= row[index + 1]!; x++) {
      if (!keeps(x, y)) continue;
      const from = x;
      while (x < row[index + 1]! && keeps(x + 1, y)) x++;
      next.push(from, x);
    }
    if (next.length > 1) result.push(next);
  }
  return result;
}

/**
 * Makes regions fit together again after two people painted at the same time: the ones in
 * `first` keep their tiles, the others lose what they share with them, and a place never
 * reaches out of its region. A parent that is gone is let go of; a place without one is dropped.
 */
export function settleMapRegions(regions: readonly MapRegion[], first: ReadonlySet<string>): readonly MapRegion[] {
  const ordered = [...regions.filter(({ id }) => first.has(id)), ...regions.filter(({ id }) => !first.has(id))];
  const done: MapRegion[] = [];
  for (const kind of MAP_REGION_KINDS) for (const region of ordered) if (region.kind === kind) {
    const parent = region.parentId === undefined ? undefined : done.find(({ id }) => id === region.parentId);
    if (kind === 'place' && parent === undefined) continue;
    const rest: { -readonly [Key in keyof MapRegion]: MapRegion[Key] } = { ...region }; delete rest.parentId;
    const before = runsByRow(kind === 'private' ? done.filter(({ deck }) => deck === region.deck) : done, kind), inside = kind === 'place' ? runsByRow([parent!], 'region') : null;
    done.push({ ...rest, ...(parent === undefined ? {} : { parentId: parent.id }),
      rows: cutRows(region.rows, (x, y) => regionInRow(before.get(y), x) === null && (inside === null || regionInRow(inside.get(y), x) !== null)) });
  }
  return done;
}

export interface MapRegionWarning {
  readonly code: 'land_without_region' | 'empty_region' | 'same_name';
  readonly regionId?: string;
  readonly tiles?: number;
  readonly tileX?: number;
  readonly tileY?: number;
}
/** Things worth a look that never stop a publication. A map without any region has nothing to say. */
export function mapRegionWarnings(regions: readonly MapRegion[], width: number, height: number,
  isLand: (tileX: number, tileY: number) => boolean): readonly MapRegionWarning[] {
  if (regions.length === 0) return [];
  const warnings: MapRegionWarning[] = [], names = new Set<string>();
  for (const region of regions) {
    if (region.name !== '' && names.has(region.name)) warnings.push({ code: 'same_name', regionId: region.id });
    names.add(region.name);
    if (region.kind === 'island' ? !regions.some(({ parentId }) => parentId === region.id) : region.rows.length === 0) {
      warnings.push({ code: 'empty_region', regionId: region.id });
    }
  }
  let tiles = 0, spot: { readonly tileX: number; readonly tileY: number } | undefined;
  for (let tileY = 0; tileY < height; tileY++) for (let tileX = 0; tileX < width; tileX++) {
    if (!isLand(tileX, tileY) || mapRegionAt(regions, tileX, tileY, 'region') !== null) continue;
    tiles++; spot ??= { tileX, tileY };
  }
  if (spot !== undefined) warnings.push({ code: 'land_without_region', tiles, ...spot });
  return warnings;
}
