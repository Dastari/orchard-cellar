import { bringHearthDisplay, drawHearthLine, hearthMetrics, hearthWidth, type HearthFace } from '../../hearth-font.js';
import { campCanvas, CampBrush, type CampCanvas } from '../camp/brush.js';
import { any, box, but, hash, seg, shape, type Colour, type Mask } from '../camp/shapes.js';
import { HEARTH_DISPLAY_FACE } from './title-face.js';

bringHearthDisplay(HEARTH_DISPLAY_FACE);

/** Draws in design pixels: one is one screen pixel on an ordinary display. */
export const INK = '#0a0610', PAPER = '#f4e8d4', BRASS = '#ffd98a';
export interface DelveTextOptions { readonly face?: HearthFace; readonly colour?: Colour; readonly align?: 'left' | 'center' | 'right'; readonly outline?: Colour | null }

export const widthOf = (text: string, face: HearthFace = 'text'): number => Math.ceil(hearthWidth(text, face));
export const capOf = (face: HearthFace): number => hearthMetrics(face).cap;
export function wrapWords(text: string, width: number, face: HearthFace = 'text'): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line === '' ? word : `${line} ${word}`;
    if (line !== '' && widthOf(longer, face) > width) { lines.push(line); line = word; } else line = longer;
  }
  lines.push(line);
  return lines;
}
/** Smooth noise from 0 to 1, the same as in the drawings. */
export function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const row = (j: number): number => { const a = hash(xi, j, seed); return a + (hash(xi + 1, j, seed) - a) * u; };
  const top = row(yi);
  return top + (row(yi + 1) - top) * v;
}
export const wrapped = (a: number, n: number): number => ((a % n) + n) % n;

const MASKS = {
  check: any(seg(4, 10.5, 8, 14.5, 1.6), seg(8, 14.5, 16, 5.5, 1.6)),
  right: any(shape([17, 10], [10, 3.4], [10, 16.6]), box(3, 8, 9, 11)),
  warn: but(shape([10, 1.4], [19, 17.5], [1, 17.5]), box(9, 7, 10, 11), box(9, 14, 10, 15)),
} satisfies Readonly<Record<string, Mask>>;

const soft = new Map<string, CampCanvas>();
const KEPT = 140;
/** Light in flat steps: a picture of one colour whose strength `powerAt` says pixel by pixel. */
function softPicture(key: string, width: number, height: number, colour: Colour, powerAt: (x: number, y: number) => number): CampCanvas {
  const known = soft.get(key);
  if (known !== undefined) { soft.delete(key); soft.set(key, known); return known; }
  const { canvas, context } = campCanvas(width, height), data = context.createImageData(width, height);
  const [r, g, b] = [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16)) as [number, number, number];
  for (let y = 0, o = 0; y < height; y += 1) for (let x = 0; x < width; x += 1, o += 4) {
    const power = powerAt(x, y);
    if (power <= 0) continue;
    data.data[o] = r; data.data[o + 1] = g; data.data[o + 2] = b; data.data[o + 3] = Math.round(power * 255);
  }
  context.putImageData(data, 0, 0);
  soft.set(key, canvas);
  if (soft.size > KEPT) soft.delete(soft.keys().next().value!);
  return canvas;
}

export class DelveBrush extends CampBrush {
  /** One line; `y` is the top of the capitals. Letters on the open picture get a dark rim, `outline: null` takes it off. */
  say(x: number, y: number, text: string, { face = 'text', colour = PAPER, align = 'left', outline = INK }: DelveTextOptions = {}): number {
    const width = widthOf(text, face), left = Math.round(align === 'center' ? x - width / 2 : align === 'right' ? x - width : x), top = Math.round(y);
    const transform = this.context.getTransform(), screen = Math.hypot(transform.a, transform.b) || 1;
    if (face === 'display') for (const [a, b] of [[0, 3], [1, 2], [-1, 2]] as const) drawHearthLine(this.context, text, left + a, top + b, 1, face, INK, screen);
    if (outline !== null) drawHearthLine(this.context, text, left, top, 1, face, outline, screen, true);
    drawHearthLine(this.context, text, left, top, 1, face, colour, screen);
    return width;
  }
  /** Words on a board or a card, where nothing shines through. */
  write(x: number, y: number, text: string, options: DelveTextOptions = {}): number { return this.say(x, y, text, { outline: null, ...options }); }
  glow(key: string, x: number, y: number, width: number, height: number, colour: Colour, powerAt: (x: number, y: number) => number): void {
    const w = Math.round(width), h = Math.round(height);
    if (w > 0 && h > 0) this.picture(softPicture(`${key}:${w}x${h}:${colour}`, w, h, colour, powerAt), 0, 0, w, h, Math.round(x), Math.round(y));
  }
  icon(x: number, y: number, name: keyof typeof MASKS, colour: Colour, foot: Colour = colour): void {
    const mask = MASKS[name];
    this.pixels(`delve-icon:${name}:${colour}:${foot}`, x, y, 20, 20, (i, j) => !mask(i, j) ? null : mask(i, j + 1) ? colour : foot);
  }
  /** Cold and dark: what cannot be had now. Lies over a whole, opaque rectangle. */
  chill(x: number, y: number, width: number, height: number): void {
    const { context } = this, before = context.globalCompositeOperation;
    context.globalCompositeOperation = 'saturation'; this.fill(x, y, width, height, '#808080');
    context.globalCompositeOperation = before; this.veil(x, y, width, height, '#19131d', .48);
  }
  /** Flat dark band for words over a picture. */
  shade(x: number, y: number, width: number, height: number, see: number): void {
    this.veil(x, y, width, 2, '#06040a', see * .4); this.veil(x, y + 2, width, 3, '#06040a', see * .7);
    this.veil(x, y + 5, width, height - 10, '#06040a', see);
    this.veil(x, y + height - 5, width, 3, '#06040a', see * .7); this.veil(x, y + height - 2, width, 2, '#06040a', see * .4);
  }
}
