import { fnv } from './cliffs/square.mjs';
import { seaFields, type SeaFields, type SeaMap } from './sea/fields.mjs';
import { DEEPEST, EDGE, NAMES, NEAR, PARTS, REPEAT, seaSquare, SIDE, VERSION, type SeaSquareInput as PlainSquare } from './sea/square.mjs';
import { once, ROUND } from './near.js';
import { packSquare, type PackedSquare, type PainterCell } from './pack.js';

export type { SeaFields, SeaMap };
export interface SeaSquareInput extends Omit<PlainSquare, 'wall'> {
  /** Height of a map tile, as for the ground: the sea lies on height 0, and there only. Asked up to ten tiles round the square, and further south. */
  readonly level?: (x: number, y: number) => number;
  /** A cliff without height covers this tile of water. */
  readonly standing?: (x: number, y: number) => boolean;
}
/** Goes up with every change of a pixel, and is part of a picture's name. */
export const SEA_PAINTER_VERSION: number = VERSION;
/** The climates a coast may give its sea. */
export const SEA_CLIMATES: readonly string[] = Object.freeze([...NAMES]);
/** What a whole map says about its sea, as numbers for each tile. */
export const seaOfMap = (map: SeaMap): SeaFields => seaFields(map);

/** The highest ground a map can have. */
const HIGHEST = 15;
const letters = (text: string): number[] => [...text].map(letter => letter.charCodeAt(0));

interface Seen {
  /** What the painter gets, asked once so that name and picture cannot see two different maps. */
  readonly input: PlainSquare;
  /** Tiles of the square on the height of the sea. */
  readonly low: readonly boolean[];
  /** There is sea in the square, or so near that it may reach into it. */
  readonly wet: boolean;
  readonly name: (version: number) => string;
}

function read(input: SeaSquareInput): Seen {
  const { x0, y0 } = input, own = once((x, y) => input.own?.(x, y) ?? false), levelAt = once((x, y) => input.level?.(x, y) ?? 0);
  const kindAt = once(input.kind), quietAt = once((x, y) => input.quiet?.(x, y) ?? false);
  // The painter looks one tile past its own margin; that far out the nearest tile it was given will do.
  const near = (v: number, from: number): number => Math.max(from - NEAR, Math.min(from + SIDE + NEAR - 1, v));
  /** A tile of another height takes the ground of the nearest low one, as the ground painter has it, so both draw the same edge. */
  const from = once((x, y) => { const step = ROUND.find(([a, b]) => levelAt(x + a, y + b) === 0) ?? ROUND[0]!; return [x + step[0], y + step[1]] as const; });
  const kind = (x: number, y: number): string => kindAt(...from(near(x, x0), near(y, y0))), quiet = (x: number, y: number): boolean => quietAt(...from(near(x, x0), near(y, y0)));
  const ownNear = (x: number, y: number): boolean => own(near(x, x0), near(y, y0));
  // High ground is drawn a row further north for each height, over the water behind it.
  const wall = once((x, y) => { if (input.standing?.(x, y) === true) return true; for (let up = 0; up <= HIGHEST; up++) if (levelAt(x, y + up) >= Math.max(1, up)) return true; return false; });
  let wet = false, open = true;
  const kinds: number[] = [];
  for (let y = y0 - NEAR; y < y0 + SIDE + NEAR; y++) for (let x = x0 - NEAR; x < x0 + SIDE + NEAR; x++) {
    const name = kind(x, y);
    if (x >= x0 - 1 && y >= y0 - 1 && x <= x0 + SIDE && y <= y0 + SIDE) { if (name === 'sea') wet = true; else open = false; if (wall(x, y)) open = false; }
    kinds.push(...letters(name), quiet(x, y) ? 1 : 0, own(x, y) ? 1 : 0, wall(x, y) ? 1 : 0);
  }
  const low = Array.from({ length: SIDE * SIDE }, (_, at) => levelAt(x0 + at % SIDE, y0 + Math.floor(at / SIDE)) === 0), flat = low.every(Boolean);
  const numbers: number[] = [];
  let deep = open && flat;
  const depth = once(input.depth), sand = once(input.sand), climate = once(input.climate);
  for (let y = y0 - EDGE; y < y0 + SIDE + EDGE; y++) for (let x = x0 - EDGE; x < x0 + SIDE + EDGE; x++) {
    if (depth(x, y) !== DEEPEST || climate(x, y)[0] !== PARTS) deep = false;
    numbers.push(Math.round(depth(x, y) * 256), Math.round(sand(x, y) * 256), ...climate(x, y));
  }
  const turn = (v: number): number => ((v / SIDE % REPEAT) + REPEAT) % REPEAT;
  // Far out nothing but the place in the repeat matters; without land near, what lies further off is only in the numbers.
  // The first half of the name is the shape of the water, the second all that only changes its colours.
  const shape = open && flat ? [1] : [0, x0, y0, ...kinds, ...low.map(Number)], colours = deep ? [1, turn(x0), turn(y0)] : [0, x0, y0, ...numbers];
  return { input: { x0, y0, kind, quiet, own: ownNear, wall: (x, y) => wall(near(x, x0), near(y, y0)), depth, sand, climate }, low, wet: wet && low.includes(true), name: version => `${fnv([version, ...shape])}.${fnv([version, ...colours])}` };
}

/**
 * Name of the finished picture of a square, null where there is no sea. The open sea far from land has the same sixteen names again and again. With the
 * `version` of an older picture it is the name that painter gave. Where land changes, the sea changes its colours for forty tiles round it: `sameSeaShape`
 * says whether an older picture still covers exactly the water, and may stay until somebody paints it again.
 */
export function seaSquareKey(input: SeaSquareInput, version = VERSION): string | null {
  const { wet, name } = read(input);
  return wet ? name(version) : null;
}

export const sameSeaShape = (key: string, other: string): boolean => key.split('.')[0] === other.split('.')[0];

export interface PaintedSea {
  readonly key: string;
  readonly version: number;
  readonly sea: PackedSquare;
  /** How far each pixel near land is from it, for the moving wash: red counts pixels (1 to 33), 64 more on a sandy shore; green is the climate, by its place in `SEA_CLIMATES`. Null far from land. */
  readonly shore: PackedSquare | null;
}

const cellsOf = (layer: string, shows: (at: number) => boolean): PainterCell[] => {
  const cells: PainterCell[] = [];
  for (let at = 0; at < SIDE * SIDE; at++) if (shows(at)) cells.push({ x: at % SIDE, y: Math.floor(at / SIDE), layer, level: 0, at });
  return cells;
};
const anyIn = (at: number, has: (pixel: number) => boolean): boolean => {
  const left = at % SIDE * 32, top = Math.floor(at / SIDE) * 32;
  for (let y = top; y < top + 32; y++) for (let x = left; x < left + 32; x++) if (has(y * SIDE * 32 + x)) return true;
  return false;
};

/** Paints the sea of one square of 16 x 16 tiles. Land stays clear, so the picture lies over the ground of the square. null where there is no sea. */
export function paintSeaSquare(square: SeaSquareInput): PaintedSea | null {
  const { input, low, wet, name } = read(square);
  if (!wet) return null;
  const { data, shore, foam } = seaSquare(input), near = new Uint8ClampedArray(data.length);
  shore.forEach((value, at) => { near[at * 4] = value; near[at * 4 + 1] = foam[at]!; near[at * 4 + 3] = 255; });
  const seaCells = cellsOf('sea', at => low[at]! && anyIn(at, pixel => data[pixel * 4 + 3]! > 0)), shoreCells = cellsOf('shore', at => low[at]! && anyIn(at, pixel => shore[pixel]! > 0));
  if (seaCells.length === 0) return null;
  return { key: name(VERSION), version: VERSION, sea: packSquare(seaCells, data), shore: shoreCells.length === 0 ? null : packSquare(shoreCells, near) };
}
