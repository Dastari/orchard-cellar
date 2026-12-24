/**
 * Where a painted picture is not see-through, in squares of a quarter tile: worked out when it is painted and kept beside it, because a game that reads
 * pixels back makes the graphics card wait. Sixteen bits a tile, two bytes, written as base64; tiles from left to right and from top to bottom.
 */
const QUARTERS = 4, LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Undefined for a picture without gaps: it covers everything. `density`: its pixels in one tile. */
export function pictureOutline(data: ArrayLike<number>, width: number, height: number, density: number): string | undefined {
  const columns = Math.floor(width / density) * QUARTERS, rows = Math.floor(height / density) * QUARTERS, side = density / QUARTERS, bytes = new Uint8Array(columns * rows / 8);
  let gaps = false;
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
    let closed = 0;
    for (let y = row * side; y < (row + 1) * side; y += 1) for (let x = column * side; x < (column + 1) * side; x += 1) if (data[(y * width + x) * 4 + 3]! >= 128) closed += 1;
    if (closed * 2 < side * side) { gaps = true; continue; }
    const bit = Math.floor(row / QUARTERS) * columns * QUARTERS + Math.floor(column / QUARTERS) * 16 + row % QUARTERS * QUARTERS + column % QUARTERS;
    bytes[bit >> 3]! |= 128 >> (bit & 7);
  }
  if (!gaps) return undefined;
  let text = '';
  for (let at = 0; at < bytes.length; at += 3) {
    const three = bytes[at]! << 16 | (bytes[at + 1] ?? 0) << 8 | (bytes[at + 2] ?? 0);
    for (let letter = 0; letter < 4; letter += 1) text += LETTERS[three >> 18 - letter * 6 & 63];
  }
  return text;
}

const VALUES = new Map([...LETTERS].map((letter, value) => [letter, value]));
/** Asks an outline whether the quarter tile at `x, y` of the picture is closed. Null for anything that is not the outline of a picture of so many tiles. */
export function outlineReader(outline: unknown, columns: number, rows: number): ((x: number, y: number) => boolean) | null {
  const length = columns * rows * 2;
  if (typeof outline !== 'string' || outline.length !== Math.ceil(length / 3) * 4) return null;
  const values = Uint8Array.from(outline, letter => VALUES.get(letter) ?? 255);
  if (values.includes(255)) return null;
  return (x, y) => {
    if (x < 0 || y < 0 || x >= columns * QUARTERS || y >= rows * QUARTERS) return false;
    const bit = Math.floor(y / QUARTERS) * columns * 16 + Math.floor(x / QUARTERS) * 16 + y % QUARTERS * QUARTERS + x % QUARTERS;
    return (values[Math.floor(bit / 6)]! >> 5 - bit % 6 & 1) === 1;
  };
}
