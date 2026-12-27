/**
 * The island as farm land sees it, read from the published pieces of the map (wiki: Roadmap/Farms From the Land). World and client read the same pieces with
 * this one function, so they make the same farm, and neither needs the generator of the island.
 */
import { MAP_FEATURE_KINDS } from './map-feature-kinds.js';
import type { FarmIsland } from './farm-land.js';
import { FARM_PLOT, type FarmPlotPlace, type IslandTile, type PlotIsland } from './farm-land-plots.js';
import type { CellPart } from './map-cell-parts.js';
import { SURVIVAL_BIOMES } from './survival-biomes.js';
import type { TerrainTransition } from './terrain-elevation.js';
import { WORLD_CHUNK_HALO, WORLD_CHUNK_SIZE, WORLD_CHUNK_STRIDE, type ChunkJson, type WorldChunk, type WorldChunkManifest } from './world-chunk.js';

export interface FarmChunkSource { readonly manifest: WorldChunkManifest; readonly peekChunk: (cx: number, cy: number) => WorldChunk | undefined }
export interface FarmGround extends FarmIsland, PlotIsland {
  /** What a plot keeps its distance from: houses, bridges, lamps and whatever else people or the story put there. */
  readonly places: readonly IslandTile[];
  /** Scenery that would stand in front of things, including bushes without a solid foot. Only a pitch needs its sightlines checked. */
  readonly cover?: readonly CoverTile[];
}

/** The part of a tile that says which road or floor lies on it. */
export const isRoadPart = ({ slot }: Pick<CellPart, 'slot'>): boolean => slot === 'surface' || (slot.startsWith('path:') && slot !== 'path:trodden' && slot !== 'path:boards');

/** So many island tiles round a plot decide what its farm looks like. */
export const FARM_LAND_REACH = 12;

/** Drawings of what grew or lies there by itself. Anything else was put there, so a drawing nobody thought of keeps farms away and does no harm. */
const WILD = /^(?:tree|nature|resource|tile|scenery_village_(?:rock|pine)|prop_cf_cinder|prop_cf_cliff|prop_isle_bush)_/u;
/** Bushes, rocks, fences and the like: hardly higher than the tile they stand on. Anything else may be as tall as a tree, and the bushes one can hide in are. */
const LOW_COVER = /bush|rock|stump|fallen_log|mushroom|fern|reed|fence|picket|crate|barrel|bench|stool|sack|bale|hay_|crop|flower|rug|planks|lamp|boundary_stone/u;
export interface CoverTile extends IslandTile { readonly low?: true }
const coverTile = (tileX: number, tileY: number, name: string): CoverTile => ({ tileX, tileY, ...(LOW_COVER.test(name) && !name.includes('hide_') && { low: true as const }) });
const WILD_LANDMARK = /tree|flower|grass|rock|stump|fallen_log|pond/u;
const TREE_DRAWING = /^tree_cf_([a-z]+)_(?:mature|young|sapling)$/u;
const TREE_KINDS: ReadonlySet<string> = new Set(['oak', 'birch', 'spruce', 'apple', 'cherry', 'peach', 'pear', 'palm', 'date', 'acacia', 'ashwood', 'cactus']);

type Fields = Readonly<Record<string, ChunkJson>>;
/** The first drawing of every authored object, by the name of its prefab. */
const drawings = new WeakMap<WorldChunkManifest, ReadonlyMap<string, string>>();
function drawingsOf(manifest: WorldChunkManifest): ReadonlyMap<string, string> {
  let known = drawings.get(manifest);
  if (known === undefined) {
    const prefabs = ((manifest.metadata['document'] as Fields | undefined)?.['prefabs'] ?? []) as unknown as readonly { readonly id: string; readonly placements?: readonly { readonly assetName?: string }[] }[];
    drawings.set(manifest, known = new Map(prefabs.map(({ id, placements }) => [id, placements?.[0]?.assetName ?? ''])));
  }
  return known;
}

/** The island round a plot, or null while a piece of it is not there. Tiles outside the map are open sea; asking for tiles further away than the reach is an error. */
export function farmGroundFromChunks(source: FarmChunkSource, plot: FarmPlotPlace, reach = FARM_LAND_REACH, keepTrailsClear = false): FarmGround | null {
  const { manifest } = source, x0 = plot.tileX - reach, y0 = plot.tileY - reach, size = FARM_PLOT + 2 * reach, x1 = x0 + size, y1 = y0 + size;
  const kinds: string[] = new Array<string>(size * size).fill('water'), levels = new Int8Array(size * size), cliffs: string[] = new Array<string>(size * size).fill(''), fixed = new Uint8Array(size * size);
  const trees = new Map<number, string>(), stones = new Map<number, string>(), stairs: { readonly ordinal: number; readonly stair: TerrainTransition }[] = [], places: IslandTile[] = [], cover: CoverTile[] = [];
  const at = (x: number, y: number): number => x < x0 || y < y0 || x >= x1 || y >= y1 ? -1 : (y - y0) * size + x - x0;
  const terrain = (manifest.metadata['terrain'] ?? {}) as Fields, families = (terrain['cliffFamilyIds'] ?? []) as readonly string[], family = String(terrain['defaultCliffFamily'] ?? ''), drawing = drawingsOf(manifest);
  const put = (x: number, y: number, name: string): void => {
    const tree = TREE_DRAWING.exec(name)?.[1], i = at(x, y);
    if (tree !== undefined && i >= 0) trees.set(i, `tree_${TREE_KINDS.has(tree) ? tree : tree === 'fruit' ? 'apple' : 'oak'}`);
  };
  for (let cy = Math.floor(y0 / WORLD_CHUNK_SIZE); cy * WORLD_CHUNK_SIZE < y1; cy += 1) for (let cx = Math.floor(x0 / WORLD_CHUNK_SIZE); cx * WORLD_CHUNK_SIZE < x1; cx += 1) {
    if (cx < 0 || cy < 0 || cx * WORLD_CHUNK_SIZE >= manifest.width || cy * WORLD_CHUNK_SIZE >= manifest.height) continue;
    const chunk = source.peekChunk(cx, cy), left = cx * WORLD_CHUNK_SIZE, top = cy * WORLD_CHUNK_SIZE;
    if (chunk === undefined) return null;
    const { biomes, elevations, cliffFamilies, solidBlocked } = chunk.arrays;
    for (let y = Math.max(y0, top); y < Math.min(y1, top + WORLD_CHUNK_SIZE, manifest.height); y += 1) for (let x = Math.max(x0, left); x < Math.min(x1, left + WORLD_CHUNK_SIZE, manifest.width); x += 1) {
      const from = (y - top + WORLD_CHUNK_HALO) * WORLD_CHUNK_STRIDE + x - left + WORLD_CHUNK_HALO, i = at(x, y), rock = Number(cliffFamilies?.[from] ?? 0);
      kinds[i] = keepTrailsClear && MAP_FEATURE_KINDS[Number(chunk.arrays['features']?.[from])] === 'path' ? 'paving' : SURVIVAL_BIOMES[Number(biomes?.[from] ?? 0)] ?? 'water';
      levels[i] = Number(elevations?.[from] ?? 0);
      cliffs[i] = rock === 0 ? family : families[rock - 1] ?? family;
      fixed[i] = Number(solidBlocked?.[from] ?? 0);
    }
    // A path or a floor that was laid on the ground. A trodden trail leaves it land.
    for (const [local, parts] of Object.entries(chunk.cellParts ?? {})) {
      const i = at(left + Number(local) % WORLD_CHUNK_SIZE, top + Math.floor(Number(local) / WORLD_CHUNK_SIZE));
      if (i >= 0 && (parts as unknown as readonly CellPart[]).some(part => isRoadPart(part) || (keepTrailsClear && part.slot.startsWith('path:')))) kinds[i] = 'paving';
    }
    /** Trees the map made another kind of; their own records still name the first one. */
    const changed: (readonly [number, string])[] = [];
    for (const record of chunk.records) {
      const { tileX: x, tileY: y } = record, value = record.value as Fields, i = at(x, y);
      if (record.kind === 'authority.ground.transition') { if (i >= 0) stairs.push({ ordinal: record.ordinal, stair: value as unknown as TerrainTransition }); continue; }
      if (i < 0 || value['enabled'] === false) continue;
      if (record.kind === 'authority.resource') {
        const kind = String(value['kind']);
        if (value['suppressed'] === true) continue;
        if (kind.startsWith('tree_') || kind === 'cactus') trees.set(i, kind); else stones.set(i, kind);
      } else if (record.kind === 'objects') {
        const name = drawing.get(String(value['prefabId'])) ?? '';
        put(x, y, name);
        if (keepTrailsClear && !/^(?:tile_|nature_(?:flower|grass)|tree_cf_)/u.test(name)) cover.push(coverTile(x, y, name));
        if (!WILD.test(name)) places.push({ tileX: x, tileY: y });
      } else if (record.kind === 'landmarks') {
        const kind = String(value['kind']);
        if (keepTrailsClear && !/grass|flower/u.test(kind)) cover.push(coverTile(x, y, kind));
        if (!WILD_LANDMARK.test(kind)) places.push({ tileX: x, tileY: y });
      } else if (keepTrailsClear && record.kind === 'decoration' && /bush|tree|stump|fallen_log|rock/u.test(String(value['kind']))) {
        cover.push(coverTile(x, y, String(value['kind'])));
      } else if (record.kind === 'resourcePlacements' && typeof value['kind'] === 'string') changed.push([i, value['kind']]);
    }
    for (const [i, kind] of changed) if (trees.has(i)) trees.set(i, kind);
  }
  const read = <T>(list: ArrayLike<T>, x: number, y: number): T => {
    const i = at(x, y);
    if (i < 0) throw new Error(`farm_ground_out_of_reach:${x},${y}`);
    return list[i]!;
  };
  return {
    kind: (x, y) => read(kinds, x, y), level: (x, y) => read(levels, x, y), cliff: (x, y) => read(cliffs, x, y), fixed: (x, y) => read(fixed, x, y) !== 0,
    stairs: stairs.sort((a, b) => a.ordinal - b.ordinal).map(({ stair }) => stair), places, ...(keepTrailsClear && { cover }),
    tree: (x, y) => trees.get(at(x, y)) ?? null,
    things: (x, y) => { const kind = stones.get(at(x, y)); return kind === undefined ? [] : [{ kind, count: 1 }]; },
  };
}
