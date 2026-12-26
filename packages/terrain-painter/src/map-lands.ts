/**
 * What the painter of lands is told about a map (wiki: Roadmap/Studio Redesign, The land brush). A tile says which land it is and how wide the belt to the
 * next land is; how the two run into each other follows from the one table of lands.
 *
 * An island is painted by lands as soon as one of its tiles has a land painted on it, and stays with the painter of today until then. Two islands never
 * share a square, so their shores never meet. The land of ash and fire keeps the painter that draws its sea cliffs and its glow at night: an island with
 * ash or lava that nobody painted as a land is not painted by lands yet.
 *
 * Knows nothing of Studio or of the game's own code: whoever has a map (Studio, the publisher, a farm in the player's game) hands in what lies on its tiles.
 */
import type { MeetingLand } from './cliffs/mix.mjs';
import { meet as meetLands, USUAL as USUAL_BELT, WIDEST as WIDEST_BELT } from './ground/meet.mjs';
import { LAND_NAMES, TABLE as LAND_TABLE } from './ground/table.mjs';
import { STYLES } from './cliffs/styles.mjs';
import { GROUND_WAYS } from './ground.js';
import { LAND_CLEAR_WATERS, LAND_GROUNDS, LAND_PATHS, LAND_WATERS, type LandSquareInput } from './land.js';
import { SQUARE_TILES as SQUARE } from './pack.js';

const GROUNDS: ReadonlySet<string> = new Set(LAND_GROUNDS), WATERS: ReadonlySet<string> = new Set(LAND_WATERS), CLEAR: ReadonlySet<string> = new Set(LAND_CLEAR_WATERS), PATHS: ReadonlySet<string> = new Set(LAND_PATHS), ROCKS: ReadonlySet<string> = new Set(Object.keys(STYLES));
/** Grounds of today's painter that have another name in the painter of lands, and its waters. */
const SAME: Readonly<Record<string, string>> = { sand: 'beach', dsand: 'beach', path: 'dirt', field: 'dirt', blackbeach: 'blackbeach' };
const WATER: Readonly<Record<string, string>> = { sea: 'sea', fresh: 'fresh', lava: 'lava', lavalake: 'lava' };
/** The land that a biome speaks of, where nobody painted one. */
const LAND_OF_BIOME: Readonly<Record<string, string>> = { desert: 'desert', desert_shore: 'desert', desert_ridge: 'desert', oasis: 'desert', oasis_water: 'desert', volcanic_ash: 'volcanic', lava: 'volcanic', black_beach: 'volcanic' };
/** Water, paving and beaches lie in any land: theirs is that of the nearest ground that says one. */
const ANY_LAND: ReadonlySet<string> = new Set(['water', 'freshwater', 'waterfall', 'paving', 'beach', 'coastal_cliff']);
const TRODDEN = 'path:trodden';
/** A belt looks half its width to each side. */
const REACH = WIDEST_BELT / 2;

/** A part of a map tile that somebody chose: `land`, `belt`, `ground`, `kind_of_water`, `rock`, `path:<kind>`. */
export interface LandPart { readonly slot: string; readonly family?: string | undefined }
/** The map, with a biome for each tile. `cellParts` by index: row by row from its top left tile. */
export interface LandsOfMap {
  readonly width: number;
  readonly height: number;
  readonly originX?: number | undefined;
  readonly originY?: number | undefined;
  readonly cellParts?: ReadonlyMap<number, readonly LandPart[]> | undefined;
  /** For a part of a larger map, such as a farm: the squares of islands with painted lands, by `squareName`, as the whole map has them. */
  readonly landSquares?: ReadonlySet<string> | undefined;
  /** The same for its fresh water, tile by tile. 1: painted through and through. 2: it moves. 0: not known. */
  readonly stillWater?: Uint8Array | undefined;
}
/** What today's painter is told about single tiles. A tile outside the map is `water`. */
export interface TilesOfMap extends Required<Pick<LandSquareInput, 'quiet' | 'level' | 'trail'>> {
  readonly kind: (x: number, y: number) => string;
  readonly biome: (x: number, y: number) => string;
}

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

/** Has somebody painted this tile with a land that the painter knows? */
export const landIsPaintable = (parts: readonly LandPart[]): boolean => landIsKnown(parts.find(({ slot }) => slot === 'land')?.family ?? '');

/** Null on a map without painted lands. */
export function landTiles(terrain: LandsOfMap, { kind, quiet, level, trail, biome }: TilesOfMap): LandTiles | null {
  const { width, height, cellParts } = terrain, left = terrain.originX ?? 0, top = terrain.originY ?? 0;
  const painted = [...(cellParts ?? [])].filter(([, parts]) => landIsPaintable(parts));
  const islands = terrain.landSquares ?? new Set(paintedIslands(terrain, biome, painted.map(([i]) => i)).flat());
  if (islands.size === 0) return null;
  const at = (x: number, y: number): number => x < left || y < top || x >= left + width || y >= top + height ? -1 : (y - top) * width + x - left;
  const part = (x: number, y: number, slot: string): string | undefined => { const i = at(x, y); return i < 0 ? undefined : cellParts?.get(i)?.find(one => one.slot === slot)?.family; };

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

  const inland = (x: number, y: number): boolean => WATER[kind(x, y)] === 'fresh';
  const chosenWater = (x: number, y: number): string | null => { const chosen = part(x, y, 'kind_of_water'); return chosen !== undefined && WATERS.has(chosen) ? chosen : null; };
  /** The water a tile would have by itself: the one somebody chose, else the first of its painted land. */
  const wished = (x: number, y: number): string => {
    return chosenWater(x, y) ?? (mark(x, y) === 2 ? LAND_TABLE[landOf(x, y)]!.waters[0]![0] : biome(x, y) === 'oasis_water' ? 'oasis' : 'fresh');
  };
  /**
   * A lake or a river is one water. Some waters are painted through and through, others stay clear so that the game's moving water shows, and the two never
   * meet in one: all of it moves, unless every tile of it wishes for a painted water. Banks and ice follow the land in any case. What runs into the sea,
   * which moves, moves too. 0: not looked at yet. 1: moves. 2: painted.
   */
  const waters = new Uint8Array(width * height);
  const lookAt = (first: number): void => {
    const body = [first]; let still = true, known = 0; waters[first] = 1;
    for (let next = 0; next < body.length; next += 1) {
      const i = body[next]!, x = left + i % width, y = top + Math.floor(i / width); still &&= !CLEAR.has(wished(x, y)); known += [0, 1, -1][terrain.stillWater?.[i] ?? 0]!;
      for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) {
        if (WATER[kind(x + a, y + b)] === 'sea') still = false;
        const to = at(x + a, y + b); if (to >= 0 && waters[to] === 0 && inland(x + a, y + b)) { waters[to] = 1; body.push(to); }
      }
    }
    // On a part of a map the rest of a lake may move although nothing here does. Ice closes tiles of moving water too, so the most tiles decide.
    if (still && known >= 0) for (const i of body) waters[i] = 2;
  };
  const water = (x: number, y: number): string | null => {
    const today = WATER[kind(x, y)]; if (today === undefined) return null;
    // Fire may give way to another painted water, a hot pool for instance, and never to one that moves.
    if (today === 'lava') { const chosen = chosenWater(x, y); return chosen === null || CLEAR.has(chosen) ? today : chosen; }
    const i = at(x, y); if (today !== 'fresh' || i < 0) return today;
    if (waters[i] === 0) lookAt(i);
    return waters[i] === 2 ? wished(x, y) : 'fresh';
  };
  const beside = (land: string): string => LAND_TABLE[land]!.bank['sea'] ?? LAND_TABLE[land]!.bank['any'] ?? 'beach';
  const ground = (x: number, y: number): string | null => {
    const chosen = part(x, y, 'ground'); if (chosen !== undefined && GROUNDS.has(chosen)) return chosen;
    if (mark(x, y) === 2) return biome(x, y) === 'beach' || biome(x, y) === 'black_beach' ? beside(landOf(x, y)) : null;
    const today = kind(x, y); if (WATER[today] !== undefined) return null;
    return SAME[today] ?? (GROUNDS.has(today) ? today : 'grass');
  };
  const path = (x: number, y: number): string | null => {
    const i = at(x, y), laid = i < 0 ? undefined : cellParts?.get(i)?.find(({ slot }) => slot.startsWith('path:') && slot !== TRODDEN); if (laid === undefined) return null;
    const name = laid.slot.slice('path:'.length); if (GROUND_WAYS.includes(name)) return `volcanic.${name}`;
    const style = laid.family === undefined || laid.family === 'own' ? landOf(x, y) : laid.family, full = `${LAND_TABLE[style]?.looks ?? style}.${name}`;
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

/** Name of a square, as `landTiles` and `paintedIslands` use it. */
export const squareName = (x: number, y: number): string => `${x},${y}`;
/** The squares of every island that has one of these painted tiles, with the shore round it. Islands with less than a whole square of open sea between them count as one. */
export function paintedIslands({ width, height, originX: left = 0, originY: top = 0 }: LandsOfMap, biome: (x: number, y: number) => string, tiles: readonly number[]): readonly (readonly string[])[] {
  const own = new Set(tiles), fire = new Set<string>(), land = new Set<string>(), squareOf = (i: number): readonly [number, number] => [Math.floor((left + i % width) / SQUARE), Math.floor((top + Math.floor(i / width)) / SQUARE)];
  for (let i = 0; i < width * height; i += 1) {
    const what = biome(left + i % width, top + Math.floor(i / width)); if (what === 'water') continue;
    const square = squareName(...squareOf(i)); land.add(square); if ((what === 'volcanic_ash' || what === 'lava' || what === 'black_beach') && !own.has(i)) fire.add(square);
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
