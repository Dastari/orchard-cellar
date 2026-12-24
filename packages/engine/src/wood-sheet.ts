import { TILE_SIZE_PIXELS } from '@orchard/sim';
import { outlineReader } from './picture-outline.js';
import { markCanvasRevision } from './webgl/hooks.js';
import { canvasDensity, markCanvasDensity, worldDetailScale } from './world-detail.js';

/** A colour as one number. */
export const WHITE = 0xffffff, red = (colour: number): number => colour >> 16, green = (colour: number): number => colour >> 8 & 255, blue = (colour: number): number => colour & 255;
/** Closer than this nobody can tell two lights apart. */
export const NEAR = 5;
export const alike = (a: number, b: number): boolean => a === b || (Math.abs(red(a) - red(b)) < NEAR && Math.abs(green(a) - green(b)) < NEAR && Math.abs(blue(a) - blue(b)) < NEAR);
/** So different that nobody should see the old one next to the new: a wood last seen by day, entered again at night. */
const LEAP = 40;
const apart = (a: number, b: number): boolean => Math.max(Math.abs(red(a) - red(b)), Math.abs(green(a) - green(b)), Math.abs(blue(a) - blue(b))) > LEAP;

/** Paints a picture once. A finished bitmap is drawn many times faster than a canvas, of which the browser takes a new snapshot for every piece. */
export function finished(width: number, height: number, density: number, paint: (pen: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) => void): CanvasImageSource | null {
  const canvas = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(width, height);
  if (!('transferToImageBitmap' in canvas)) { canvas.width = width; canvas.height = height; }
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (pen === null) return null;
  pen.imageSmoothingEnabled = false; paint(pen);
  const image = 'transferToImageBitmap' in canvas ? canvas.transferToImageBitmap() : canvas;
  if (density > 1) markCanvasDensity(image, density);
  return image;
}
const discard = (image: CanvasImageSource): void => { if ('close' in image) image.close(); };

interface LitCopy { readonly image: CanvasImageSource; readonly colour: number; readonly density: number }
/** One finished picture. Many squares share one, such as the closed roof of a forest. */
/** One canvas for each use, as large as it was ever needed. */
function scratch(): (width: number, height: number) => CanvasRenderingContext2D | null {
  let pen: CanvasRenderingContext2D | null = null;
  return (width, height) => {
    pen ??= document.createElement('canvas').getContext('2d');
    if (pen !== null) { const { canvas } = pen; if (canvas.width < width) canvas.width = width; if (canvas.height < height) canvas.height = height; }
    return pen;
  };
}
const grid = scratch(), light = scratch();
/**
 * What lamps add to a piece of a picture, to be laid over it with `lighter`. `colours` holds four bytes for the middle of each tile, one tile further than
 * the piece on every side; between them the light is smooth.
 */
export function lampLight(image: CanvasImageSource, sourceX: number, sourceY: number, columns: number, rows: number, tile: number, colours: Uint8ClampedArray<ArrayBuffer>): CanvasImageSource | null {
  const width = columns * tile, height = rows * tile, dots = grid(columns + 2, rows + 2), pen = light(width, height);
  if (dots === null || pen === null) return null;
  dots.putImageData(new ImageData(colours, columns + 2, rows + 2), 0, 0);
  pen.globalCompositeOperation = 'source-over'; pen.fillStyle = '#000'; pen.fillRect(0, 0, width, height);
  pen.imageSmoothingEnabled = false; pen.drawImage(image, sourceX, sourceY, width, height, 0, 0, width, height);
  pen.globalCompositeOperation = 'multiply'; pen.imageSmoothingEnabled = true;
  // The middle of the first dot lies half a tile outside the piece.
  pen.drawImage(dots.canvas, 0, 0, columns + 2, rows + 2, -tile, -tile, width + 2 * tile, height + 2 * tile);
  pen.globalCompositeOperation = 'destination-in'; pen.imageSmoothingEnabled = false; pen.drawImage(image, sourceX, sourceY, width, height, 0, 0, width, height);
  return pen.canvas;
}
export class WoodSheet {
  #native: HTMLCanvasElement | null = null;
  #closed: ((x: number, y: number) => boolean) | undefined;
  #hour: LitCopy | null = null;
  readonly width: number; readonly height: number;
  /** `density`: picture pixels in one native pixel. */
  constructor(readonly image: CanvasImageSource, width: number, height: number, private readonly density: number, private readonly outline?: string) {
    this.width = width / density; this.height = height / density;
    if (density > 1) markCanvasDensity(image, density);
  }
  for(context: CanvasRenderingContext2D): CanvasImageSource {
    if (this.density === 1 || worldDetailScale(context) > 1) return this.image;
    if (this.#native === null) { 
      // Averaged to one pixel for each native one.
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d'); canvas.width = this.width; canvas.height = this.height;
      if (pen !== null) { pen.imageSmoothingEnabled = true; pen.drawImage(this.image, 0, 0, this.width, this.height); markCanvasRevision(canvas); this.#native = canvas; }
    }
    return this.#native ?? this.image;
  }
  /** For the Canvas painter: the whole picture in the light of the hour. It is made again when that light has changed visibly; until its turn comes it keeps the one before, unless the light has made a leap. */
  hour(context: CanvasRenderingContext2D, colour: number, turn: () => boolean): CanvasImageSource {
    const own = this.for(context), density = canvasDensity(own);
    if (alike(colour, WHITE)) { this.#hour = null; return own; }
    if (this.#hour === null || this.#hour.density !== density || apart(this.#hour.colour, colour) || (!alike(this.#hour.colour, colour) && turn())) {
      if (this.#hour !== null) discard(this.#hour.image);
      this.#hour = this.#lit(own, density, colour);
    }
    return this.#hour?.image ?? own;
  }
  #lit(own: CanvasImageSource, density: number, colour: number): LitCopy | null {
    const width = this.width * density, height = this.height * density;
    const image = finished(width, height, density, pen => {
      // On black, so that a see-through shadow stays dark; the last step takes away what the picture leaves open.
      pen.globalCompositeOperation = 'source-over'; pen.fillStyle = '#000'; pen.fillRect(0, 0, width, height); pen.drawImage(own, 0, 0, width, height);
      pen.globalCompositeOperation = 'multiply'; pen.fillStyle = `rgb(${red(colour)},${green(colour)},${blue(colour)})`; pen.fillRect(0, 0, width, height);
      pen.globalCompositeOperation = 'destination-in'; pen.drawImage(own, 0, 0, width, height);
    });
    return image === null ? null : { image, colour, density };
  }
  /** Is it closed at this native pixel? Told by the outline that was made with the picture, to a quarter tile; a picture without one covers everything. */
  opaque(x: number, y: number): boolean {
    this.#closed ??= outlineReader(this.outline, this.width / TILE_SIZE_PIXELS, this.height / TILE_SIZE_PIXELS) ?? (() => true);
    return this.#closed(x >> 2, y >> 2);
  }
  /** Lets go of the copies, and of the picture itself when it was made here. */
  discard(): void {
    if (this.#hour !== null) discard(this.#hour.image);
    this.#hour = null; discard(this.image);
  }
}
