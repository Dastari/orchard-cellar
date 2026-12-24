import { fnv, wallSquare, type WallSquareInput } from './cliffs/square.mjs';
import { fromSide, fromSouth, runOf, type BuiltKind, type PenTarget } from './built/stairs.mjs';
import { paintWallSquare, wallSquareKey, WALL_PAINTER_VERSION, type PaintedWalls } from './index.js';
import { packSquare, SQUARE_TILES, TILE_PIXELS, type PainterCell } from './pack.js';

/**
 * Stairs somebody built into a cliff, painted over the walls of the wall painter. From the south they lie on the wall. From the side they are cut into the
 * edge of the hill: the walls are painted as if the ground under the stair were low, the steps go up to the grass, and rock whose ground lies further
 * south than the stair covers it.
 */
export interface BuiltStair {
  readonly kind: BuiltKind;
  readonly climb: 'up' | 'right' | 'left';
  /** The first tile at the foot: the west end of a stair that goes up north, the north end of one that goes sideways. */
  readonly x: number;
  readonly y: number;
  /** Tiles side by side. */
  readonly wide: number;
  /** Height of the ground at the foot, and steps up from there. */
  readonly low: number;
  readonly steps: number;
}
/** `level` as people walk: in a cliff of several steps the tiles of a stair lie one step above each other. */
export interface BuiltSquareInput extends WallSquareInput { readonly builtStairs: readonly BuiltStair[] }

/** Goes up with every change of a pixel of the stairs. */
export const BUILT_VERSION = 1;

const T = TILE_PIXELS, SIDE = SQUARE_TILES * T, STAIR = 'stair', FIXED: ReadonlySet<string> = new Set(['foot', 'cap', 'face']);
/** px round a stair in which its rails, its shadow and the changed edge of the hill lie. */
const ROOM = 64;
/** The strip of grass behind the last step reaches this far, and so far beside the stair. */
const GRASS = 64, BESIDE = 30;

type Raised = WallSquareInput & { readonly pieces: readonly { readonly kind: 'ramp'; readonly x: number; readonly y: number; readonly w: number; readonly from: number; readonly to: number }[] };
/** Keeps the painter's stones and plants off a stair: it leaves room round a ramp in the same way, and draws none by itself. */
const roomFor = ({ climb, x, y, wide, low, steps }: BuiltStair): Raised['pieces'][number] => climb === 'up'
  ? { kind: 'ramp', x, y: y - 1, w: wide, from: low + steps * 2 - 1, to: low }
  : { kind: 'ramp', x: climb === 'right' ? x : x - steps, y: y - 1, w: steps + 1, from: low + steps, to: low - wide };

/** The two maps the walls are painted from: with the ground under stairs from the side low, and as if they were not there. */
function maps({ builtStairs: built, ...input }: BuiltSquareInput): { readonly cut: Raised; readonly whole: Raised } {
  const under = new Map<string, BuiltStair>(), pieces = built.map(roomFor);
  for (const stair of built) if (stair.climb !== 'up') for (let lane = 0; lane < stair.wide; lane += 1) for (let ahead = 1; ahead <= stair.steps; ahead += 1) {
    under.set(`${stair.x + (stair.climb === 'right' ? ahead : -ahead)},${stair.y + lane}`, stair);
  }
  const map = (raise: 0 | 1): Raised => ({ ...input, pieces, level: (x, y) => { const stair = under.get(`${x},${y}`); return stair === undefined ? input.level(x, y) : stair.low + stair.steps * raise; } });
  return { cut: map(0), whole: map(1) };
}

const letters = (text: string | null): number[] => [...text ?? '-'].map(letter => letter.charCodeAt(0));
/** Name of the finished picture, null when no wall is near. Costs next to nothing beside painting. */
export function builtSquareKey(input: BuiltSquareInput): string | null {
  if (input.builtStairs.length === 0) return wallSquareKey(input);
  const { cut, whole } = maps(input), key = wallSquareKey(cut);
  if (key === null) return null;
  const here = input.builtStairs.filter(stair => touches(stair, input));
  return here.length === 0 ? key : fnv([BUILT_VERSION, ...letters(key), ...letters(wallSquareKey(whole)),
    ...here.flatMap(({ kind, climb, x, y, wide, low, steps }) => [...letters(`${kind} ${climb}`), x, y, wide, low, steps])]);
}

/** Everything a stair may touch, in px of the screen. */
function reach({ climb, x, y, wide, low, steps }: BuiltStair): readonly [number, number, number, number] {
  const foot = (y + (climb === 'up' ? 1 : wide) - low) * T;
  return climb === 'up' ? [x * T - ROOM, foot - steps * 2 * T - ROOM, (x + wide) * T + ROOM, foot + ROOM]
    : [(climb === 'right' ? x : x - steps) * T - ROOM, (y - low - steps) * T - ROOM, (climb === 'right' ? x + steps + 1 : x + 1) * T + ROOM + GRASS, foot + ROOM];
}
const touches = (stair: BuiltStair, { x0, y0 }: Pick<WallSquareInput, 'x0' | 'y0'>): boolean => {
  const [left, top, right, bottom] = reach(stair);
  return left < x0 * T + SIDE && right > x0 * T && top < y0 * T + SIDE && bottom > y0 * T;
};

type Colour = ArrayLike<number>;
/** The painter's tiles as separate pictures. Places are tiles and px of the square. */
class Tiles {
  readonly #cells = new Map<string, { readonly cell: PainterCell; readonly frames: Uint8ClampedArray[] }>();
  constructor(cells: readonly PainterCell[] = [], sheet?: Uint8ClampedArray) {
    for (const cell of cells) this.#cells.set(this.#name(cell), { cell, frames: Array.from({ length: cell.frames ?? 1 }, (_, frame) => {
      const at = cell.at + frame, own = new Uint8ClampedArray(T * T * 4);
      for (let row = 0; row < T; row += 1) { const from = ((Math.floor(at / SQUARE_TILES) * T + row) * SIDE + at % SQUARE_TILES * T) * 4; own.set(sheet!.subarray(from, from + T * 4), row * T * 4); }
      return own;
    }) });
  }
  #name({ layer, level, x, y, foot }: Pick<PainterCell, 'layer' | 'level' | 'x' | 'y' | 'foot'>): string { return `${layer} ${level} ${x} ${y} ${foot ?? ''}`; }
  list(): readonly PainterCell[] { return [...this.#cells.values()].map(({ cell }) => cell); }
  of(layer: string, level: number, x: number, y: number): Uint8ClampedArray | null { return this.#cells.get(this.#name({ layer, level, x, y }))?.frames[0] ?? null; }
  make(layer: string, level: number, x: number, y: number): Uint8ClampedArray {
    const known = this.of(layer, level, x, y);
    if (known !== null) return known;
    const cell = { layer, level, x, y, at: 0 }, data = new Uint8ClampedArray(T * T * 4);
    this.#cells.set(this.#name(cell), { cell, frames: [data] });
    return data;
  }
  /** One sheet, in the painter's order: height by height, steps after the walls, then what stands. */
  sheet(): { readonly cells: readonly PainterCell[]; readonly data: Uint8ClampedArray } {
    const layers = ['foot', 'cap', 'face', 'fall', STAIR, 'stand'], rank = ({ layer }: PainterCell): number => (layer === 'stand' ? 2 : layer === STAIR ? 1 : 0);
    const sorted = [...this.#cells.values()].map((one, n) => ({ ...one, n })).sort((a, b) => rank(a.cell) - rank(b.cell) || (rank(a.cell) === 2 ? 0 : a.cell.level - b.cell.level || layers.indexOf(a.cell.layer) - layers.indexOf(b.cell.layer)) || a.n - b.n);
    let next = 0;
    const cells = sorted.map(({ cell, frames }) => {
      if (next % SQUARE_TILES + frames.length > SQUARE_TILES) next = Math.ceil(next / SQUARE_TILES) * SQUARE_TILES;
      const at = next;
      next += frames.length;
      return { ...cell, at };
    });
    const data = new Uint8ClampedArray(SIDE * Math.max(1, Math.ceil(next / SQUARE_TILES)) * T * 4);
    sorted.forEach(({ frames }, n) => frames.forEach((own, frame) => {
      const at = cells[n]!.at + frame;
      for (let row = 0; row < T; row += 1) data.set(own.subarray(row * T * 4, (row + 1) * T * 4), ((Math.floor(at / SQUARE_TILES) * T + row) * SIDE + at % SQUARE_TILES * T) * 4);
    }));
    return { cells, data };
  }
}
const offset = (x: number, y: number): number => ((y & 31) * T + (x & 31)) * 4;
function put(own: Uint8ClampedArray, at: number, colour: Colour, strength = 1): void {
  const under = own[at + 3]! / 255 * (1 - strength), all = under + strength;
  for (let n = 0; n < 3; n += 1) own[at + n] = all === 0 ? 0 : (own[at + n]! * under + colour[n]! * strength) / all;
  own[at + 3] = all * 255;
}

/** Paints a square like `paintWallSquare`, with the built stairs in it. null when there is nothing to paint. */
export function paintBuiltSquare(input: BuiltSquareInput): PaintedWalls | null {
  if (input.builtStairs.length === 0) return paintWallSquare(input);
  const key = builtSquareKey(input), { cut, whole } = maps(input);
  if (key === null) return null;
  const here = input.builtStairs.filter(stair => touches(stair, input));
  if (here.length === 0) return paintWallSquare(cut);
  const painted = wallSquare(cut), tiles = new Tiles(painted.cells, painted.data), full = here.some(({ climb }) => climb !== 'up') ? wallSquare(whole) : null;
  const uncut = full === null ? null : new Tiles(full.cells, full.data);
  for (const stair of here) stairInto(tiles, uncut, stair, cut);
  const { cells, data } = tiles.sheet();
  return cells.length === 0 ? null : { key, version: WALL_PAINTER_VERSION, ...packSquare(cells, data) };
}

function stairInto(tiles: Tiles, uncut: Tiles | null, stair: BuiltStair, input: WallSquareInput): void {
  const { climb, kind, low, steps, wide } = stair, high = low + steps, { x0, y0, level, ground } = input, left = x0 * T, top = y0 * T;
  const inside = (x: number, y: number): boolean => x >= left && y >= top && x < left + SIDE && y < top + SIDE;
  const colour = (x: number, y: number, at: number): Colour => ground?.(x, y + at * T) ?? [74, 158, 70];
  /** Height of the ground one sees in the middle of a tile of the screen. */
  const seen = (tileX: number, row: number): number => { for (let at = 15; at > -16; at -= 1) if (level(tileX, row + at) === at) return at; return 0; };
  const walls = tiles.list().filter(({ layer }) => FIXED.has(layer)), wallTop = new Map<string, number>();
  for (const { x, y, level: at } of walls) wallTop.set(`${x},${y}`, Math.max(at, wallTop.get(`${x},${y}`) ?? -99));
  const lastRow = stair.y + (climb === 'up' ? 0 : wide - 1);
  if (climb !== 'up') hillUpToStair(tiles, uncut!, stair, input, colour);
  /** Rock and ground of the hill further south than the stair. */
  const covered = (x: number, y: number): boolean => {
    const tileX = Math.floor(x / T), row = Math.floor(y / T), cellX = tileX - x0, cellY = row - y0;
    let rock = false;
    for (let at = low + 1; at <= high; at += 1) {
      if (row + at > lastRow) { const cap = tiles.of('cap', at, cellX, cellY); if (cap !== null) { rock = true; if (cap[offset(x, y) + 3]! > 127) return true; } }
      if (row + at - 1 > lastRow) { const face = tiles.of('face', at, cellX, cellY); if (face !== null) { rock = true; if (face[offset(x, y) + 3]! > 127) return true; } }
    }
    const at = seen(tileX, row);
    return !rock && at > low && row + at > lastRow;
  };
  /** The last step ends in an uneven edge of grass. */
  const dir = climb === 'left' ? -1 : 1, outer = (climb === 'left' ? stair.x + 1 : stair.x) * T;
  const behind = (x: number, y: number): boolean => climb !== 'up' && (x - grassFrom(stair, y)) * dir >= 0;
  const mark = (x: number, y: number, tone: Colour, strength: number): void => {
    const X = x + left, Y = y + top;
    if (climb !== 'up' && (covered(X, Y) || behind(X, Y))) return;
    const cellX = x >> 5, cellY = y >> 5, at = Math.max(low + 1, wallTop.get(`${cellX},${cellY}`) ?? seen(cellX + x0, cellY + y0));
    put(tiles.make(STAIR, at, cellX, cellY), offset(x, y), tone, strength);
  };
  const pen: PenTarget = { width: SIDE, height: SIDE, ox: left, oy: top, mark };
  if (climb === 'up') fromSouth(pen, kind, stair.x * T, (stair.x + wide) * T, (stair.y - low - steps * 2 + 1) * T, (stair.y - low + 1) * T);
  else {
    fromSide(pen, kind, outer, dir, (stair.y - low) * T, (stair.y + wide - low) * T, steps);
    blades(tiles, stair, input, colour, inside);
  }
  // A stair may reach a tile of ground without any wall. The game draws that ground itself, after the wall below it, so it comes along as a whole piece.
  for (const { layer, level: at, x, y } of tiles.list()) {
    if (layer !== STAIR || walls.some(wall => wall.x === x && wall.y === y) || tiles.of('cap', at, x, y) !== null || seen(x + x0, y + y0) !== at) continue;
    const cap = tiles.make('cap', at, x, y);
    for (let j = 0; j < T; j += 1) for (let i = 0; i < T; i += 1) put(cap, (j * T + i) * 4, colour((x + x0) * T + i, (y + y0) * T + j, at));
  }
}

/** Where the grass begins in this row of the screen: a wavering line at the last step, never more than the px next to it. */
function grassFrom({ climb, x, steps }: BuiltStair, y: number): number {
  const waver = [0, 1, 1, 1, 1, 0, 0, -1, 0, 1, 1, 1, 0, 1, 0, -1, -1, 0][((y >> 1) % 18 + 18) % 18]!;
  return climb === 'right' ? x * T + runOf(steps) - 1 + waver : (x + 1) * T - runOf(steps) - waver;
}

/** Behind the last step the hill is whole again: its grass comes up to the steps, and the edge the cut left there goes. */
function hillUpToStair(tiles: Tiles, uncut: Tiles, stair: BuiltStair, { x0, y0 }: WallSquareInput, colour: (x: number, y: number, at: number) => Colour): void {
  const { climb, y, wide, low, steps } = stair, high = low + steps, dir = climb === 'right' ? 1 : -1, back = (y - high) * T, front = (y + wide - high) * T;
  // The game leaves its own ground out wherever a tile brings a piece of high ground, even an empty one: the stair lies there.
  for (let lane = 0; lane < wide; lane += 1) for (let ahead = 1; ahead <= steps; ahead += 1) {
    const cellX = stair.x + dir * ahead - x0, cellY = y + lane - low - ahead - y0;
    if (cellX >= 0 && cellY >= 0 && cellX < SQUARE_TILES && cellY < SQUARE_TILES) tiles.make('cap', low + ahead, cellX, cellY);
  }
  for (let py = Math.max(back - BESIDE, y0 * T); py < Math.min(front + BESIDE, y0 * T + SIDE); py += 1) for (let n = 0; n < GRASS; n += 1) {
    const px = grassFrom(stair, py) + dir * n, cellX = Math.floor(px / T) - x0, cellY = Math.floor(py / T) - y0, at = offset(px, py);
    if (cellX < 0 || cellX >= SQUARE_TILES) continue;
    for (let height = low + 1; height <= high; height += 1) for (const layer of FIXED) {
      const now = tiles.of(layer, height, cellX, cellY), before = uncut.of(layer, height, cellX, cellY);
      if (before !== null && before[at + 3]! > 0) tiles.make(layer, height, cellX, cellY).set(before.subarray(at, at + 4), at);
      else if (now !== null) now[at + 3] = 0;
    }
    const cap = tiles.of('cap', high, cellX, cellY);
    if (cap !== null && uncut.of('cap', high, cellX, cellY) === null) put(cap, at, colour(px, py, high));
  }
}

/** Blades of grass over the edge of the last step. */
function blades(tiles: Tiles, stair: BuiltStair, { x0, y0 }: WallSquareInput, colour: (x: number, y: number, at: number) => Colour, inside: (x: number, y: number) => boolean): void {
  const { climb, y, wide, low, steps } = stair, high = low + steps, dir = climb === 'right' ? 1 : -1;
  for (let py = (y - high) * T; py < (y + wide - high) * T; py += 1) {
    const edge = grassFrom(stair, py), long = (py * 7 + 3) % 5 < 2 ? 1 + (py * 5) % 3 : 0;
    for (let n = 0; n <= long; n += 1) {
      const px = edge - dir * n;
      if (!inside(px, py)) continue;
      const own = tiles.of(STAIR, high, Math.floor(px / T) - x0, Math.floor(py / T) - y0), tone = colour(edge + dir * 6, py, high);
      if (own !== null) put(own, offset(px, py), n === 0 ? Array.from(tone, part => part * .62) : tone);
    }
  }
}
