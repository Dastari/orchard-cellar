import {
  deckLayer, deckTileKey, MAP_REGION_NAME_MAX, mapRegionRows, resolvedMapBiomeAt, resolvedMapCellAt, settleMapRegions,
  type MapDocumentV2, type MapDocumentV3, type MapPoint, type MapRegion, type MapRegionKind,
} from '@orchard/sim';

/** What the Regions tool does to the names of the land. Knows nothing of buttons; every function gives a new list. */
/** Private areas lie over regions and places, in two layers: the ground, and the decks over it. */
export type RegionLevel = Exclude<MapRegionKind, 'island'> | 'raised';
export const levelOf = ({ kind, deck }: Pick<MapRegion, 'kind' | 'deck'>): RegionLevel | null => kind === 'island' ? null : deck === true ? 'raised' : kind;
const NONE: readonly MapRegion[] = [];
export const regionsOf = (document: MapDocumentV3): readonly MapRegion[] => document.regions ?? NONE;

/** Who holds each tile, as a number: 0 nobody, otherwise one more than the place in the list. */
export type RegionOwners = Readonly<Record<RegionLevel, Uint16Array>>;
const owners = new WeakMap<readonly MapRegion[], RegionOwners & { readonly width: number }>();
export function regionOwners(document: MapDocumentV3): RegionOwners {
  const regions = regionsOf(document), { width, height } = document, known = owners.get(regions);
  if (known?.width === width && known.region.length === width * height) return known;
  const grids = { width, region: new Uint16Array(width * height), place: new Uint16Array(width * height), private: new Uint16Array(width * height), raised: new Uint16Array(width * height) };
  regions.forEach((region, index) => {
    const level = levelOf(region); if (level === null) return;
    const grid = grids[level];
    for (const row of region.rows) for (let at = 1; at < row.length; at += 2) grid.fill(index + 1, row[0]! * width + row[at]!, row[0]! * width + row[at + 1]! + 1);
  });
  owners.set(regions, grids); return grids;
}

const rowsOf = (document: MapDocumentV3, grid: Uint16Array, holds: (owner: number, tile: number) => boolean): MapRegion['rows'] =>
  mapRegionRows(document.width, document.height, (x, y) => holds(grid[y * document.width + x]!, y * document.width + x));

/** Gives tiles to a region or a place. Whoever held them loses them; a place takes nothing outside its region. */
export function paintRegion(document: MapDocumentV3, id: string, tiles: ReadonlySet<number>): readonly MapRegion[] {
  const regions = regionsOf(document), index = regions.findIndex(region => region.id === id), region = regions[index];
  const level = region === undefined ? null : levelOf(region); if (region === undefined || level === null) return regions;
  const grids = regionOwners(document), parent = regions.findIndex(({ id: other }) => other === region.parentId) + 1;
  const rows = rowsOf(document, grids[level], (owner, tile) => owner === index + 1 || tiles.has(tile) && (region.kind !== 'place' || grids.region[tile] === parent));
  return sameRows(rows, region.rows) ? regions : settleMapRegions(regions.map(other => other === region ? { ...region, rows } : other), new Set([id]));
}
/** Takes the name away from tiles, whoever holds them. Without its region a place is gone there too. */
export function eraseRegions(document: MapDocumentV3, level: RegionLevel, tiles: ReadonlySet<number>): readonly MapRegion[] {
  const regions = regionsOf(document), grid = regionOwners(document)[level], hit = new Set([...tiles].map(tile => grid[tile]!)); hit.delete(0);
  if (hit.size === 0) return regions;
  return settleMapRegions(regions.map((region, index) => hit.has(index + 1) ? { ...region, rows: rowsOf(document, grid, (owner, tile) => owner === index + 1 && !tiles.has(tile)) } : region), new Set());
}
const sameRows = (one: MapRegion['rows'], two: MapRegion['rows']): boolean => one.length === two.length && one.every((row, at) => row.length === two[at]!.length && row.every((value, index) => value === two[at]![index]));

export const REGION_FILL_LIMIT = 60_000;
/** The deck over a tile whose floor one walks on, or nothing. */
export const deckOver = (document: MapDocumentV3, tileX: number, tileY: number) => { const over = deckLayer(document.decks)?.tiles.get(deckTileKey(tileX, tileY)); return over?.floor === true ? over.deck : undefined; };
/** The land around a tile up to water, a cliff or another region, or null when it would be too much for one press.
 * Water is filled the same way, up to its banks. Up on a deck it is the floor of that deck, up to its walls. */
export function regionFill(document: MapDocumentV3, start: MapPoint, level: RegionLevel): Set<number> | null {
  const { width, height } = document, grid = regionOwners(document)[level], cells = document as unknown as MapDocumentV2;
  const water = (x: number, y: number) => { const biome = resolvedMapBiomeAt(document, x, y); return biome === 'water' ? 2 : biome === 'freshwater' || biome === 'waterfall' ? 1 : 0; };
  const first = start.tileY * width + start.tileX, owner = grid[first]!, wet = water(start.tileX, start.tileY), step = resolvedMapCellAt(cells, start.tileX, start.tileY).elevation, deck = level === 'raised' ? deckOver(document, start.tileX, start.tileY) : undefined, found = new Set([first]), seen = new Set([first]), next = [first];
  while (next.length > 0) {
    const tile = next.pop()!, x = tile % width, y = (tile - x) / width;
    for (const [u, v] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
      const other = v * width + u; if (u < 0 || v < 0 || u >= width || v >= height || seen.has(other)) continue; seen.add(other);
      if (grid[other] !== owner || (level === 'raised' ? deck === undefined || deckOver(document, u, v) !== deck : water(u, v) !== wet || resolvedMapCellAt(cells, u, v).elevation !== step)) continue;
      found.add(other); next.push(other); if (found.size > REGION_FILL_LIMIT) return null;
    }
  }
  return found;
}

/** The part of the id that stays when the name changes later. */
export function regionId(regions: readonly MapRegion[], name: string): string {
  const base = name.normalize('NFKD').toLowerCase().replace(/['’]/gu, '').replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 48) || 'region', taken = new Set(regions.map(({ id }) => id));
  let id = base; for (let count = 2; taken.has(id); count += 1) id = `${base}-${count}`; return id;
}
/** Why a name cannot be used, in plain words, or null. */
export function regionNameFault(regions: readonly MapRegion[], name: string, own?: string): string | null {
  if (name === '') return 'It needs a name.';
  if (name.length > MAP_REGION_NAME_MAX) return `No more than ${MAP_REGION_NAME_MAX} letters.`;
  return regions.some(region => region.id !== own && region.name.toLowerCase() === name.toLowerCase()) ? 'There is one with this name already.' : null;
}
/** The island or region that a new one belongs to, when this one is chosen. */
export function regionParent(regions: readonly MapRegion[], chosen: MapRegion | undefined, kind: MapRegionKind): string | undefined {
  if (kind === 'island' || kind === 'private' || chosen === undefined) return undefined;
  if (kind === 'place') return chosen.kind === 'region' ? chosen.id : chosen.kind === 'place' ? chosen.parentId : undefined;
  return chosen.kind === 'island' ? chosen.id : chosen.kind === 'region' ? chosen.parentId : regions.find(({ id }) => id === chosen.parentId)?.parentId;
}
export function removeRegion(regions: readonly MapRegion[], id: string): readonly MapRegion[] { return settleMapRegions(regions.filter(region => region.id !== id), new Set()); }
/** `from` goes into `into`: its tiles, and whatever lies in it. */
export function mergeRegions(document: MapDocumentV3, into: string, from: string): readonly MapRegion[] {
  const regions = regionsOf(document), one = regions.findIndex(({ id }) => id === into), two = regions.findIndex(({ id }) => id === from), target = regions[one], source = regions[two];
  if (target === undefined || source === undefined || one === two || target.kind !== source.kind || target.deck !== source.deck || target.kind === 'place' && target.parentId !== source.parentId) return regions;
  const rows = levelOf(target) === null ? target.rows : rowsOf(document, regionOwners(document)[levelOf(target)!], owner => owner === one + 1 || owner === two + 1);
  return settleMapRegions(regions.filter(({ id }) => id !== from).map(region => region.id === into ? { ...region, rows } : region.parentId === from ? { ...region, parentId: into } : region), new Set([into]));
}

/** The list as one reads it: every island with its regions, every region with its places, then what belongs to nobody, then the private areas. */
export function regionTree(regions: readonly MapRegion[]): readonly { readonly region: MapRegion; readonly depth: 0 | 1 | 2 }[] {
  const named = [...regions].sort((a, b) => a.name.localeCompare(b.name)), inside = (parent: string | undefined, kind: MapRegionKind) => named.filter(region => region.kind === kind && region.parentId === parent);
  const land = (parent: string | undefined) => inside(parent, 'region').flatMap(region => [{ region, depth: 1 as const }, ...inside(region.id, 'place').map(place => ({ region: place, depth: 2 as const }))]);
  return [...inside(undefined, 'island').flatMap(region => [{ region, depth: 0 as const }, ...land(region.id)]), ...land(undefined), ...inside(undefined, 'private').map(region => ({ region, depth: 1 as const }))];
}

const middles = new WeakMap<MapRegion['rows'], MapPoint | null>();
/** Where a name stands: the tile of a region that lies farthest from its border. */
export function regionMiddle({ rows }: Pick<MapRegion, 'rows'>): MapPoint | null {
  const known = middles.get(rows); if (known !== undefined) return known;
  let left = Infinity, right = -1; for (const row of rows) { left = Math.min(left, row[1]!); right = Math.max(right, row.at(-1)!); }
  if (right < 0) { middles.set(rows, null); return null; }
  // One free tile around, then the distance to the border in two passes.
  const top = rows[0]![0]!, wide = right - left + 3, tall = rows.at(-1)![0]! - top + 3, far = new Uint16Array(wide * tall);
  for (const row of rows) for (let at = 1; at < row.length; at += 2) far.fill(0xffff, (row[0]! - top + 1) * wide + row[at]! - left + 1, (row[0]! - top + 1) * wide + row[at + 1]! - left + 2);
  const near = (at: number, steps: readonly number[]) => { if (far[at] !== 0) far[at] = Math.min(far[at]!, ...steps.map(step => far[at + step]! + 1)); };
  for (let at = wide; at < far.length - wide; at += 1) near(at, [-1, -wide]); for (let at = far.length - wide - 1; at >= wide; at -= 1) near(at, [1, wide]);
  let best = 0; for (let at = 0; at < far.length; at += 1) if (far[at]! > far[best]!) best = at;
  const middle = { tileX: best % wide + left - 1, tileY: Math.floor(best / wide) + top - 1 }; middles.set(rows, middle); return middle;
}

export interface LandWithoutRegion { readonly tiles: number; /** In the middle of the largest piece. */ readonly at: MapPoint }
const lands = new WeakMap<MapDocumentV3['cells'], Uint8Array>();
/** Land that nobody has named, or null when all of it has a name. */
export function landWithoutRegion(document: MapDocumentV3): LandWithoutRegion | null {
  const { width, height } = document, { region } = regionOwners(document); let land = lands.get(document.cells);
  if (land === undefined) { land = new Uint8Array(width * height); for (let at = 0; at < land.length; at += 1) land[at] = resolvedMapBiomeAt(document, at % width, Math.floor(at / width)) === 'water' ? 0 : 1; lands.set(document.cells, land); }
  const seen = new Uint8Array(land.length); let tiles = 0, best: number[] = [];
  for (let start = 0; start < land.length; start += 1) {
    if (land[start] === 0 || region[start] !== 0 || seen[start] === 1) continue; const piece = [start]; seen[start] = 1;
    for (let next = 0; next < piece.length; next += 1) { const at = piece[next]!, x = at % width; for (const other of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) if (other >= 0 && other < land.length && land[other] === 1 && region[other] === 0 && seen[other] === 0) { seen[other] = 1; piece.push(other); } }
    tiles += piece.length; if (piece.length > best.length) best = piece;
  }
  if (tiles === 0) return null; best.sort((a, b) => a - b); const middle = best[Math.floor(best.length / 2)]!; return { tiles, at: { tileX: middle % width, tileY: Math.floor(middle / width) } };
}
