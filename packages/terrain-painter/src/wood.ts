import { fnv } from './cliffs/square.mjs';
import { roofOf, VERSION, woodSquare, type WoodCell, type WoodPicture, type WoodSet } from './wood/woodsquare.mjs';
import { once } from './near.js';
import { packSquare, SQUARE_TILES, TILE_PIXELS, type PackedPiece, type PackedSquare } from './pack.js';

export { packSquare, SQUARE_TILES, TILE_PIXELS } from './pack.js';
export { readWoodSet, type WoodSheet } from './wood-set.js';
export type { WoodPicture, WoodSet } from './wood/woodsquare.mjs';

/** Goes up with every change of a pixel, and is part of a picture's name. */
export const WOOD_PAINTER_VERSION: number = VERSION;

/** The kinds of forest a map tile may name, in a fixed order. Each has a sheet of trees in `wood/data`. */
export const WOOD_KINDS: readonly string[] = Object.freeze(['ash', 'birch', 'cedar', 'charred', 'crystal', 'crystal_violet', 'cypress', 'dead', 'ethereal', 'jungle', 'mixed', 'mushroom', 'oak', 'pine', 'pine_old', 'redwood', 'snowpine']);

export interface WoodSquareInput {
  /** Top left tile of the square on the screen grid: map tile (x, tileY) on level l is drawn in row tileY - l. */
  readonly x0: number;
  readonly y0: number;
  readonly level: (x: number, y: number) => number;
  /** What a map tile is: forest of a kind, a way below the crowns, or neither. */
  readonly wood: (x: number, y: number) => string | null;
  /** Nobody can walk there anyway: water. The crowns may hang over it. */
  readonly wet?: (x: number, y: number) => boolean;
}
export const WOOD_WAY = 'under', WOOD_COVERED = 'covered';

/** How far a square reads, in tiles beyond its own: to the left and right, to the north and to the south. */
export const WOOD_REACH = { side: 16, north: 14, south: 34 } as const;
const HIGHEST = 15, BOTH = 16;
const KNOWN = new Set(WOOD_KINDS);

interface Seen { readonly kinds: readonly string[]; readonly wood: (x: number, y: number) => string | null; readonly level: (x: number, y: number) => number; readonly wet: (x: number, y: number) => boolean; readonly name: string }

/** Reads each tile once and nothing beyond the reach, so that name and picture cannot see two different maps. Null without a tree in reach. */
function read({ x0, y0, level: askLevel, wood: askWood, wet: askWet = () => false }: WoodSquareInput, version: number): Seen | null {
  const { side, north, south } = WOOD_REACH, left = x0 - side, right = x0 + SQUARE_TILES + side, top = y0 - north, bottom = y0 + SQUARE_TILES + south;
  const level = once(askLevel), kinds = new Set<string>(), seen: number[] = [version, x0, y0], names = new Map<string, number>();
  const inside = (x: number, y: number): boolean => x >= left && x < right && y - level(x, y) >= top && y - level(x, y) < bottom;
  const wood = once((x, y) => {
    const name = inside(x, y) ? askWood(x, y) : null;
    if (name !== null && name !== WOOD_WAY && name !== WOOD_COVERED && !KNOWN.has(name)) throw new Error(`unknown_forest:${name}`);
    return name;
  });
  const wet = once((x, y) => inside(x, y) && askWet(x, y));
  for (let y = top; y < bottom + HIGHEST; y += 1) for (let x = left; x < right; x += 1) {
    const name = wood(x, y);
    if (name !== null && !names.has(name)) { names.set(name, names.size + 2); seen.push(-1, ...[...name].map(letter => letter.charCodeAt(0))); }
    if (name !== null && name !== WOOD_WAY && name !== WOOD_COVERED) kinds.add(name);
    seen.push(level(x, y), name === null ? wet(x, y) ? 1 : 0 : names.get(name)!);
  }
  if (names.has(WOOD_COVERED)) seen.push(2); // second painting includes the trees at the back
  return kinds.size === 0 ? null : { kinds: [...kinds].sort(), wood, level, wet, name: fnv(seen) };
}

/** Name of the finished picture of a square, null when no tree is near. */
export const woodSquareKey = (input: WoodSquareInput, version = WOOD_PAINTER_VERSION): string | null => read(input, version)?.name ?? null;

/** Forest tiles beside open ground name their kind; an open tile takes the one of the nearest forest, for the colour of the shade at its edge. */
function kindNear(wood: Seen['wood'], fallback: string): (x: number, y: number) => string {
  const own = (x: number, y: number): string | null => { const name = wood(x, y); return name === WOOD_WAY || name === WOOD_COVERED ? null : name; };
  return once((x, y) => {
    const here = own(x, y);
    if (here !== null) return here;
    let best = fallback, far = 1e9;
    for (let j = -3; j <= 3; j += 1) for (let i = -3; i <= 3; i += 1) {
      const name = own(x + i, y + j), way = i * i + j * j;
      if (name !== null && way < far) { best = name; far = way; }
    }
    return best;
  });
}

/** A map tile with trunks at the edge of a forest. `solid`: the closed quarter tiles, four hex digits, one a row from north to south, the highest bit in the west. */
export interface WoodEdge { readonly x: number; readonly y: number; readonly solid: string }
export interface WoodPiece extends PackedPiece {
  /** Cut from the closed roof of this kind and not from the square's own picture. */
  readonly roof?: string;
}
export interface PaintedWood extends Omit<PackedSquare, 'pieces'> {
  readonly key: string;
  readonly version: number;
  /** From back to front. */
  readonly pieces: readonly WoodPiece[];
  /**
   * Map tiles of this square that differ from the rule. The rule: a forest tile is closed whole, any other tile is open. Every map tile that is drawn in
   * the square is judged here, so all squares together judge each tile once.
   */
  readonly edges: readonly WoodEdge[];
}

/** One closed roof for each kind, 32 x 32 tiles. All squares cut their insides from it, so a large forest costs one picture. */
export const paintWoodRoof = (set: WoodSet): WoodPicture => roofOf(set);

/**
 * The height a crown counts to. The game draws all of a height over all of the heights below it, so a crown in front of a hill counts to the hill, or
 * the hill would cut it off. Whoever stands up there behind the tree is covered as well, because the foot sorts within a height. A hill beside the
 * tree that reaches further south stands in front of it and does cut it off. Turf hangs over a rim into the next tile, and stones and bushes on it rise up to two, so those count too.
 */
const RIM = [[0, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1], [0, 2]] as const;
function heightOf({ y, level: own, foot }: WoodCell, level: Seen['level'], x: number, y0: number): number {
  const south = Math.ceil(foot! / TILE_PIXELS) - 1 + y0 + own;
  for (let at = HIGHEST; at > own; at -= 1) {
    const row = y0 + y + at;
    if (level(x, row) >= at) return row <= south ? at : own;
    if (RIM.some(([dx, dy]) => row + Math.max(0, dy) <= south && level(x + dx, row + dy) >= at)) return at;
  }
  return own;
}

const ROOF_TILES = 32;
/** Roof tiles side by side come from places side by side in the roof, so they join to rectangles without being copied. */
function roofPieces(cells: readonly WoodCell[]): WoodPiece[] {
  const groups = new Map<string, Map<number, WoodCell>>(), found: WoodPiece[] = [];
  for (const cell of cells) {
    const name = `${cell.level}/${cell.foot ?? ''}/${cell.roof!}`, group = groups.get(name) ?? new Map<number, WoodCell>();
    groups.set(name, group); group.set(cell.y * SQUARE_TILES + cell.x, cell);
  }
  for (const group of groups.values()) {
    const open = new Set([...group.keys()].sort((a, b) => a - b));
    for (const first of open) {
      const { x, y, level, foot, at, roof } = group.get(first)!, has = (i: number, j: number): boolean => open.has((y + j) * SQUARE_TILES + x + i);
      let w = 1, h = 1;
      while (x + w < SQUARE_TILES && has(w, 0)) w += 1;
      while (y + h < SQUARE_TILES && Array.from({ length: w }, (_, i) => has(i, h)).every(Boolean)) h += 1;
      for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) open.delete((y + j) * SQUARE_TILES + x + i);
      found.push({ x, y, w, h, layer: 'stand', level, ...(foot === undefined ? {} : { foot }), sheetX: at % ROOF_TILES, sheetY: Math.floor(at / ROOF_TILES), roof: roof! });
    }
  }
  return found;
}

/**
 * Paints the forest of one square of 16 x 16 tiles: the shade on the ground, and trunks and crowns sorted by their feet. The tiles are the ground the
 * trunks stand on; crowns reach over the open ground around, most of all to the north. Null when nothing of a forest shows in the square.
 */
export function paintWoodSquare(input: WoodSquareInput, sets: Readonly<Record<string, WoodSet>>, roofs: Readonly<Record<string, WoodPicture>>): PaintedWood | null {
  const seen = read(input, WOOD_PAINTER_VERSION);
  if (seen === null) return null;
  const { kinds, wood, level, wet, name } = seen;
  const pick = <V>(from: Readonly<Record<string, V>>): Record<string, V> => Object.fromEntries(kinds.map(kind => {
    const one = from[kind];
    if (one === undefined) throw new Error(`forest_not_loaded:${kind}`);
    return [kind, one];
  }));
  const covered = (x: number, y: number) => wood(x, y) === WOOD_COVERED;
  const open = (x: number, y: number) => wood(x, y) === WOOD_WAY || (wood(x, y) === null && !wet(x, y));
  const painted = woodSquare({
    covered, entrance: (x, y) => covered(x, y) && (open(x - 1, y) || open(x + 1, y) || open(x, y - 1) || open(x, y + 1)),
    x0: input.x0, y0: input.y0, level, walk: (x, y) => !wet(x, y), set: { sets: pick(sets) }, roof: pick(roofs), kind: kindNear(wood, kinds[0]!),
    tree: (x, y) => { const tile = wood(x, y); return tile !== null && tile !== WOOD_WAY ? 1 : 0; }, under: (x, y) => (wood(x, y) === WOOD_WAY ? 1 : 0),
  });
  const edges = painted.solid.map(({ x, y, rows }): WoodEdge => ({ x, y, solid: rows.map(row => parseInt([...row].map(quarter => (quarter === '#' ? 1 : 0)).join(''), 2).toString(16)).join('') }));
  if (painted.cells.length === 0 && edges.length === 0) return null;
  // Trees of two heights may meet on one tile and count to the same hill. While tiles are joined to pieces, a tile therefore carries both heights.
  const cells = painted.cells.map(cell => (cell.layer === 'stand' ? { ...cell, level: heightOf(cell, level, input.x0 + cell.x, input.y0) * BOTH + cell.level } : { ...cell, level: cell.level * BOTH }));
  const packed = packSquare(cells.filter(({ roof }) => roof === undefined).map(({ x, y, layer, level: on, foot, at }) => ({ x, y, layer, level: on, at, ...(foot === undefined ? {} : { foot }) })), painted.data);
  const pieces = [...packed.pieces, ...roofPieces(cells.filter(({ roof }) => roof !== undefined))]
    .sort((a, b) => (a.foot ?? -1e9) - (b.foot ?? -1e9) || a.level - b.level || a.y - b.y || a.x - b.x)
    // Roots reach a little below the foot of their tree. At the top of a square that foot lies in the square above, and a map record knows no such line.
    .map(piece => ({ ...piece, level: Math.floor(piece.level / BOTH), ...(piece.foot === undefined ? {} : { foot: Math.max(0, piece.foot) }) }));
  return { key: name, version: WOOD_PAINTER_VERSION, ...packed, pieces, edges };
}
