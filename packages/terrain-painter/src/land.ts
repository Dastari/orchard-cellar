import { fnv } from './cliffs/square.mjs';
import {
  CLEAR, GROUND_NAMES, layerSquare, NEAR, PATH_NAMES, PATH_NEAR, SIDE, VERSION, WATER_NAMES, type LayerSquareInput,
} from './ground/layer-square.mjs';
import { LAND_OF } from './ground/grounds.mjs';
import { shade, SUNK, type SunkMap } from './ground/sunk.mjs';
import type { PaintedGround } from './ground.js';
import { once, ROUND, shown, takeTiles } from './near.js';
import { packSquare } from './pack.js';
import { squareTrail, type SquareTrail, type TrailInput } from './trail.js';
import { overWays, WAYS } from './volcano/ways.mjs';

export interface LandSquareInput extends LayerSquareInput, TrailInput {
  /** Top left map tile of the square. */
  readonly x0: number;
  readonly y0: number;
  /**
   * Height of a map tile. Each height is painted by itself, so nothing runs over a rim. The picture stays in map tiles;
   * lifting them is up to whoever draws. Below 0 lies the floor of a hollow, in shade. Asked up to eleven tiles round the
   * square, and further below it when there is a hollow.
   */
  readonly level?: (x: number, y: number) => number;
}

/** Goes up with every change of a pixel, and is part of a picture's name. */
export const LAND_PAINTER_VERSION: number = VERSION;
/** The grounds, waters and paths a map tile may name. Every ground carries; water is closed to feet unless boards lie on it, see `landCarries`. */
export const LAND_GROUNDS: readonly string[] = Object.freeze([...GROUND_NAMES]);
export const LAND_WATERS: readonly string[] = Object.freeze([...WATER_NAMES]);
/** Ways of the volcanic land. They are one kind of stone, whatever land they run through. */
const MADE = new Map(WAYS.map(name => [`volcanic.${name}`, name]));
export const LAND_PATHS: readonly string[] = Object.freeze([...PATH_NAMES, ...MADE.keys()]);
/** Waters that stay clear away from the shore, so that the game's moving water shows. */
export const LAND_CLEAR_WATERS: readonly string[] = Object.freeze([...CLEAR]);

const isBoards = (path: string | null): boolean => path?.endsWith('.boards') ?? false;

/** Can one walk on this tile, as far as its ground goes? What stands on it is not asked here. */
export const landCarries = ({ water, path }: { readonly water: string | null; readonly path: string | null }): boolean => water === null || isBoards(path);

const GROUNDS = new Set(LAND_GROUNDS), WATERS = new Set(LAND_WATERS), PATHS = new Set(LAND_PATHS), OPEN = new Set(LAND_CLEAR_WATERS);

interface Tile { readonly ground: string; readonly over: number; readonly water: string | null; readonly quiet: boolean }
/** What the painter gets to see: everything of the 26 x 26 tiles, and the paths of 36 x 36. */
interface View { readonly tiles: readonly Tile[]; readonly paths: readonly (string | null)[]; readonly name: string }
/** The views of a square, and for each of its 16 x 16 tiles the view it is painted from. */
interface Seen { readonly views: readonly View[]; readonly from: readonly number[]; readonly hollow: Hollow | null; readonly trail: SquareTrail | null }
/** What the shade of a hollow depends on, and its part of the name. */
interface Hollow extends SunkMap { readonly name: string }

const WIDE = SIDE + NEAR * 2, PATH_WIDE = SIDE + PATH_NEAR * 2;

function read({ x0, y0, ground, over, water, path, quiet, level, trail }: LandSquareInput): Seen {
  const known = (names: ReadonlySet<string>, what: string, name: string, x: number, y: number): string => {
    if (!names.has(name)) throw new Error(`unknown_${what}:${name}:${x},${y}`);
    return name;
  };
  const tileAt = once((x, y): Tile => {
    const wet = water?.(x, y) ?? null;
    return {
      water: wet === null ? null : known(WATERS, 'water', wet, x, y),
      ground: wet === null ? known(GROUNDS, 'ground', ground(x, y), x, y) : '',
      over: wet === null ? over?.(x, y) ?? 0 : 0,
      quiet: quiet?.(x, y) ?? false,
    };
  });
  const pathAt = once((x, y) => {
    const name = path?.(x, y) ?? null;
    return name === null ? null : known(PATHS, 'path', name, x, y);
  });
  const levelAt = once((x, y) => level?.(x, y) ?? 0);
  /** A tile of another height takes everything from the nearest tile of this one; a path runs on for one tile only. */
  const view = (height: number): View => {
    const tiles: Tile[] = [], paths: (string | null)[] = [];
    const step = (x: number, y: number): readonly [number, number] =>
      (level ? ROUND.find(([a, b]) => levelAt(x + a, y + b) === height) : undefined) ?? ROUND[0]!;
    for (let y = y0 - NEAR; y < y0 + SIDE + NEAR; y++) for (let x = x0 - NEAR; x < x0 + SIDE + NEAR; x++) {
      const [a, b] = step(x, y);
      tiles.push(tileAt(x + a, y + b));
    }
    for (let y = y0 - PATH_NEAR; y < y0 + SIDE + PATH_NEAR; y++) for (let x = x0 - PATH_NEAR; x < x0 + SIDE + PATH_NEAR; x++) {
      const near = level ? ROUND.slice(0, 9).find(([a, b]) => levelAt(x + a, y + b) === height) : ROUND[0]!;
      paths.push(near ? pathAt(x + near[0], y + near[1]) : null);
    }
    const name = [tiles.map(tile => [tile.ground, tile.over, tile.water ?? '', tile.quiet ? 1 : 0].join()).join(';'), paths.map(one => one ?? '').join()].join('|');
    return { tiles, paths, name };
  };
  const views: View[] = [], from: number[] = [], byHeight = new Map<number, number>();
  for (let at = 0; at < SIDE * SIDE; at++) {
    const height = levelAt(x0 + at % SIDE, y0 + Math.floor(at / SIDE));
    if (!byHeight.has(height)) {
      const next = view(height), old = views.findIndex(other => other.name === next.name);
      byHeight.set(height, old < 0 ? views.push(next) - 1 : old);
    }
    from.push(byHeight.get(height)!);
  }
  return { views, from, hollow: hollowOf(x0, y0, levelAt, (x, y) => tileAt(x, y).ground),
    // Water has no ground that feet could wear; its own name says so.
    trail: squareTrail(x0, y0, trail === undefined ? {} : { trail }, SIDE, (x, y) => tileAt(x, y).ground || tileAt(x, y).water!, levelAt) };
}

/** null where no tile of the square lies below 0. */
function hollowOf(x0: number, y0: number, level: SunkMap['level'], ground: (x: number, y: number) => string): Hollow | null {
  const inside = Array.from({ length: SIDE * SIDE }, (_, at) => level(x0 + at % SIDE, y0 + Math.floor(at / SIDE)));
  if (inside.every(height => height >= 0)) return null;
  /** Water takes the shade of the land beside it. */
  const land = once((x, y) => {
    const near = ROUND.slice(0, 25).find(([a, b]) => ground(x + a, y + b) !== '');
    return near ? LAND_OF[ground(x + near[0], y + near[1])] ?? 'green' : 'green';
  });
  const read: (string | number)[] = [];
  for (let y = y0 - SUNK.side; y < y0 + SIDE + SUNK.down; y++) for (let x = x0 - SUNK.side; x < x0 + SIDE + SUNK.side; x++) {
    read.push(level(x, y));
    if (y < y0 + SIDE + SUNK.side) read.push(land(x, y));
  }
  return { level, land, name: read.join() };
}

const letters = (text: string): number[] => [...text].map(letter => letter.charCodeAt(0));
const nameOf = (x0: number, y0: number, { views, from, hollow, trail }: Seen, version = VERSION): string => fnv([
  version, x0, y0, ...views.flatMap(view => letters(view.name)), ...(views.length > 1 ? from : []), ...(hollow ? letters(hollow.name) : []), ...(trail?.name ?? []),
]);

/** No land in the square, nor so near that a shore reaches into it, and no boards whose shade does. In a hollow even open water has its shade. */
const onlyOpen = ({ views, hollow }: Seen): boolean => {
  const away = (i: number, wide: number, margin: number): boolean =>
    i % wide < margin - 1 || i % wide > margin + SIDE || Math.floor(i / wide) < margin - 1 || Math.floor(i / wide) > margin + SIDE;
  return hollow === null && views.every(({ tiles, paths }) => tiles.every((tile, i) => tile.water !== null && OPEN.has(tile.water) || away(i, WIDE, NEAR))
    && paths.every((path, i) => !isBoards(path) || away(i, PATH_WIDE, PATH_NEAR)));
};

/**
 * Name of the finished picture of a square, null when it is open water. Costs next to nothing beside painting.
 * With the version of an older picture it tells whether the map under that picture is still the one it was painted from.
 */
export function landSquareKey(input: LandSquareInput, version: number = VERSION): string | null {
  const seen = read(input);
  return onlyOpen(seen) ? null : nameOf(input.x0, input.y0, seen, version);
}

/**
 * Paints one square of 16 x 16 tiles: any ground beside any other, waters with their banks, and paths. null when it is open water.
 * A map is painted by this or by `paintGroundSquare`, never by both: their shores differ, and the seam would show.
 */
export function paintLandSquare(input: LandSquareInput): PaintedGround | null {
  const { x0, y0 } = input, seen = read(input);
  if (onlyOpen(seen)) return null;
  // The painter looks a little past its own margin; that far out the nearest tile it was given will do.
  const place = (v: number, from: number, margin: number): number => Math.max(0, Math.min(SIDE + margin * 2 - 1, v - from + margin));
  const paint = ({ tiles, paths }: View): Uint8ClampedArray => {
    const tile = (x: number, y: number): Tile => tiles[place(y, y0, NEAR) * WIDE + place(x, x0, NEAR)]!;
    const pathOf = (x: number, y: number): string | null => paths[place(y, y0, PATH_NEAR) * PATH_WIDE + place(x, x0, PATH_NEAR)]!, made = paths.some(one => one !== null && MADE.has(one));
    const square = layerSquare({
      ground: (x, y) => tile(x, y).ground, over: (x, y) => tile(x, y).over,
      ...(tiles.some(one => one.water !== null) ? { water: (x, y) => tile(x, y).water } : {}),
      ...(paths.some(one => one !== null) ? { path: (x, y) => { const one = pathOf(x, y); return one !== null && MADE.has(one) ? null : one; } } : {}),
      ...(tiles.some(one => one.quiet) ? { quiet: (x, y) => tile(x, y).quiet } : {}),
    }, x0, y0);
    return made ? overWays(square, x0, y0, (x, y) => tile(x, y).water === null ? MADE.get(pathOf(x, y) ?? '') ?? null : null) : square;
  };
  const data = paint(seen.views[0]!);
  seen.views.slice(1).forEach((view, more) => takeTiles(data, paint(view), seen.from, more + 1));
  seen.trail?.lay(data);
  if (seen.hollow) shade(data, seen.hollow, x0, y0);
  return { key: nameOf(x0, y0, seen), version: VERSION, ...packSquare(shown(data), data) };
}
