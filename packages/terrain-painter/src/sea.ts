import { fnv } from './cliffs/square.mjs';
import { seaFields, type SeaFields as PlainFields, type SeaMap as PlainMap } from './sea/fields.mjs';
import { DEEPEST, EDGE, NAMES, NEAR, PARTS, REPEAT, seaSquare, SIDE, VERSION, type SeaSquareInput as PlainSquare } from './sea/square.mjs';
import { FRESH_VERSION, freshSquare } from './sea/fresh.mjs';
import { DRY, FINE, freshWays, MOUTH, type WaterMap, type WaterWays } from './sea/ways.mjs';
import { once, ROUND, takeTiles } from './near.js';
import { packSquare, unpackSquare, type PackedSquare, type PainterCell } from './pack.js';
import { emberSquare, KINDS as EMBER_KINDS } from './volcano/square.mjs';

/** `wet` is the sea alone. With `fresh` the lakes and rivers of the map are painted too. */
export interface SeaMap extends PlainMap, Partial<Omit<WaterMap, 'w' | 'h' | 'wet' | 'sea'>> { readonly fresh?: WaterMap['wet'] }
export interface SeaFields extends PlainFields, Partial<Pick<WaterWays, 'flow' | 'mouth'>> { readonly under?: (x: number, y: number) => boolean }
export interface SeaSquareInput extends Omit<PlainSquare, 'wall'>, Omit<SeaFields, keyof PlainFields> {
  /** Height of a map tile, as for the ground: the sea lies on height 0, and there only. Asked up to ten tiles round the square, and further south. */
  readonly level?: (x: number, y: number) => number;
  /** A cliff without height covers this tile of water. */
  readonly standing?: (x: number, y: number) => boolean;
  /** The ground's picture of this square with its name, where the painter of lands made it: fresh water covers what is water in that one. */
  readonly bank?: { readonly key: string; readonly paint: () => PackedSquare | null };
  /** Water that the ground's picture shows itself, through and through. */
  readonly still?: (x: number, y: number) => boolean;
}
/** Goes up with every change of a pixel, and is part of a picture's name. */
export const SEA_PAINTER_VERSION: number = VERSION;
/** Along one side of a tile: `flow` is told for each. */
export const CURRENT_CELLS: number = FINE;
/** The climates a coast may give its sea. */
export const SEA_CLIMATES: readonly string[] = Object.freeze([...NAMES]);
/** What a whole map says about its sea and its fresh water, as numbers for each tile. */
export function seaOfMap(map: SeaMap): SeaFields {
  const { w, h, wet, fresh, fall = () => false, under = () => false, level } = map;
  if (fresh === undefined) return seaFields(map);
  const ways = freshWays({ w, h, wet: fresh, sea: wet, fall, under, ...(level === undefined ? {} : { level }) });
  // A river that runs out into the sea is no land to it.
  return { ...seaFields({ ...map, wet: i => wet(i) || fresh(i) || fall(i) || under(i) }), flow: ways.flow, mouth: ways.mouth, under: (x, y) => x >= 0 && y >= 0 && x < w && y < h && under(y * w + x) };
}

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
  /** The heights on which fresh water lies in the square or beside it, and the sea near a mouth. Each is painted by itself, as the ground is. */
  readonly fresh: readonly FreshView[];
  readonly levels: readonly number[];
  readonly name: (version: number) => string;
}
interface FreshView { readonly height: number; readonly kind: (x: number, y: number) => string; readonly quiet: (x: number, y: number) => boolean }
const FIRE = new Set(EMBER_KINDS);

function read(input: SeaSquareInput): Seen {
  const { x0, y0 } = input, own = once((x, y) => input.own?.(x, y) ?? false), levelAt = once((x, y) => input.level?.(x, y) ?? 0);
  const kindAt = once(input.kind), quietAt = once((x, y) => input.quiet?.(x, y) ?? false);
  // The painter looks one tile past its own margin; that far out the nearest tile it was given will do.
  const near = (v: number, from: number): number => Math.max(from - NEAR, Math.min(from + SIDE + NEAR - 1, v));
  /** A tile of another height takes the ground of the nearest low one, as the ground painter has it, so both draw the same edge. */
  const nearest = (height: number) => once((x, y) => { const step = ROUND.find(([a, b]) => levelAt(x + a, y + b) === height) ?? ROUND[0]!; return [x + step[0], y + step[1]] as const; }), from = nearest(0);
  const seen = (tile: typeof from) => (x: number, y: number): string => kindAt(...tile(near(x, x0), near(y, y0)));
  const kind = seen(from), quiet = (x: number, y: number): boolean => quietAt(...from(near(x, x0), near(y, y0)));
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
  // Fresh water, and the sea as far as a river shows in it.
  const levels = Array.from({ length: SIDE * SIDE }, (_, at) => levelAt(x0 + at % SIDE, y0 + Math.floor(at / SIDE))), { flow, mouth, under, bank, still } = input, ways: number[] = [], more: number[] = [], fresh: FreshView[] = [];
  if (flow !== undefined && mouth !== undefined) {
    const heights = new Set<number>(), way = once(mouth), run = once(flow);
    for (let y = y0 - 1; y <= y0 + SIDE; y++) for (let x = x0 - 1; x <= x0 + SIDE; x++) if (kindAt(x, y) === 'fresh' && still?.(x, y) !== true) heights.add(levelAt(x, y));
    let meets = false;
    for (let y = y0 - EDGE; y < y0 + SIDE + EDGE; y++) for (let x = x0 - EDGE; x < x0 + SIDE + EDGE; x++) if (way(x, y) !== DRY && Math.abs(way(x, y)) < MOUTH) meets = true;
    if (wet && low.includes(true) && meets) heights.add(0);
    for (const height of [...heights].sort((a, b) => a - b)) { const own = height === 0 ? from : nearest(height); fresh.push({ height, kind: seen(own), quiet: (x, y) => quietAt(...own(near(x, x0), near(y, y0))) }); }
    if (fresh.length > 0) {
      for (let y = (y0 - EDGE) * FINE; y < (y0 + SIDE + EDGE) * FINE; y++) for (let x = (x0 - EDGE) * FINE; x < (x0 + SIDE + EDGE) * FINE; x++) ways.push(...run(x, y).map(v => Math.round(v * 16)));
      for (let y = y0 - EDGE; y < y0 + SIDE + EDGE; y++) for (let x = x0 - EDGE; x < x0 + SIDE + EDGE; x++) ways.push(Math.round(way(x, y) * 8));
      more.push(FRESH_VERSION, ...levels, ...letters(bank?.key ?? ''));
      for (const view of fresh) { more.push(-1, view.height); for (let y = y0 - NEAR; y < y0 + SIDE + NEAR; y++) for (let x = x0 - NEAR; x < x0 + SIDE + NEAR; x++) more.push(...letters(view.kind(x, y)), view.quiet(x, y) ? 1 : 0, under?.(x, y) === true ? 1 : 0, still?.(x, y) === true ? 1 : 0); }
      deep = false;
    }
  }
  const turn = (v: number): number => ((v / SIDE % REPEAT) + REPEAT) % REPEAT;
  // Far out nothing but the place in the repeat matters; without land near, what lies further off is only in the numbers.
  // The first half of the name is the shape of the water, the second all that only changes its colours.
  const shape = open && flat && fresh.length === 0 ? [1] : [0, x0, y0, ...kinds, ...low.map(Number), ...more], colours = deep ? [1, turn(x0), turn(y0)] : [0, x0, y0, ...numbers, ...ways];
  // To the painter of the sea a river is sea; the river itself is painted over it.
  const plain = fresh.length === 0 ? kind : (x: number, y: number): string => { const name = kind(x, y); return name === 'fresh' ? 'sea' : name; };
  return { input: { x0, y0, kind: plain, quiet, own: ownNear, wall: (x, y) => wall(near(x, x0), near(y, y0)), depth, sand, climate }, low, wet: wet && low.includes(true), fresh, levels, name: version => `${fnv([version, ...shape])}.${fnv([version, ...colours])}` };
}

/**
 * Name of the finished picture of a square, null where there is no water. The open sea far from land has the same sixteen names again and again. With the
 * `version` of an older picture it is the name that painter gave. Where land changes, the sea changes its colours for forty tiles round it: `sameSeaShape`
 * says whether an older picture still covers exactly the water, and may stay until somebody paints it again.
 */
export function seaSquareKey(input: SeaSquareInput, version = VERSION): string | null {
  const { wet, fresh, name } = read(input);
  return wet || fresh.length > 0 ? name(version) : null;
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

/** Paints the sea, the lakes and the rivers of one square of 16 x 16 tiles. Land stays clear, so the picture lies over the ground of the square. null where there is no water. */
export function paintSeaSquare(square: SeaSquareInput): PaintedSea | null {
  const { input, low, wet, fresh, levels, name } = read(square);
  if (!wet && fresh.length === 0) return null;
  const sea = wet ? seaSquare(input) : null, near = new Uint8ClampedArray((SIDE * 32) ** 2 * 4), data = new Uint8ClampedArray(near.length);
  if (sea !== null) takeTiles(data, sea.data, low.map(Number), 1);
  const shown = fresh.length === 0 || square.bank === undefined ? null : bankOf(square.bank);
  for (const { height, kind, quiet: calm } of fresh) {
    const own = height === 0 && sea !== null ? sea.data.slice() : new Uint8ClampedArray(near.length);
    const { water } = freshSquare({
      x0: input.x0, y0: input.y0, kind, quiet: calm, depth: input.depth, climate: input.climate, flow: square.flow!, mouth: square.mouth!, ...(square.under === undefined ? {} : { under: square.under }),
      shown: shown ?? ember(kind, input), sea: height === 0 ? sea?.data ?? null : null,
    }, own);
    // A river has no surf, and stays off the bank, the reeds and the stones of the ground's picture.
    if (height === 0 && sea !== null) water.forEach((what, at) => { if (what % 2 === 0) return; sea.shore[at] = 0; sea.foam[at] = 0; if (what === 3) own.fill(0, at * 4, at * 4 + 4); });
    takeTiles(data, own, levels, height);
  }
  if (square.still !== undefined) for (let at = 0; at < SIDE * SIDE; at++) if (square.still(input.x0 + at % SIDE, input.y0 + Math.floor(at / SIDE))) for (let j = 0; j < 32; j++) { const start = ((Math.floor(at / SIDE) * 32 + j) * SIDE + at % SIDE) * 128; data.fill(0, start, start + 128); }
  sea?.shore.forEach((value, at) => { near[at * 4] = value; near[at * 4 + 1] = sea.foam[at]!; near[at * 4 + 3] = 255; });
  const seaCells = cellsOf('sea', at => anyIn(at, pixel => data[pixel * 4 + 3]! > 0)), shoreCells = sea === null ? [] : cellsOf('shore', at => low[at]! && anyIn(at, pixel => sea.shore[pixel]! > 0));
  if (seaCells.length === 0) return null;
  return { key: name(VERSION), version: VERSION, sea: packSquare(seaCells, data), shore: shoreCells.length === 0 ? null : packSquare(shoreCells, near) };
}
const bankOf = ({ paint }: NonNullable<SeaSquareInput['bank']>): Uint8ClampedArray | null => { const packed = paint(); return packed === null ? null : unpackSquare(packed); };
/** The land of ash has a painter of its own, which draws its banks. */
function ember(kind: (x: number, y: number) => string, { x0, y0 }: Pick<PlainSquare, 'x0' | 'y0'>): Uint8ClampedArray | null {
  for (let y = y0 - NEAR; y < y0 + SIDE + NEAR; y++) for (let x = x0 - NEAR; x < x0 + SIDE + NEAR; x++) if (FIRE.has(kind(x, y))) return emberSquare(kind, x0, y0);
  return null;
}
