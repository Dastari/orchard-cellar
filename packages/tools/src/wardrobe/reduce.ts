/**
 * The native (1x) copy of a 2x wardrobe cell.
 *
 * Every native pixel is one of its four art pixels, never a mixture, so the key colours survive and nothing is half
 * transparent. A pixel is filled when at least two of its four are.
 *
 * - Where the pixel borders on nothing at all, it takes the darkest of its colours: the outline of the figure stays closed.
 * - A part only one pixel wide, like a thin blade, has no room for an outline: it takes the most common colour, and the
 *   lighter of two that are equally common. In a held thing two pixels wide, the upper or left one does the same.
 * - Where it borders on the body under it, or on the rest of its own piece, it takes the most common colour, and the
 *   darker of two that are equally common.
 * - Hair, beards and hats need three of the four over the body. A lock that covers half a pixel would hide an eye.
 */
export interface Cell { readonly width: number; readonly height: number; readonly rgba: Uint32Array }

const luminance = (colour: number): number => (colour & 255) * .2126 + (colour >>> 8 & 255) * .7152 + (colour >>> 16 & 255) * .0722;
const opaque = (colour: number): boolean => colour >>> 24 !== 0;

/** `under` is the native body below this piece, if any. `head` marks hair, beards and hats. */
export function reduceCell(art: Cell, under?: Cell, head = false): Cell {
  const width = art.width / 2, height = art.height / 2;
  if (!Number.isInteger(width) || !Number.isInteger(height)) throw new Error('A 2x cell needs even sides');
  const quad = (x: number, y: number): number[] => {
    const at = y * 2 * art.width + x * 2;
    return [art.rgba[at]!, art.rgba[at + 1]!, art.rgba[at + art.width]!, art.rgba[at + art.width + 1]!].filter(opaque);
  };
  const skin = (x: number, y: number): boolean => under !== undefined && opaque(under.rgba[y * width + x]!);
  const filled = new Uint8Array(width * height), result = new Uint32Array(width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) filled[y * width + x] = quad(x, y).length >= (head && skin(x, y) ? 3 : 2) ? 1 : 0;
  const outside = (x: number, y: number): boolean => x < 0 || y < 0 || x >= width || y >= height || (filled[y * width + x] === 0 && !skin(x, y));
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    if (filled[y * width + x] === 0) continue;
    const colours = quad(x, y).sort((left, right) => luminance(left) - luminance(right));
    const [left, right, above, below] = [outside(x - 1, y), outside(x + 1, y), outside(x, y - 1), outside(x, y + 1)];
    const slim = under === undefined && ((above && !below && outside(x, y + 2)) || (left && !right && outside(x + 2, y)));
    const thin = slim || (left && right) || (above && below), outline = left || right || above || below;
    const count = (colour: number): number => colours.filter(other => other === colour).length;
    const common = (list: readonly number[]): number => list.reduce((best, colour) => count(colour) > count(best) ? colour : best);
    result[y * width + x] = thin ? common(colours.reverse()) : outline ? colours[0]! : common(colours);
  }
  return { width, height, rgba: result };
}
