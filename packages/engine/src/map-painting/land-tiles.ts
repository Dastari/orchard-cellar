/**
 * The question before an island changes its look (wiki: Roadmap/Studio Redesign, The land brush). How a map with painted lands is read lies with the painters,
 * in `@orchard/terrain-painter/map-lands`.
 */
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { TERRAIN_PICTURE_SQUARE as SQUARE } from '@orchard/sim/terrain-pictures';
import { landIsPaintable, landTiles as readLands, paintedIslands, squareName, type LandsOfMap, type LandTiles, type TilesOfMap } from '@orchard/terrain-painter/map-lands';
import type { GroundTerrain, SquarePlace } from './ground-pictures.js';

export { landIsKnown, type LandTiles } from '@orchard/terrain-painter/map-lands';

const known = new WeakMap<TilesOfMap, LandTiles | null>();
/** Read once for the ground, the walls and the sea of a map, as long as they share its tiles. */
export function landTiles(terrain: LandsOfMap, tiles: TilesOfMap): LandTiles | null {
  let lands = known.get(tiles);
  if (lands === undefined) { lands = readLands(terrain, tiles); known.set(tiles, lands); }
  return lands;
}

/** An island that a change hands to the painter of lands as a whole. */
export interface IslandLook {
  /** Names the island and what is asked about it: a yes to one question is no yes to another. */
  readonly id: string;
  /** Squares of 16 x 16 tiles with land in them that look different from now on. */
  readonly squares: readonly SquarePlace[];
  /** The tiles round them, the last ones included, for its name and for a picture of it. */
  readonly tiles: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}

/**
 * Which islands get a new look with this change. One stroke of a land is enough to change a whole island, far beyond the tiles it painted, so nobody may do that
 * without a question: Studio asks and shows both looks, and a publication refuses an island that nobody said yes to. An island that is painted by lands
 * already is not asked about again, unless the change ties another one to it.
 */
export function islandsWithNewLook(before: GroundTerrain, after: GroundTerrain): readonly IslandLook[] {
  const was = landSquares(before), had = squaresWithLand(before);
  return islandsOf(after).flatMap(island => {
    const squares = island.filter(name => had.has(name) && !was.has(name)).map(squareNamed).sort((a, b) => a.squareY - b.squareY || a.squareX - b.squareX); if (squares.length === 0) return [];
    const xs = squares.map(({ squareX }) => squareX), ys = squares.map(({ squareY }) => squareY), tiles = { left: Math.min(...xs) * SQUARE, top: Math.min(...ys) * SQUARE, right: Math.max(...xs) * SQUARE + SQUARE - 1, bottom: Math.max(...ys) * SQUARE + SQUARE - 1 };
    return [{ id: [tiles.left, tiles.top, tiles.right, tiles.bottom, squares.length].join(','), squares, tiles }];
  });
}
/**
 * Refuses a publication that gives an island a new look nobody said yes to, and one without the pictures of that look: all of the island would show tiles.
 * `live` is the map the players see now; it is only read when the new map has painted lands.
 */
export function assertLooksWanted(live: () => GroundTerrain | null, next: GroundTerrain, stale: readonly SquarePlace[], wanted: readonly string[] = []): void {
  if (![...next.cellParts?.values() ?? []].some(landIsPaintable)) return;
  const now = live(); if (now === null) throw new Error('live_map_head_unavailable');
  const changed = islandsWithNewLook(now, next), refused = changed.find(({ id }) => !wanted.includes(id));
  if (refused !== undefined) throw new Error(`island_new_look_not_confirmed:${refused.id}`);
  const missing = new Set(stale.map(({ squareX, squareY }) => squareName(squareX, squareY))), bare = changed.find(({ squares }) => squares.some(({ squareX, squareY }) => missing.has(squareName(squareX, squareY))));
  if (bare !== undefined) throw new Error(`island_new_look_not_painted:${bare.id}`);
}
const biomeIn = ({ width, height, originX: left = 0, originY: top = 0, biomes }: GroundTerrain) => (x: number, y: number): string => (x < left || y < top || x >= left + width || y >= top + height ? 'water' : SURVIVAL_BIOMES[biomes[(y - top) * width + x - left]!] ?? 'water');
const islandsOf = (terrain: GroundTerrain): readonly (readonly string[])[] => paintedIslands(terrain, biomeIn(terrain), [...(terrain.cellParts ?? [])].filter(([, parts]) => landIsPaintable(parts)).map(([i]) => i));
/** Squares of the islands that have a painted land somewhere: they are painted by the painter of lands as a whole. */
export const landSquares = (terrain: GroundTerrain): ReadonlySet<string> => new Set(islandsOf(terrain).flat());
const squareNamed = (name: string): SquarePlace => { const [squareX, squareY] = name.split(',').map(Number) as [number, number]; return { squareX, squareY }; };
function squaresWithLand(terrain: GroundTerrain): ReadonlySet<string> {
  const { width, height, originX: left = 0, originY: top = 0 } = terrain, biome = biomeIn(terrain), found = new Set<string>();
  for (let i = 0; i < width * height; i += 1) { const x = left + i % width, y = top + Math.floor(i / width); if (biome(x, y) !== 'water') found.add(squareName(Math.floor(x / SQUARE), Math.floor(y / SQUARE))); }
  return found;
}
