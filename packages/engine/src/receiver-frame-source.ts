import { renderOperationCounters, type AssetFrameSource } from '@orchard/ui';
import type { RgbColor } from './lighting.js';
import { LightingNumericKey } from './lighting-numeric-key.js';
import { webglWorldBackend } from './webgl/hooks.js';
import { copyArt, denseCanvas, denseSource, type WorldArt } from './world-detail.js';

export const RECEIVER_TINT_PAGE_WIDTH = 512;
export const RECEIVER_TINT_PAGE_HEIGHT = 2048;
export const RECEIVER_TINT_PAGE_BYTES = RECEIVER_TINT_PAGE_WIDTH * RECEIVER_TINT_PAGE_HEIGHT * 4;
interface TintEntry {
  readonly hash: number; readonly signature: readonly number[];
  readonly source: AssetFrameSource; readonly page: TintPage;
}
interface TintPage {
  readonly canvas: HTMLCanvasElement; readonly context: CanvasRenderingContext2D;
  /** Canvas pixels per native pixel; sources on the page stay native. */ readonly density: number;
  readonly entries: TintEntry[];
  x: number; y: number; rowHeight: number; generation: number; used: number;
}
interface Slot { readonly page: TintPage; readonly x: number; readonly y: number }

/** Exact-RGB frames share bounded tint pages. A generation rollover invalidates
 * the whole page; callers must draw returned scratch rectangles immediately. */
export class ReceiverFrameCache {
  private retainedBytes = 0;
  private readonly entries = new Map<number, TintEntry[]>();
  private readonly pages: TintPage[] = [];
  private readonly key = new LightingNumericKey();
  private identities = new WeakMap<object, number>();
  private sequence = 0;
  private clock = 0;
  private allocationsValue = 0;
  builds = 0;
  reuses = 0;
  /** surfaceLimit now caps pages; budgets below one full page permit only white passthrough. */
  constructor(readonly budgetBytes = 4 * 1024 * 1024, readonly surfaceLimit = 256, private readonly layout: 'full' | 'compact' = 'full') {
    if (!Number.isSafeInteger(budgetBytes) || budgetBytes < 0
      || !Number.isSafeInteger(surfaceLimit) || surfaceLimit < 1) throw new Error('Invalid receiver cache budget');
  }
  get bytes(): number { return this.retainedBytes; }
  get surfaces(): number { return this.pages.length; }
  get allocations(): number { return this.allocationsValue; }
  /** Results are immediate-draw scratch sources. Consumers must not retain or
   * derive another identity-keyed cache from their mutable Canvas image. `art`
   * holds the redrawn copy of the frame; the tinted copy is then just as dense. */
  source(source: AssetFrameSource, color: RgbColor, art: WorldArt | null = null): AssetFrameSource {
    if (color.r === 255 && color.g === 255 && color.b === 255) return source;
    if (!Number.isSafeInteger(source.width) || !Number.isSafeInteger(source.height)
      || source.width <= 0 || source.height <= 0 || source.width > RECEIVER_TINT_PAGE_WIDTH
      || source.height > RECEIVER_TINT_PAGE_HEIGHT || this.budgetBytes < RECEIVER_TINT_PAGE_BYTES) throw new Error('receiver_frame_budget_exceeded');
    const key = this.key.reset().add(this.identity(source.image)).add(source.emissiveSpans?.length ? this.identity(source.emissiveSpans) : 0)
      .add(source.x).add(source.y).add(source.width).add(source.height).add(color.r).add(color.g).add(color.b);
    if (art !== null) key.add(this.identity(art.image)).add(art.density);
    const bucket = this.entries.get(key.hash), density = art?.density ?? 1;
    if (bucket !== undefined) for (const entry of bucket) if (key.matches(entry.signature)) {
      this.requireContext(entry.page); entry.page.used = ++this.clock;
      renderOperationCounters.tintReuses++; return entry.source;
    }
    const slot = this.reserve(source.width * density, source.height * density, density);
    const { page, x, y } = slot;
    try { this.draw(page.context, source, color, x, y, art, density); }
    catch (error) { this.release(page); throw new Error('receiver_frame_surface_unavailable', { cause: error }); }
    const result = { image: page.canvas, x: x / density, y: y / density, width: source.width, height: source.height };
    const entry = { hash: key.hash, signature: key.copy(), source: result, page };
    const current = this.entries.get(entry.hash);
    if (current === undefined) this.entries.set(entry.hash, [entry]); else current.push(entry);
    page.entries.push(entry); page.used = ++this.clock;
    this.builds++; renderOperationCounters.tintBuilds++;
    return result;
  }
  private identity(value: object): number {
    let id = this.identities.get(value);
    if (id === undefined) { id = ++this.sequence; this.identities.set(value, id); }
    return id;
  }
  private reserve(width: number, height: number, density: number): Slot {
    for (const page of this.pages) {
      if (page.density !== density) continue;
      const slot = this.fit(page, width, height);
      if (slot !== null) { this.requireContext(page); return slot; }
    }
    // Drawing a new tint after a world draw can force a snapshot of the
    // entire source canvas. Keep those writes local and evict cold pages
    // independently, even when a moving light produces new RGBs every frame.
    const pageWidth = this.layout === 'compact' ? Math.max(128 * density, width) : RECEIVER_TINT_PAGE_WIDTH * density;
    const pageHeight = this.layout === 'compact' ? Math.max(128 * density, height) : RECEIVER_TINT_PAGE_HEIGHT * density;
    // The budget counts native pixels: the same sprites fit at every density.
    const bytes = pageWidth * pageHeight * 4, budget = this.budgetBytes * density * density;
    let recycled: TintPage | undefined;
    while (this.pages.length >= this.surfaceLimit || this.bytes + bytes > budget) {
      let oldest = this.pages[0]!;
      for (const candidate of this.pages) if (candidate.used < oldest.used) oldest = candidate;
      this.requireContext(oldest);
      if (oldest.density === density && oldest.canvas.width === pageWidth && oldest.canvas.height === pageHeight) {
        recycled = oldest;
        break;
      }
      this.release(oldest);
    }
    if (!recycled) {
      let canvas: HTMLCanvasElement | undefined;
      try {
        canvas = document.createElement('canvas'); this.allocationsValue++;
        canvas.width = pageWidth; canvas.height = pageHeight;
        const context = canvas.getContext('2d');
        if (context === null || context.isContextLost?.()) throw new Error('Canvas unavailable');
        denseCanvas(canvas, density);
        const page = { canvas, context, density, entries: [], x: 0, y: 0, rowHeight: 0, generation: 0, used: 0 };
        this.retainedBytes += bytes;
        this.pages.push(page); return this.fit(page, width, height)!;
      } catch (error) {
        if (canvas !== undefined) canvas.width = canvas.height = 0;
        throw new Error('receiver_frame_surface_unavailable', { cause: error });
      }
    }
    const page = recycled;
    this.evict(page);
    try {
      page.context.setTransform(1, 0, 0, 1, 0, 0);
      page.context.clearRect(0, 0, pageWidth, pageHeight);
    } catch (error) { this.release(page); throw new Error('receiver_frame_surface_unavailable', { cause: error }); }
    page.x = page.y = page.rowHeight = 0; page.generation++;
    this.reuses++; renderOperationCounters.tintSurfaceReuses++;
    return this.fit(page, width, height)!;
  }
  private fit(page: TintPage, width: number, height: number): Slot | null {
    if (width > page.canvas.width) return null;
    let x = page.x, y = page.y, rowHeight = page.rowHeight;
    if (x + width > page.canvas.width) { x = 0; y += rowHeight; rowHeight = 0; }
    if (y + height > page.canvas.height) return null;
    page.x = x + width; page.y = y; page.rowHeight = Math.max(rowHeight, height);
    return { page, x, y };
  }
  private requireContext(page: TintPage): void {
    if (page.context.isContextLost?.()) { this.release(page); throw new Error('receiver_frame_surface_unavailable'); }
  }
  private draw(context: CanvasRenderingContext2D, source: AssetFrameSource, color: RgbColor, x: number, y: number, art: WorldArt | null, density: number): void {
    const { width, height } = source, pixelWidth = width * density, pixelHeight = height * density;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1; context.globalCompositeOperation = 'source-over'; context.imageSmoothingEnabled = false;
    context.save();
    try {
      // destination-in otherwise clears neighboring packed entries outside its source rectangle.
      context.beginPath(); context.rect(x, y, pixelWidth, pixelHeight); context.clip();
      // On black, so that a see-through shadow stays dark: multiplying where nothing lies under it would fill it with the light itself.
      context.clearRect(x, y, pixelWidth, pixelHeight);
      context.fillStyle = '#000'; context.fillRect(x, y, pixelWidth, pixelHeight);
      copyArt(context, source, art, width, height, x / density, y / density, density);
      context.globalCompositeOperation = 'multiply';
      context.fillStyle = `rgb(${color.r},${color.g},${color.b})`; context.fillRect(x, y, pixelWidth, pixelHeight);
      context.globalCompositeOperation = 'destination-in';
      copyArt(context, source, art, width, height, x / density, y / density, density);
      context.globalCompositeOperation = 'source-over';
      const emission = source.emissiveSpans;
      for (let i = 0; i < (emission?.length ?? 0); i += 3) {
        const row = emission![i]!, left = emission![i + 1]!, span = emission![i + 2]!;
        copyArt(context, source, art, span, 1, x / density + left, y / density + row, density, left, row);
      }
    } finally { context.restore(); }
  }
  private evict(page: TintPage): void {
    for (const entry of page.entries) {
      const bucket = this.entries.get(entry.hash)!;
      bucket.splice(bucket.indexOf(entry), 1);
      if (bucket.length === 0) this.entries.delete(entry.hash);
    }
    page.entries.length = 0;
  }
  private release(page: TintPage): void {
    this.retainedBytes -= page.canvas.width * page.canvas.height * 4;
    this.evict(page); page.canvas.width = page.canvas.height = 0;
    const index = this.pages.indexOf(page);
    if (index >= 0) this.pages.splice(index, 1);
  }
  reset(): void {
    for (const page of this.pages) { page.canvas.width = page.canvas.height = 0; page.entries.length = 0; }
    this.retainedBytes = 0;
    this.pages.length = 0; this.entries.clear(); this.identities = new WeakMap(); this.sequence = 0; this.clock = 0;
    this.builds = 0; this.reuses = 0; this.allocationsValue = 0;
  }
}

// One weakly held slot per context avoids allocating a scope and churning
// the WeakMap for each sprite. Restore both references on every exit.
const receivers = new WeakMap<CanvasRenderingContext2D, { cache: ReceiverFrameCache | undefined; color: RgbColor | undefined }>();
export function withWorldReceiverLight(context: CanvasRenderingContext2D, cache: ReceiverFrameCache, color: RgbColor, draw: () => void): void {
  let slot = receivers.get(context);
  if (slot === undefined) {
    slot = { cache: undefined, color: undefined };
    receivers.set(context, slot);
  }
  const previousCache = slot.cache, previousColor = slot.color;
  slot.cache = cache;
  slot.color = color;
  try { draw(); } finally {
    slot.cache = previousCache;
    slot.color = previousColor;
  }
}
/** The light on the thing that is drawn now, for painters that fill rectangles instead of copying frames. */
export function receiverColor(context: CanvasRenderingContext2D): RgbColor | undefined { return receivers.get(context)?.color; }
export function receiverFrameSource(context: CanvasRenderingContext2D, source: AssetFrameSource): AssetFrameSource {
  const receiver = receivers.get(context);
  if (receiver?.cache === undefined || receiver.color === undefined) return source;
  return webglWorldBackend(context)?.associateSource(source, { receiverRgb: receiver.color })
    ?? receiver.cache.source(source, receiver.color, denseSource(context, source.image, source.y, source.height));
}
