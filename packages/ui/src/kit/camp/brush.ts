import { drawHearthLine, hearthMetrics, hearthPens, hearthWidth } from '../../hearth-font.js';
import type { Colour } from './shapes.js';

/** Draws in design pixels: one is one screen pixel on an ordinary display, two on a dense one. The kit's own unit is
 * two of them, which `campBrush` accounts for. */
export type CampFace = 'text' | 'bold' | 'small' | 'title';
export interface CampTextOptions {
  readonly face?: CampFace; readonly colour?: Colour; readonly align?: 'left' | 'center' | 'right';
  /** A rim one pixel wide, for letters on the open picture. */
  readonly outline?: Colour;
}
export type CampCanvas = HTMLCanvasElement | OffscreenCanvas;
type CampContext = CanvasRenderingContext2D;

export function campCanvas(width: number, height: number): { readonly canvas: CampCanvas; readonly context: CampContext } {
  const canvas: CampCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height)
    : Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CampContext | null;
  if (context === null) throw new Error('Canvas 2D unavailable');
  context.imageSmoothingEnabled = false;
  return { canvas, context };
}
/** The pixels of a small picture made with `campCanvas`, to light or outline it. The screen itself is never read. */
export function campPixels(context: CampContext, width: number, height: number): ImageData {
  return context.getImageData(0, 0, width, height);
}

const TEXT = '#fff6e0';
const colours = new Map<Colour, number>();
function rgba(colour: Colour): number {
  let value = colours.get(colour);
  if (value === undefined) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16)) as [number, number, number];
    colours.set(colour, value = (255 << 24 | b << 16 | g << 8 | r) >>> 0);
  }
  return value;
}
const painted = new Map<string, CampCanvas>();
const KEPT_PICTURES = 500;
/** Paints a small picture once and keeps it. `colourAt` answers a colour, or null where nothing is. */
function paintedPicture(key: string, width: number, height: number, colourAt: (x: number, y: number) => Colour | null): CampCanvas {
  let picture = painted.get(key);
  if (picture !== undefined) { painted.delete(key); painted.set(key, picture); return picture; }
  const { canvas, context } = campCanvas(width, height), data = context.createImageData(width, height);
  const pixels = new Uint32Array(data.data.buffer, data.data.byteOffset, width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const colour = colourAt(x, y);
    if (colour !== null) pixels[y * width + x] = rgba(colour);
  }
  context.putImageData(data, 0, 0);
  painted.set(key, picture = canvas);
  if (painted.size > KEPT_PICTURES) painted.delete(painted.keys().next().value!);
  return picture;
}

export const capHeight = (face: CampFace = 'text'): number => hearthMetrics(face).cap;
export const measureText = (text: string, face: CampFace = 'text'): number => Math.ceil(hearthWidth(text, face));
/** Where each letter starts and where the line ends, for carets. */
export const textPens = (text: string, face: CampFace = 'text'): readonly number[] => hearthPens(text, face);
export function wrapText(text: string, width: number, face: CampFace = 'text'): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line === '' ? word : `${line} ${word}`;
    if (line !== '' && measureText(longer, face) > width) { lines.push(line); line = word; } else line = longer;
  }
  lines.push(line);
  return lines;
}
/** One line that must fit: what does not is left out behind three dots. */
export function fitText(text: string, width: number, face: CampFace = 'text'): string {
  if (measureText(text, face) <= width) return text;
  let short = text;
  while (short.length > 1 && measureText(`${short.trimEnd()}…`, face) > width) short = short.slice(0, -1);
  return `${short.trimEnd()}…`;
}

export class CampBrush {
  /** At a size between two whole ones a design pixel is not a whole number of screen pixels. There every edge goes to
   * the nearest screen pixel, so that what touches still touches, without a gap or a grey line. */
  constructor(readonly context: CampContext, private readonly between = false) {}
  /** The rectangle whose edges lie on whole screen pixels. What is there does not get lost: it is one wide at least. */
  private edges(x: number, y: number, width: number, height: number): readonly [x: number, y: number, width: number, height: number] {
    if (!this.between) return [x, y, width, height];
    const { a, d, e, f } = this.context.getTransform();
    const side = (from: number, length: number, scale: number, start: number): readonly [number, number] => {
      const near = Math.round(from * scale + start), far = Math.round((from + length) * scale + start);
      return [(near - start) / scale, Math.max(length > 0 ? 1 : 0, far - near) / scale];
    };
    const [left, wide] = side(x, width, a, e), [top, high] = side(y, height, d, f);
    return [left, top, wide, high];
  }
  fill(x: number, y: number, width: number, height: number, colour: Colour): void {
    this.context.fillStyle = colour; this.context.fillRect(...this.edges(x, y, width, height));
  }
  /** One flat colour over what is there, `see` of it: an even step, never a gradient. */
  veil(x: number, y: number, width: number, height: number, colour: Colour, see: number): void {
    const before = this.context.globalAlpha;
    this.context.globalAlpha = before * see; this.fill(x, y, width, height, colour); this.context.globalAlpha = before;
  }
  /** A small picture painted by a rule. The key names everything the rule depends on. */
  pixels(key: string, x: number, y: number, width: number, height: number, colourAt: (x: number, y: number) => Colour | null, see = 1): void {
    const w = Math.round(width), h = Math.round(height);
    if (w < 1 || h < 1) return;
    const picture = paintedPicture(`${key}:${w}x${h}`, w, h, colourAt), before = this.context.globalAlpha;
    this.context.globalAlpha = before * see;
    this.picture(picture, 0, 0, w, h, Math.round(x), Math.round(y));
    this.context.globalAlpha = before;
  }
  /** The same small picture to draw from in pieces. */
  made(key: string, width: number, height: number, colourAt: (x: number, y: number) => Colour | null): CampCanvas {
    return paintedPicture(`${key}:${width}x${height}`, width, height, colourAt);
  }
  /** Part of a picture drawn longer: only for plain runs, where every row or column is the same. */
  stretch(image: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, x: number, y: number, width: number, height: number): void {
    const smooth = this.context.imageSmoothingEnabled;
    this.context.imageSmoothingEnabled = false;
    this.context.drawImage(image, sx, sy, sw, sh, ...this.edges(x, y, width, height));
    this.context.imageSmoothingEnabled = smooth;
  }
  /** Part of a picture, every pixel `zoom` wide. */
  picture(image: CanvasImageSource, sx: number, sy: number, width: number, height: number, x: number, y: number, zoom = 1): void {
    const smooth = this.context.imageSmoothingEnabled;
    this.context.imageSmoothingEnabled = false;
    this.context.drawImage(image, sx, sy, width, height, ...this.edges(x, y, width * zoom, height * zoom));
    this.context.imageSmoothingEnabled = smooth;
  }
  /** One line; `y` is the top of the capitals. Answers its width. */
  text(x: number, y: number, text: string, options: CampTextOptions = {}): number {
    const face = options.face ?? 'text', width = measureText(text, face);
    const left = Math.round(options.align === 'center' ? x - width / 2 : options.align === 'right' ? x - width : x);
    const transform = this.context.getTransform(), screen = Math.hypot(transform.a, transform.b) || 1;
    const [penX, penY] = this.edges(left, Math.round(y), 0, 0);
    if (options.outline !== undefined) drawHearthLine(this.context, text, penX, penY, 1, face, options.outline, screen, true);
    drawHearthLine(this.context, text, penX, penY, 1, face, options.colour ?? TEXT, screen);
    return width;
  }
  /** Draws only inside a rectangle. */
  within(x: number, y: number, width: number, height: number, draw: () => void): void {
    this.context.save(); this.context.beginPath(); this.context.rect(...this.edges(x, y, width, height)); this.context.clip();
    try { draw(); } finally { this.context.restore(); }
  }
}
