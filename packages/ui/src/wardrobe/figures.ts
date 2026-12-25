import { markCanvasDensity, registerArtDetail } from '../art-density.js';
import type { WardrobeArt } from './art.js';
import type { WardrobeDensity } from './catalogue.js';
import { composeFigure, FIGURE_FOOT, FIGURE_SIZE, heldTip, type FigureOptions } from './compose.js';
import { figureLayers, type FigureLayer } from './layers.js';
import type { WardrobeLook } from './look.js';

export interface FigurePose extends FigureOptions { readonly group: string; readonly index: number }
/** A last change to the finished pixels, for example the grey of a sleeping player's statue. Runs once per cached picture. */
export interface FigureFinish { readonly key: string; readonly apply: (rgba: Uint8ClampedArray, width: number, height: number) => void }
export interface FigureReach { readonly top: number; readonly bottom: number; readonly side: number; /** Columns to the left and to the right of the foot. */ readonly left: number; readonly right: number }
/** Between two tries to have all 2x sheets of a figure in memory at once. */
const AGAIN_MS = 250, LONGEST_MS = 4000;
export interface Figure {
  /** 64x64 native pixels, foot at (32, 47). Its 2x copy is registered with `art-density`. */
  readonly image: HTMLCanvasElement;
  /** Grows when the canvas is painted again. */
  readonly revision: number;
  readonly layers: readonly FigureLayer[];
  /** The rows that are drawn, and how far the picture reaches to either side of the foot. */
  readonly reach: FigureReach;
  /** The far end of the thing in the hand, if it is drawn. */
  readonly tip?: readonly [number, number] | undefined;
  /** The same picture at 2x for the world pass, marked with its density. Null while a sheet is missing. Ask in the frame that draws it. */
  readonly redrawn: () => { readonly image: HTMLCanvasElement; readonly revision: number } | null;
}
interface Slot { reach: FigureReach; tip?: readonly [number, number] | undefined; image: HTMLCanvasElement; detail?: HTMLCanvasElement; dense?: { image: HTMLCanvasElement; revision: number; of: number }; redrawn: Figure['redrawn']; revision: number; layers: readonly FigureLayer[]; paint: (density: WardrobeDensity) => ImageData | null }

/**
 * Finished figures, at most `limit` of them (256 are 4 MB, and 16 MB more when the world shows them at 2x).
 * With `recycle` a new figure takes over the canvas of the oldest: the WebGL world keeps every image it has seen, but
 * understands `revision`. The canvas world knows an image by its identity, so there every figure gets a new one.
 */
export class FigureCache {
  readonly #slots = new Map<string, Slot>();
  #revision = 0;
  /** Told after a canvas was painted. The engine marks its texture revision here. */
  painted: ((canvas: HTMLCanvasElement, revision: number) => void) | undefined;
  constructor(readonly art: WardrobeArt, readonly recycle: boolean, readonly limit = 256) {}
  get size(): number { return this.#slots.size; }

  /** Null while the sheets that every character needs are not here; the caller then draws the figure of the atlas. */
  figure(look: WardrobeLook, pose: FigurePose, finish?: FigureFinish): Figure | null {
    const { art } = this, wardrobe = art.wardrobe;
    if (wardrobe === undefined) { void art.load().catch(() => undefined); return null; }
    const layers = figureLayers(look, pose.group, pose.index, wardrobe, sheet => art.has(sheet));
    if (layers === null) return null;
    const { stride } = pose;
    const key = `${layers.map(layer => `${layer.part}=${layer.sheet}@${layer.tint}${layer.thing ?? ''}`).join('|')}|${pose.group}:${pose.index}|${pose.waist ?? ''}|${
      stride ? `${stride.group}:${stride.index}:${stride.bob}:${stride.shift ?? 0}` : ''}|${finish?.key ?? ''}`;
    const known = this.#slots.get(key);
    if (known !== undefined) { this.#slots.delete(key); this.#slots.set(key, known); return known; }
    let slot: Slot | undefined;
    if (this.#slots.size >= this.limit) {
      const [oldest, old] = this.#slots.entries().next().value!; this.#slots.delete(oldest); if (this.recycle) slot = old;
    }
    const pixels = (density: WardrobeDensity): ImageData => {
      const side = FIGURE_SIZE * density, rgba = new Uint8ClampedArray(composeFigure(layers, pose.group, pose.index, density, art.reader(density), pose).buffer as ArrayBuffer);
      finish?.apply(rgba, side, side);
      return new ImageData(rgba, side, side);
    };
    const image = slot?.image ?? canvas(FIGURE_SIZE), context = image.getContext('2d'); if (context === null) return null;
    const native = pixels(1), reach = figureReach(native.data); context.putImageData(native, 0, 0);
    const revision = ++this.#revision;
    if (slot === undefined) { const made: Slot = { image, revision, layers, reach, paint: () => null, redrawn: () => this.#dense(made) }; slot = made; this.#register(slot); }
    slot.revision = revision; slot.layers = layers; slot.reach = reach; slot.tip = heldTip(layers, pose.group, pose.index, art.reader(1));
    slot.paint = density => layers.every(layer => art.has(layer.sheet, density)) ? pixels(density) : null;
    this.#slots.set(key, slot); this.painted?.(image, revision);
    if (slot.detail !== undefined) this.#repaintDetail(slot);
    return slot;
  }
  #register(slot: Slot): void {
    registerArtDetail(slot.image, { 2: [{ y: 0, height: FIGURE_SIZE, load: async () => {
      const detail = canvas(FIGURE_SIZE * 2); await this.#fine(slot, detail); slot.detail = detail; return detail;
    } }] });
  }
  /** Paints a figure at 2x. Where memory is short, one of its sheets may have made room for another before the last one came; then it asks
   * again, so a figure does not stay coarse for good. */
  async #fine(slot: Slot, detail: HTMLCanvasElement): Promise<void> {
    for (let wait = AGAIN_MS; ; wait = Math.min(LONGEST_MS, wait * 2)) {
      await Promise.all(slot.layers.map(layer => this.art.request(layer.sheet, 2)));
      if (this.#paintDetail(slot, detail) || ![...this.#slots.values()].includes(slot)) return;
      await new Promise(done => { setTimeout(done, wait * (1 + Math.random())); });
    }
  }
  /** A canvas that was taken over must not show the old figure at 2x, so it shows the native pixels until the sheets are here. */
  #repaintDetail(slot: Slot): void {
    const detail = slot.detail!;
    if (!this.#paintDetail(slot, detail)) void this.#fine(slot, detail);
  }
  /** The interface scales its copy itself, so the world has a canvas of its own. */
  #dense(slot: Slot): { image: HTMLCanvasElement; revision: number } | null {
    if (slot.dense?.of === slot.revision) return slot.dense;
    const pixels = slot.paint(2); if (pixels === null) return null;
    const image = slot.dense?.image ?? canvas(FIGURE_SIZE * 2), context = image.getContext('2d'); if (context === null) return null;
    context.putImageData(pixels, 0, 0); markCanvasDensity(image, 2);
    slot.dense = { image, revision: ++this.#revision, of: slot.revision }; this.painted?.(image, this.#revision);
    return slot.dense;
  }
  #paintDetail(slot: Slot, detail: HTMLCanvasElement): boolean {
    const context = detail.getContext('2d'), image = slot.paint(2); if (context === null) return false;
    if (image !== null) context.putImageData(image, 0, 0);
    else {
      context.imageSmoothingEnabled = false; context.clearRect(0, 0, detail.width, detail.height);
      context.drawImage(slot.image, 0, 0, detail.width, detail.height);
    }
    this.painted?.(detail, ++this.#revision); return image !== null;
  }
}
export function figureReach(rgba: ArrayLike<number>): FigureReach {
  const [foot] = FIGURE_FOOT; let top = FIGURE_SIZE, bottom = 0, side = 0, left = 0, right = 0;
  for (let y = 0; y < FIGURE_SIZE; y++) for (let x = 0; x < FIGURE_SIZE; x++) if (rgba[(y * FIGURE_SIZE + x) * 4 + 3]! > 0) { top = Math.min(top, y); bottom = y + 1; side = Math.max(side, Math.abs(x + .5 - foot)); left = Math.max(left, foot - x); right = Math.max(right, x + 1 - foot); }
  return { top, bottom, side: Math.ceil(side), left, right };
}
function canvas(side: number): HTMLCanvasElement { const made = document.createElement('canvas'); made.width = made.height = side; return made; }
