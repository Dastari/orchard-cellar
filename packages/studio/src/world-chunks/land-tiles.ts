/**
 * What the painter of lands is told about a map (wiki: Roadmap/Studio Redesign, The land brush). A tile says which land it is and how wide the belt to the
 * next land is; how the two run into each other follows from the painter's one table.
 *
 * An island is painted by lands as soon as one of its tiles has a land painted on it, and stays with the painter of today until then. Two islands never
 * share a square, so their shores never meet. The land of ash and fire keeps the painter that draws its sea cliffs and its glow at night: an island with
 * ash or lava that nobody painted as a land is not painted by lands yet.
 */
import { SURVIVAL_BIOMES, landIsWritten, type CellPart } from '@orchard/sim';
import { TERRAIN_PICTURE_SQUARE as SQUARE } from '@orchard/sim/terrain-pictures';
import { LAND_GROUNDS, LAND_NAMES, LAND_PATHS, LAND_TABLE, LAND_WATERS, USUAL_BELT, WALL_KINDS, WIDEST_BELT, meetLands, type LandSquareInput, type MeetingLand } from '@orchard/terrain-painter';
import type { GroundTerrain, GroundTiles, SquarePlace } from './ground-pictures.js';

const GROUNDS: ReadonlySet<string> = new Set(LAND_GROUNDS), WATERS: ReadonlySet<string> = new Set(LAND_WATERS), PATHS: ReadonlySet<string> = new Set(LAND_PATHS), ROCKS: ReadonlySet<string> = new Set(WALL_KINDS);
/** Grounds of today's painter that have another name in the painter of lands, and its waters. */
const SAME: Readonly<Record<string, string>> = { sand: 'beach', dsand: 'beach', path: 'dirt', field: 'dirt' };
const WATER: Readonly<Record<string, string>> = { sea: 'sea', fresh: 'fresh', lava: 'lava', lavalake: 'lava' };
/** The land that a biome speaks of, where nobody painted one. */
const LAND_OF_BIOME: Readonly<Record<string, string>> = { desert: 'desert', desert_shore: 'desert', desert_ridge: 'desert', oasis: 'desert', oasis_water: 'desert', volcanic_ash: 'volcanic', lava: 'volcanic' };
/** Water, paving and beaches lie in any land: theirs is that of the nearest ground that says one. */
const ANY_LAND: ReadonlySet<string> = new Set(['water', 'freshwater', 'waterfall', 'paving', 'beach', 'coastal_cliff']);
const TRODDEN = 'path:trodden';
/** A belt looks half its width to each side. */
const REACH = WIDEST_BELT / 2;

export interface LandTiles {
  /** Does this square belong to an island with painted lands? */
  readonly here: (squareX: number, squareY: number) => boolean;
  readonly input: (x0: number, y0: number) => LandSquareInput;
  /** The land whose ground shows on a tile. */
  readonly land: (x: number, y: number) => string;
  /** Name of the ground of a tile, for the walls beside it. All water inland is `fresh` to them. */
  readonly soil: (x: number, y: number) => string;
  /** The water of a tile, by its name in the table of lands. */
  readonly water: (x: number, y: number) => string | null;
  /** The rocks that share a tile. */
  readonly rock: (x: number, y: number) => readonly MeetingLand[];
}

/** A land that may lie on a map: known to the painter, and approved. */
export const landIsKnown = (name: string): boolean => LAND_TABLE[name] !== undefined && LAND_TABLE[name]!.draft !== true;

const isPainted = (parts: readonly CellPart[]): boolean => landIsWritten(parts) && landIsKnown(parts.find(({ slot }) => slot === 'land')?.family ?? '');

/** Null on a map without painted lands. */
export function landTiles(terrain: GroundTerrain, { kind, quiet, level, trail, biome }: GroundTiles & { readonly biome: (x: number, y: number) => string }): LandTiles | null {
  const { width, height, cellParts } = terrain, left = terrain.originX ?? 0, top = terrain.originY ?? 0;
  const painted = [...(cellParts ?? [])].filter(([, parts]) => isPainted(parts));
  const islands = new Set(paintedIslands(terrain, biome, painted.map(([i]) => i)).flat());
  if (islands.size === 0) return null;
  const at = (x: number, y: number): number => x < left || y < top || x >= left + width || y >= top + height ? -1 : (y - top) * width + x - left;
  const part = (x: number, y: number, slot: CellPart['slot']): string | undefined => { const i = at(x, y); return i < 0 ? undefined : cellParts?.get(i)?.find(one => one.slot === slot)?.family; };

  /** 0: nobody painted here, and nobody within reach of a belt. 1: within reach. 2: painted. */
  const near = new Uint8Array(width * height), lands = new Uint8Array(width * height), queue = new Int32Array(width * height);
  for (const [i] of painted) {
    const x = i % width, y = Math.floor(i / width);
    for (let b = -REACH; b <= REACH; b += 1) for (let a = -REACH; a <= REACH; a += 1) if (x + a >= 0 && y + b >= 0 && x + a < width && y + b < height && Math.sqrt(a * a + b * b) - .5 < REACH) near[i + b * width + a] ||= 1;
  }
  for (const [i] of painted) near[i] = 2;
  let end = 0;
  for (let i = 0; i < lands.length; i += 1) {
    const x = left + i % width, y = top + Math.floor(i / width), own = near[i] === 2 ? part(x, y, 'land')! : ANY_LAND.has(biome(x, y)) ? null : LAND_OF_BIOME[biome(x, y)] ?? 'green';
    if (own !== null) { lands[i] = LAND_NAMES.indexOf(own) + 1; queue[end] = i; end += 1; }
  }
  for (let next = 0; next < end; next += 1) {
    const i = queue[next]!, x = i % width, reach = (to: number, inside: boolean): void => { if (inside && lands[to] === 0) { lands[to] = lands[i]!; queue[end] = to; end += 1; } };
    reach(i - width, i >= width); reach(i + 1, x < width - 1); reach(i + width, i + width < lands.length); reach(i - 1, x > 0);
  }
  const landOf = (x: number, y: number): string => { const i = at(Math.max(left, Math.min(left + width - 1, x)), Math.max(top, Math.min(top + height - 1, y))); return LAND_NAMES[lands[i]! - 1] ?? 'green'; };
  const mark = (x: number, y: number): number => { const i = at(x, y); return i < 0 ? 0 : near[i]!; };

  const water = (x: number, y: number): string | null => {
    const today = WATER[kind(x, y)]; if (today === undefined || today === 'sea') return today ?? null;
    const chosen = part(x, y, 'kind_of_water'); if (chosen !== undefined && WATERS.has(chosen)) return chosen;
    return mark(x, y) === 2 && today !== 'lava' ? 'own' : biome(x, y) === 'oasis_water' ? 'oasis' : today;
  };
  const beside = (land: string): string => LAND_TABLE[land]!.bank['sea'] ?? LAND_TABLE[land]!.bank['any'] ?? 'beach';
  const ground = (x: number, y: number): string | null => {
    const chosen = part(x, y, 'ground'); if (chosen !== undefined && GROUNDS.has(chosen)) return chosen;
    if (mark(x, y) === 2) return biome(x, y) === 'beach' ? beside(landOf(x, y)) : null;
    const today = kind(x, y); if (WATER[today] !== undefined) return null;
    return SAME[today] ?? (GROUNDS.has(today) ? today : 'grass');
  };
  const path = (x: number, y: number): string | null => {
    const i = at(x, y), laid = i < 0 ? undefined : cellParts?.get(i)?.find(({ slot }) => slot.startsWith('path:') && slot !== TRODDEN); if (laid === undefined) return null;
    const name = laid.slot.slice('path:'.length), style = laid.family === undefined || laid.family === 'own' ? landOf(x, y) : laid.family, full = `${LAND_TABLE[style]?.looks ?? style}.${name}`;
    return !PATHS.has(full) ? null : style === laid.family ? full : name;
  };
  const belt = (x: number, y: number): number => { const own = part(x, y, 'belt'); return own !== undefined ? Number(own) : mark(x, y) === 0 ? 0 : LAND_TABLE[landOf(x, y)]!.belt ?? USUAL_BELT; };
  const met = meetLands({ land: landOf, belt, ground, water, path });

  const own = (x: number, y: number): string => { const chosen = part(x, y, 'rock'); return chosen !== undefined && ROCKS.has(chosen) ? chosen : LAND_TABLE[landOf(x, y)]!.rocks[0]!; };
  return {
    here: (squareX, squareY) => islands.has(`${squareX},${squareY}`),
    land: (x, y) => met.tile(x, y).land,
    soil: (x, y) => { const { water: wet, ground: dry } = met.tile(x, y); return wet === null ? dry : wet === 'sea' ? 'sea' : 'fresh'; },
    water: (x, y) => met.tile(x, y).water,
    rock: (x, y) => met.mix(x, y).map(({ land, share }) => ({ land, share, rock: land === landOf(x, y) ? own(x, y) : LAND_TABLE[land]!.rocks[0]! })),
    input: (x0, y0) => ({ x0, y0, ground: (x, y) => met.tile(x, y).ground, water: (x, y) => met.tile(x, y).water, path: (x, y) => met.tile(x, y).path, quiet, level, trail }),
  };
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
  if (![...next.cellParts?.values() ?? []].some(isPainted)) return;
  const now = live(); if (now === null) throw new Error('live_map_head_unavailable');
  const changed = islandsWithNewLook(now, next), refused = changed.find(({ id }) => !wanted.includes(id));
  if (refused !== undefined) throw new Error(`island_new_look_not_confirmed:${refused.id}`);
  const missing = new Set(stale.map(({ squareX, squareY }) => squareName(squareX, squareY))), bare = changed.find(({ squares }) => squares.some(({ squareX, squareY }) => missing.has(squareName(squareX, squareY))));
  if (bare !== undefined) throw new Error(`island_new_look_not_painted:${bare.id}`);
}
const biomeIn = ({ width, height, originX: left = 0, originY: top = 0, biomes }: GroundTerrain) => (x: number, y: number): string => (x < left || y < top || x >= left + width || y >= top + height ? 'water' : SURVIVAL_BIOMES[biomes[(y - top) * width + x - left]!] ?? 'water');
const islandsOf = (terrain: GroundTerrain): readonly (readonly string[])[] => paintedIslands(terrain, biomeIn(terrain), [...(terrain.cellParts ?? [])].filter(([, parts]) => isPainted(parts)).map(([i]) => i));
const landSquares = (terrain: GroundTerrain): ReadonlySet<string> => new Set(islandsOf(terrain).flat());
const squareName = (x: number, y: number): string => `${x},${y}`;
const squareNamed = (name: string): SquarePlace => { const [squareX, squareY] = name.split(',').map(Number) as [number, number]; return { squareX, squareY }; };
function squaresWithLand(terrain: GroundTerrain): ReadonlySet<string> {
  const { width, height, originX: left = 0, originY: top = 0 } = terrain, biome = biomeIn(terrain), found = new Set<string>();
  for (let i = 0; i < width * height; i += 1) { const x = left + i % width, y = top + Math.floor(i / width); if (biome(x, y) !== 'water') found.add(squareName(Math.floor(x / SQUARE), Math.floor(y / SQUARE))); }
  return found;
}

/** The squares of every island that has one of these painted tiles, with the shore round it. Islands with less than a whole square of open sea between them count as one. */
function paintedIslands({ width, height, originX: left = 0, originY: top = 0 }: GroundTerrain, biome: (x: number, y: number) => string, tiles: readonly number[]): readonly (readonly string[])[] {
  const own = new Set(tiles), fire = new Set<string>(), land = new Set<string>(), squareOf = (i: number): readonly [number, number] => [Math.floor((left + i % width) / SQUARE), Math.floor((top + Math.floor(i / width)) / SQUARE)];
  for (let i = 0; i < width * height; i += 1) {
    const what = biome(left + i % width, top + Math.floor(i / width)); if (what === 'water') continue;
    const square = squareName(...squareOf(i)); land.add(square); if ((what === 'volcanic_ash' || what === 'lava') && !own.has(i)) fire.add(square);
  }
  const found = new Set<string>(), all: string[][] = [];
  for (const tile of tiles) {
    if (found.has(squareName(...squareOf(tile)))) continue;
    const island = new Set<string>(), next = [squareOf(tile)]; let burns = false;
    for (let square = next.pop(); square !== undefined; square = next.pop()) {
      if (found.has(squareName(...square))) continue;
      found.add(squareName(...square)); burns ||= fire.has(squareName(...square));
      for (let b = -2; b <= 2; b += 1) for (let a = -2; a <= 2; a += 1) {
        const to = [square[0] + a, square[1] + b] as const;
        if (Math.abs(a) < 2 && Math.abs(b) < 2) island.add(squareName(...to));
        if (land.has(squareName(...to)) && !found.has(squareName(...to))) next.push(to);
      }
    }
    if (!burns) all.push([...island]);
  }
  return all;
}
