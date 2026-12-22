import { drawHearthLine, hearthMetrics, hearthWidth, type HearthFace } from '../../../hearth-font.js';

/** Hard pixels, painted by rule. The plates, links and flags of the skill window are drawn point by point in art px (the approved
 * drawings are made the same way) and kept as small canvases, because they are too many shapes in too many states to store as pictures. */
const inks = new Map<string, number>();
function inkOf(colour: string): number {
  let ink = inks.get(colour); if (ink === undefined) inks.set(colour, ink = Number.parseInt(colour.slice(1), 16)); return ink;
}
export function mixColour(a: string, b: string, k: number): string {
  const p = inkOf(a), q = inkOf(b), at = (shift: number) => Math.round((p >> shift & 255) + ((q >> shift & 255) - (p >> shift & 255)) * k) << shift;
  return `#${(at(16) | at(8) | at(0)).toString(16).padStart(6, '0')}`;
}
/** A steady random number from 0 to 1 for a place. */
export function placeNoise(x: number, y = 0, seed = 0): number {
  let value = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  value = Math.imul(value ^ value >>> 13, 1274126177); return ((value ^ value >>> 16) >>> 0) / 4294967296;
}
export const wrapNumber = (value: number, size: number): number => (value % size + size) % size;
export type ArtPainter = (x: number, y: number) => string | null;

export class ArtRaster {
  private readonly data: Uint8ClampedArray;
  constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4); }
  set(x: number, y: number, colour: string): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const at = (y * this.width + x) * 4, ink = inkOf(colour); this.data[at] = ink >> 16; this.data[at + 1] = ink >> 8 & 255; this.data[at + 2] = ink & 255; this.data[at + 3] = 255;
  }
  clear(x: number, y: number): void { if (x >= 0 && y >= 0 && x < this.width && y < this.height) this.data[(y * this.width + x) * 4 + 3] = 0; }
  paint(x: number, y: number, width: number, height: number, painter: ArtPainter): void {
    for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) { const colour = painter(i, j); if (colour !== null) this.set(x + i, y + j, colour); }
  }
  toCanvas(): HTMLCanvasElement {
    const canvas = document.createElement('canvas'); canvas.width = this.width; canvas.height = this.height;
    const context = canvas.getContext('2d'); if (!context) return canvas;
    const image = context.createImageData(this.width, this.height); image.data.set(this.data); context.putImageData(image, 0, 0); return canvas;
  }
}

export type ArtCorner = 0 | { readonly cut: number } | { readonly r: number };
/** Depth from the edge and the light on it, for a plate with cut or round corners; null outside. */
export function artPlate(width: number, height: number, corner: ArtCorner | readonly [ArtCorner, ArtCorner, ArtCorner, ArtCorner]): (x: number, y: number) => { readonly d: number; readonly l: number } | null {
  const corners = (Array.isArray(corner) ? corner : [corner, corner, corner, corner]) as readonly ArtCorner[];
  return (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    const right = width - 1 - x, bottom = height - 1 - y; let d = Math.min(x, right, y, bottom), l = d === y ? 1 : d === x ? .6 : d === bottom ? -1 : -.6;
    for (const [i, j, shape, light] of [[x, y, corners[0], 1], [right, y, corners[1], .4], [right, bottom, corners[2], -1], [x, bottom, corners[3], -.3]] as const) {
      if (!shape) continue;
      if ('cut' in shape) { const q = i + j - shape.cut; if (q < 0) return null; const e = q < 3 ? q : Math.floor(q * .72 + .6); if (e < d) { d = e; l = light; } }
      else if (i < shape.r && j < shape.r) { const e = Math.floor(shape.r + .35 - Math.hypot(shape.r - i - .5, shape.r - j - .5)); if (e < 0) return null; if (e < d) { d = e; l = light; } }
    }
    return { d, l };
  };
}

const kept = new Map<string, HTMLCanvasElement>();
/** Paints a shape once for each state it can have. */
export function keptArt(key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
  const known = kept.get(key); if (known) return known;
  if (kept.size >= 480) kept.delete(kept.keys().next().value!);
  const canvas = make(); kept.set(key, canvas); return canvas;
}

/** Letters at the size of the drawings: one letter pixel is one art px, whatever letters the rest of the window uses, because the
 * places on the road leave exactly this much room. The context is in art px. `y` is the top of the capitals. */
export function drawArtText(context: CanvasRenderingContext2D, text: string, x: number, y: number, options: { readonly face?: HearthFace; readonly colour: string; readonly rim?: string; readonly align?: 'left' | 'center' | 'right' }): number {
  const face = options.face ?? 'small', width = hearthWidth(text, face), transform = typeof context.getTransform === 'function' ? context.getTransform() : null;
  const left = Math.round(options.align === 'center' ? x - width / 2 : options.align === 'right' ? x - width : x), screen = transform ? Math.hypot(transform.a, transform.b) || 1 : 1;
  if (options.rim) drawHearthLine(context, text, left, Math.round(y), 1, face, options.rim, screen, true);
  drawHearthLine(context, text, left, Math.round(y), 1, face, options.colour, screen); return width;
}
export const artTextWidth = (text: string, face: HearthFace = 'small'): number => hearthWidth(text, face);
export const artCapHeight = (face: HearthFace = 'small'): number => hearthMetrics(face).cap;
/** Runs a paint in art px at a logical point. */
export function inArtPixels(context: CanvasRenderingContext2D, x: number, y: number, paint: () => void): void {
  context.save(); context.translate(x, y); context.scale(.5, .5); try { paint(); } finally { context.restore(); }
}
