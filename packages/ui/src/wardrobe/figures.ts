import { registerArtDetail } from '../art-density.js';
import type { WardrobeArt } from './art.js';
import type { WardrobeDensity } from './catalogue.js';
import { composeFigure, FIGURE_SIZE, heldTip, type FigureOptions } from './compose.js';
import { figureLayers, type FigureLayer } from './layers.js';
import type { WardrobeLook } from './look.js';

export interface FigurePose extends FigureOptions { readonly group: string; readonly index: number }
/** A last change to the finished pixels, for example the grey of a sleeping player's statue. Runs once per cached picture. */
export interface FigureFinish { readonly key: string; readonly apply: (rgba: Uint8ClampedArray, width: number, height: number) => void }
export interface Figure {
  /** 64x64 native pixels, foot at (32, 47). Its 2x copy is registered with `art-density`. */
  readonly image: HTMLCanvasElement;
  /** Grows when the canvas is painted again. */
  readonly revision: number;
  readonly layers: readonly FigureLayer[];
  /** The highest pixel of the held thing, if it is drawn. */
  readonly tip?: readonly [number, number] | undefined;
}
interface Slot { tip?: readonly [number, number] | undefined; image: HTMLCanvasElement; detail?: HTMLCanvasElement; revision: number; layers: readonly FigureLayer[]; paint: (density: WardrobeDensity) => ImageData | null }

/**
 * Finished figures, at most `limit` of them (256 are 4 MB, and 16 MB more for those shown at 2x).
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
    const key = `${layers.map(layer => `${layer.part}=${layer.sheet}@${layer.tint}`).join('|')}|${pose.group}:${pose.index}|${pose.waist ?? ''}|${
      stride ? `${stride.group}:${stride.index}:${stride.bob}` : ''}|${finish?.key ?? ''}`;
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
    context.putImageData(pixels(1), 0, 0);
    const revision = ++this.#revision;
    if (slot === undefined) { slot = { image, revision, layers, paint: () => null }; this.#register(slot); }
    slot.revision = revision; slot.layers = layers; slot.tip = heldTip(layers, pose.group, pose.index, art.reader(1));
    slot.paint = density => layers.every(layer => art.has(layer.sheet, density)) ? pixels(density) : null;
    this.#slots.set(key, slot); this.painted?.(image, revision);
    if (slot.detail !== undefined) this.#repaintDetail(slot);
    return slot;
  }
  #register(slot: Slot): void {
    registerArtDetail(slot.image, { 2: [{ y: 0, height: FIGURE_SIZE, load: async () => {
      let revision: number;
      do { revision = slot.revision; await Promise.all(slot.layers.map(layer => this.art.request(layer.sheet, 2))); } while (revision !== slot.revision);
      slot.detail = canvas(FIGURE_SIZE * 2); this.#paintDetail(slot); return slot.detail;
    } }] });
  }
  /** A canvas that was taken over must not show the old figure at 2x, so it shows the native pixels until the sheets are here. */
  #repaintDetail(slot: Slot): void {
    if (this.#paintDetail(slot)) return;
    const { revision } = slot;
    void Promise.all(slot.layers.map(layer => this.art.request(layer.sheet, 2))).then(() => { if (slot.revision === revision) this.#paintDetail(slot); });
  }
  #paintDetail(slot: Slot): boolean {
    const detail = slot.detail!, context = detail.getContext('2d'), image = slot.paint(2); if (context === null) return false;
    if (image !== null) context.putImageData(image, 0, 0);
    else {
      context.imageSmoothingEnabled = false; context.clearRect(0, 0, detail.width, detail.height);
      context.drawImage(slot.image, 0, 0, detail.width, detail.height);
    }
    this.painted?.(detail, ++this.#revision); return image !== null;
  }
}
function canvas(side: number): HTMLCanvasElement { const made = document.createElement('canvas'); made.width = made.height = side; return made; }
