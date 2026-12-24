import type { MapBiomeId } from './biomes.js';
import { mapCellKey, resolvedMapCellAt } from './map-document.js';
import { resolvedMapBiomeAt, terrainDocumentForMapV3, type MapDocumentV3 } from './map-document-v3.js';
import type { MapPoint } from './map-editing.js';
import { mapObjectCollisionCells } from './map-object-records.js';
import { resourcePlacementChanges } from './map-resource-placement.js';
import { pavingFamilyOf } from './paving-ground.js';

/**
 * What grows wild gives way to what is built. Trees go to the nearest free ground of their own kind, small growth goes away, and
 * whatever is neither is left where it stands and named. Trees of the world itself (`rows`) can only be moved by a map, never
 * taken away: the world refuses that.
 */
export interface WildRow extends MapPoint { readonly id: string; readonly kind: string; /** True for a tree the world lets a map move. */ readonly tree: boolean }
export interface MovedTree { readonly id: string; readonly from: MapPoint; readonly to: MapPoint; /** A tree of the world, or one that the map draws. */ readonly of: 'world' | 'map' }
export interface ClearedGround {
  readonly document: MapDocumentV3; readonly moved: readonly MovedTree[]; readonly cleared: number;
  /** Rows of the world and things of the map that stand on closed ground and are not wild growth, or found no room. */
  readonly left: readonly (MapPoint & { readonly id: string; readonly kind: string; readonly of: 'world' | 'map' })[];
}
export interface ClosedGround {
  /** The map before it was built on: a tree looks for the ground it grew on. */
  readonly before: MapDocumentV3;
  /** Tiles nothing may grow on any more, and tiles that were water and are dry now. */
  readonly closed: readonly MapPoint[]; readonly drained?: readonly MapPoint[];
  /** Every row of the world Studio knows of, trees or not: nothing is moved on top of them. */
  readonly rows: readonly WildRow[];
  /** Small plants and stones that the island grows by itself. A map cannot take one out of a list, only say that it is gone. */
  readonly grown?: readonly GrownPlant[];
}
export interface GrownPlant extends MapPoint { readonly id: number; readonly kind: string }

const GROWN_IN_WATER = /^nature_(?:lily_pad|water_|cattail|fish_shadow)/u;
/** Whether the map says that this plant is gone. The game knows all three spellings. */
export const grownPlantGone = (gone: ReadonlySet<string>, id: number): boolean => gone.has(`decoration-${id}`) || gone.has(`decoration:${id}`) || gone.has(String(id));
/** Plants that lose their ground: those of the land on closed tiles, those of the water where it is dry now. */
function clearGrown(document: MapDocumentV3, grown: readonly GrownPlant[], shut: ReadonlySet<string>, dry: ReadonlySet<string>): { readonly document: MapDocumentV3; readonly cleared: number } {
  const known = new Set(document.generatedSuppressions);
  const lost = grown.filter(({ id, kind, tileX, tileY }) => (GROWN_IN_WATER.test(kind) ? dry : shut).has(mapCellKey(tileX, tileY)) && !grownPlantGone(known, id));
  return lost.length === 0 ? { document, cleared: 0 } : { document: { ...document, generatedSuppressions: [...document.generatedSuppressions, ...lost.map(({ id }) => `decoration-${id}`)].sort() }, cleared: lost.length };
}

const TREE = /^(?:tree_(?!.*stump)|scenery_village_pine)/u;
const GROWTH = /^(?:nature_cf_(?:grass|flower_grass|mushroom|bush|fern)|prop_cf_flowers|prop_cf_cinder_(?:blossom|detail_\w*shrub)|tree_\w*stump)/u;
const WATER_GROWTH = /^nature_cf_(?:water_flower|water_grass|cattail|lily_pad)/u;
export type WildKind = 'tree' | 'growth' | 'water_growth';
/** What a drawing of the map is, by the name of its picture; null for everything somebody made. */
export const wildKindOf = (assetName: string): WildKind | null => TREE.test(assetName) ? 'tree' : WATER_GROWTH.test(assetName) ? 'water_growth' : GROWTH.test(assetName) ? 'growth' : null;

const GRASSES: ReadonlySet<MapBiomeId> = new Set<MapBiomeId>(['meadow', 'plains', 'forest', 'valley', 'highland', 'ridge']);
/** How far a tree goes to stand free, and how far when there is no other room. */
const NEAR = 12, FAR = 40;
/** Tiles around stairs that stay open. */
const STAIR_ROOM = 3;
const AROUND: readonly (readonly [number, number])[] = Array.from({ length: (FAR * 2 + 1) ** 2 }, (_, i) => [i % (FAR * 2 + 1) - FAR, Math.floor(i / (FAR * 2 + 1)) - FAR] as const)
  .filter(([x, y]) => x * x + y * y <= FAR * FAR).sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2 || a[1] - b[1] || a[0] - b[0]);
const CLOSE = AROUND.filter(([x, y]) => x * x + y * y <= NEAR * NEAR);
const square = (reach: number): (readonly [number, number])[] => AROUND.filter(([x, y]) => Math.abs(x) <= reach && Math.abs(y) <= reach);
const RING = square(1), SLOPE = square(2);

export function clearWildGrowth(painted: MapDocumentV3, { before, closed, drained = [], rows, grown = [] }: ClosedGround): ClearedGround {
  const shut = new Set(closed.map(({ tileX, tileY }) => mapCellKey(tileX, tileY))), dry = new Set(drained.map(({ tileX, tileY }) => mapCellKey(tileX, tileY)));
  if (shut.size === 0 && dry.size === 0) return { document: painted, moved: [], cleared: 0, left: [] };
  const { document, cleared: lost } = clearGrown(painted, grown, shut, dry);
  const nothing: ClearedGround = { document, moved: [], cleared: lost, left: [] };
  const wild = new Map(document.prefabs.map(({ id, placements }) => [id, wildKindOf(placements[0]?.assetName ?? '')])), names = new Map(document.prefabs.map(({ id, title }) => [id, title]));
  const at = ({ tileX, tileY }: MapPoint) => mapCellKey(tileX, tileY), gone = new Set<string>(), left: { id: string; kind: string; of: 'world' | 'map'; tileX: number; tileY: number }[] = [];
  const trees: (MapPoint & { readonly id: string; readonly of: 'world' | 'map'; readonly kind: string })[] = [];
  for (const row of rows) if (shut.has(at(row))) (row.tree ? trees : left).push({ id: row.id, kind: row.kind, of: 'world', tileX: row.tileX, tileY: row.tileY });
  for (const object of document.objects) {
    if (!object.enabled || object.layer === 'ground') continue;
    const kind = wild.get(object.prefabId) ?? null, own = shut.has(at(object));
    const name = names.get(object.prefabId) ?? object.prefabId;
    if (kind === 'tree') { if (own) trees.push({ id: object.id, kind: name, of: 'map', tileX: object.tileX, tileY: object.tileY }); }
    else if (kind === 'growth') { if (own) gone.add(object.id); }
    else if (kind === 'water_growth') { if (dry.has(at(object))) gone.add(object.id); }
  }
  if (trees.length === 0 && gone.size === 0) return left.length === 0 ? nothing : { ...nothing, left };

  const moved = trees.length === 0 ? [] : roomForTrees(before, document, shut, rows, wild, trees);
  const objects = new Map<string, MapPoint>(), placed = new Map((document.resourcePlacements ?? []).map(placement => [placement.id, placement]));
  for (const { id, of, from, to } of moved) {
    if (of === 'map') { objects.set(id, to); continue; }
    const next = { ...(placed.get(id) ?? { id, originTileX: from.tileX, originTileY: from.tileY }), ...to };
    if (resourcePlacementChanges(next)) placed.set(id, next); else placed.delete(id);
  }
  const found = new Set(moved.map(({ of, id }) => `${of}:${id}`));
  // A tree of the map without room goes like the growth around it; one of the world stays and is named.
  for (const tree of trees) if (!found.has(`${tree.of}:${tree.id}`)) { if (tree.of === 'map') gone.add(tree.id); else left.push(tree); }
  const terrain = terrainDocumentForMapV3(document);
  const next: MapDocumentV3['objects'][number][] = [];
  for (const object of document.objects) {
    if (gone.has(object.id)) continue;
    const to = objects.get(object.id);
    next.push(to === undefined ? object : { ...object, ...to, elevation: resolvedMapCellAt(terrain, to.tileX, to.tileY).elevation });
  }
  const rest: { -readonly [K in keyof MapDocumentV3]: MapDocumentV3[K] } = { ...document }; delete rest.resourcePlacements;
  return {
    document: { ...rest, objects: gone.size > 0 || objects.size > 0 ? next : document.objects, ...(placed.size > 0 ? { resourcePlacements: [...placed.values()].sort((a, b) => a.id < b.id ? -1 : 1) } : {}) },
    moved, cleared: gone.size + lost, left,
  };
}

function roomForTrees(before: MapDocumentV3, document: MapDocumentV3, shut: ReadonlySet<string>, rows: readonly WildRow[], wild: ReadonlyMap<string, WildKind | null>,
  trees: readonly (MapPoint & { readonly id: string; readonly of: 'world' | 'map' })[]): MovedTree[] {
  const terrain = terrainDocumentForMapV3(document), { width, height } = document;
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const { tileX, tileY } of trees) { box.minX = Math.min(box.minX, tileX - FAR); box.maxX = Math.max(box.maxX, tileX + FAR); box.minY = Math.min(box.minY, tileY - FAR); box.maxY = Math.max(box.maxY, tileY + FAR); }
  const inBox = (x: number, y: number, room = 0) => x >= box.minX - room && x <= box.maxX + room && y >= box.minY - room && y <= box.maxY + room;
  // Where something stands. Trees keep a tile to each other where they can; small growth is no hindrance.
  const taken = new Set<string>(), solid = new Set<string>();
  for (const { tileX, tileY } of rows) if (inBox(tileX, tileY)) taken.add(mapCellKey(tileX, tileY));
  for (const object of document.objects) {
    if (!object.enabled || object.layer === 'ground' || !inBox(object.tileX, object.tileY, 16)) continue;
    const kind = wild.get(object.prefabId) ?? null; if (kind === 'growth' || kind === 'water_growth') continue;
    taken.add(mapCellKey(object.tileX, object.tileY));
    for (const { tileX, tileY, collisionMask } of mapObjectCollisionCells(document, object)) if (collisionMask !== 0) solid.add(mapCellKey(tileX, tileY));
  }
  const stairs = (document.transitions ?? []).flatMap(({ lowerTileX, lowerTileY, upperTileX, upperTileY }) => [[lowerTileX, lowerTileY], [upperTileX, upperTileY]] as const).filter(([x, y]) => inBox(x, y, STAIR_ROOM));
  const cells = new Map<number, { readonly ground: string; readonly elevation: number; readonly wet: boolean }>();
  const cell = (x: number, y: number) => {
    const key = y * width + x; let known = cells.get(key);
    if (known === undefined) {
      const { surface, feature, elevation, parts, collision } = resolvedMapCellAt(terrain, x, y), biome = resolvedMapBiomeAt(document, x, y), wet = surface === 'water' || feature === 'river';
      known = { ground: wet || collision === 'force_block' || pavingFamilyOf(parts) !== null || feature !== 'none' ? '' : GRASSES.has(biome) || biome === 'freshwater' ? 'grass' : biome, elevation, wet };
      cells.set(key, known);
    }
    return known;
  };
  const inside = (x: number, y: number) => x >= 2 && y >= 2 && x < width - 2 && y < height - 2, open = new Map<number, string>();
  /** The ground of a tile a tree can stand on, else ''. */
  const openAt = (x: number, y: number): string => {
    if (!inside(x, y)) return '';
    const index = y * width + x, known = open.get(index); if (known !== undefined) return known;
    const { ground, elevation } = cell(x, y), key = mapCellKey(x, y);
    const fits = ground !== '' && !shut.has(key) && !solid.has(key) && !RING.some(([dx, dy]) => cell(x + dx, y + dy).wet) && !SLOPE.some(([dx, dy]) => cell(x + dx, y + dy).elevation !== elevation)
      && !stairs.some(([sx, sy]) => Math.abs(sx - x) <= STAIR_ROOM && Math.abs(sy - y) <= STAIR_ROOM);
    const result = fits ? ground : ''; open.set(index, result); return result;
  };
  const free = (x: number, y: number, apart: boolean) => apart ? !RING.some(([dx, dy]) => taken.has(mapCellKey(x + dx, y + dy))) : !taken.has(mapCellKey(x, y));
  const moved: MovedTree[] = [];
  // The same trees go to the same places, whatever order they were handed in.
  for (const tree of [...trees].sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX || (a.id < b.id ? -1 : 1))) {
    const { tileX, tileY } = tree, biome = resolvedMapBiomeAt(before, tileX, tileY);
    const own = GRASSES.has(biome) || biome === 'freshwater' ? 'grass' : biome;
    taken.delete(mapCellKey(tileX, tileY));
    const find = (tiles: readonly (readonly [number, number])[], apart: boolean) => tiles.find(([dx, dy]) => openAt(tileX + dx, tileY + dy) === own && free(tileX + dx, tileY + dy, apart));
    const spot = find(CLOSE, true) ?? find(CLOSE, false) ?? find(AROUND, true) ?? find(AROUND, false);
    if (spot === undefined) { taken.add(mapCellKey(tileX, tileY)); continue; }
    const to = { tileX: tileX + spot[0], tileY: tileY + spot[1] };
    taken.add(mapCellKey(to.tileX, to.tileY)); moved.push({ id: tree.id, of: tree.of, from: { tileX, tileY }, to });
  }
  return moved;
}
