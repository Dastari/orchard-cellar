/** Tiles along one side of a painted square, and picture pixels along one side of a tile. */
export const SQUARE_TILES = 16;
export const TILE_PIXELS = 32;
const SHEET_PIXELS = SQUARE_TILES * TILE_PIXELS;

/** One tile as a painter hands it over. `at` is its place in the painter's picture, 16 tiles a row. */
export interface PainterCell {
  readonly x: number;
  readonly y: number;
  readonly layer: string;
  readonly level: number;
  readonly foot?: number;
  readonly at: number;
  /** Moving tiles: this many pictures side by side from `at` on. */
  readonly frames?: number;
}

/** A rectangle of tiles that lie on one layer and one level and are drawn with one call. */
export interface PackedPiece {
  /** Place in the square, in tiles. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly layer: string;
  readonly level: number;
  readonly foot?: number;
  /** Place in the packed picture, in tiles. */
  readonly sheetX: number;
  readonly sheetY: number;
  /** Every pixel is opaque, which saves the light two passes. Never set on a moving piece. */
  readonly solid?: true;
  /** Moving pieces: this many pictures side by side in the packed picture, each `w` tiles wide. */
  readonly frames?: number;
}

export interface PackedSquare {
  readonly pieces: readonly PackedPiece[];
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

type Placed = { -readonly [K in keyof PackedPiece]: PackedPiece[K] } & { readonly cells: ReadonlyMap<number, PainterCell> };

const key = (x: number, y: number): number => y * SQUARE_TILES + x;

/** Only tiles that the game sorts and lights alike may share a piece. */
const groupOf = (cell: PainterCell): string => [
  cell.level, cell.layer, cell.foot ?? '', cell.frames ?? '',
  // Each row of a stair is sorted by itself, so that a person stands in front of the steps below their feet.
  cell.layer === 'stair' ? cell.y : '',
].join('/');

/** Joins tiles to as few rectangles as a simple sweep finds. A wall takes one light colour a tile, so `face` stays single. */
function rectangles(cells: readonly PainterCell[]): Placed[] {
  const groups = new Map<string, Map<number, PainterCell>>();
  for (const cell of cells) {
    const name = groupOf(cell);
    const group = groups.get(name) ?? new Map<number, PainterCell>();
    groups.set(name, group);
    const place = key(cell.x, cell.y);
    if (group.has(place)) throw new Error(`painted_tile_twice:${name}:${cell.x},${cell.y}`);
    group.set(place, cell);
  }
  const found: Placed[] = [];
  for (const group of groups.values()) {
    const open = new Set([...group.keys()].sort((a, b) => a - b));
    for (const first of open) {
      const { layer, level, foot, frames } = group.get(first)!;
      const x = first % SQUARE_TILES, y = Math.floor(first / SQUARE_TILES);
      let w = 1, h = 1;
      if (layer !== 'face') {
        // A moving piece is one tile wide, so that all its pictures fit side by side.
        while (frames === undefined && x + w < SQUARE_TILES && open.has(first + w)) w++;
        while (y + h < SQUARE_TILES && Array.from({ length: w }, (_, i) => key(x + i, y + h)).every(place => open.has(place))) h++;
      }
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) open.delete(key(x + i, y + j));
      found.push({ x, y, w, h, layer, level, ...(foot === undefined ? {} : { foot }), ...(frames === undefined ? {} : { frames }), sheetX: 0, sheetY: 0, cells: group });
    }
  }
  return found;
}

/** Tiles a piece takes side by side in the picture. */
const wide = (piece: Placed): number => piece.w * (piece.frames ?? 1);

/** Gives every rectangle its place, large ones first, and returns the height of the picture in tiles. */
function place(pieces: readonly Placed[]): number {
  const used = new Set<number>();
  let height = 0;
  const tiles = (x: number, y: number, piece: Placed): number[] =>
    Array.from({ length: wide(piece) * piece.h }, (_, i) => key(x + i % wide(piece), y + Math.floor(i / wide(piece))));
  for (const piece of [...pieces].sort((a, b) => b.h - a.h || wide(b) - wide(a))) {
    for (let at = 0; ; at++) {
      const x = at % SQUARE_TILES, y = Math.floor(at / SQUARE_TILES);
      if (x + wide(piece) > SQUARE_TILES || tiles(x, y, piece).some(tile => used.has(tile))) continue;
      for (const tile of tiles(x, y, piece)) used.add(tile);
      piece.sheetX = x;
      piece.sheetY = y;
      height = Math.max(height, y + piece.h);
      break;
    }
  }
  return height;
}

function opaque(piece: Placed, data: Uint8ClampedArray): boolean {
  for (let y = piece.sheetY * TILE_PIXELS; y < (piece.sheetY + piece.h) * TILE_PIXELS; y++) {
    for (let x = piece.sheetX * TILE_PIXELS; x < (piece.sheetX + piece.w) * TILE_PIXELS; x++) {
      if (data[(y * SHEET_PIXELS + x) * 4 + 3] !== 255) return false;
    }
  }
  return true;
}

/**
 * Joins a painter's tiles to rectangles and packs them in one picture, 16 tiles wide. The pieces keep the
 * painter's drawing order by the first tile of their group. The same tiles always give the same picture.
 */
export function packSquare(cells: readonly PainterCell[], source: Uint8ClampedArray): PackedSquare {
  const placed = rectangles(cells);
  const height = place(placed) * TILE_PIXELS;
  const data = new Uint8ClampedArray(SHEET_PIXELS * height * 4);
  for (const piece of placed) {
    for (let j = 0; j < piece.h; j++) for (let i = 0; i < wide(piece); i++) {
      const at = piece.cells.get(key(piece.x + i % piece.w, piece.y + j))!.at + Math.floor(i / piece.w);
      const fromX = at % SQUARE_TILES * TILE_PIXELS, fromY = Math.floor(at / SQUARE_TILES) * TILE_PIXELS;
      const toX = (piece.sheetX + i) * TILE_PIXELS, toY = (piece.sheetY + j) * TILE_PIXELS;
      for (let row = 0; row < TILE_PIXELS; row++) {
        const start = ((fromY + row) * SHEET_PIXELS + fromX) * 4;
        data.set(source.subarray(start, start + TILE_PIXELS * 4), ((toY + row) * SHEET_PIXELS + toX) * 4);
      }
    }
    if (piece.frames === undefined && opaque(piece, data)) piece.solid = true;
  }
  const pieces = placed.map(({ x, y, w, h, layer, level, foot, frames, sheetX, sheetY, solid }): PackedPiece => ({
    x, y, w, h, layer, level, ...(foot === undefined ? {} : { foot }), sheetX, sheetY, ...(solid ? { solid } : {}), ...(frames === undefined ? {} : { frames }),
  }));
  return { pieces, width: SHEET_PIXELS, height, data };
}

/** The other way: a painter's picture of the whole square, 16 tiles each way, from its still pieces. */
export function unpackSquare({ pieces, data }: Pick<PackedSquare, 'pieces' | 'data'>): Uint8ClampedArray {
  const square = new Uint8ClampedArray(SHEET_PIXELS * SHEET_PIXELS * 4);
  for (const { x, y, w, h, sheetX, sheetY } of pieces) for (let row = 0; row < h * TILE_PIXELS; row++) {
    const start = ((sheetY * TILE_PIXELS + row) * SHEET_PIXELS + sheetX * TILE_PIXELS) * 4;
    square.set(data.subarray(start, start + w * TILE_PIXELS * 4), ((y * TILE_PIXELS + row) * SHEET_PIXELS + x * TILE_PIXELS) * 4);
  }
  return square;
}
