import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveArtDetail, registerArtDetail, withWholePixels } from '@orchard/ui';
import { copyArt, denseSource, drawDense, installCanvasDetail, markCanvasDensity, removeCanvasDetail, watchWorldArt, withNativeArt, withRedrawnArt, worldDetailScale } from './world-detail.js';
import { CanvasWorldPassBackend } from './world-pass-canvas.js';

interface Drawn { readonly image: unknown; readonly at: readonly number[] }
/** A context whose `drawImage` lives on its prototype, as in a browser. */
function surface() {
  const drawn: Drawn[] = [];
  class Context {
    imageSmoothingEnabled = false; a = 1;
    drawImage(image: unknown, ...at: number[]) { drawn.push({ image, at }); }
    getTransform() { return { a: this.a, b: 0 }; }
  }
  const context = new Context();
  return { drawn, raw: context, context: context as unknown as CanvasRenderingContext2D };
}
const picture = (width = 64, height = 64) => ({ width, height }) as unknown as CanvasImageSource;
async function redrawn(image: CanvasImageSource, y = 0, height = 64) {
  const dense = picture(128, height * 2);
  registerArtDetail(image, { 2: [{ y, height, bytes: 1, load: async () => dense }] });
  const { context } = surface();
  installCanvasDetail(context, 2, undefined, 0); context.drawImage(image, 0, y, 16, 16, 0, 0, 32, 32);
  await Promise.resolve(); await Promise.resolve();
  return dense;
}
beforeEach(() => { vi.spyOn(performance, 'now').mockReturnValue(0); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('redrawn art in a Canvas world pass', () => {
  it('leaves a pass at one pixel per pixel alone', async () => {
    const native = picture(); await redrawn(native);
    const { context, raw, drawn } = surface();
    installCanvasDetail(context, 1);
    expect(Object.hasOwn(raw, 'drawImage')).toBe(false);
    context.drawImage(native, 16, 0, 16, 16, 3, 4, 16, 16);
    expect(drawn).toEqual([{ image: native, at: [16, 0, 16, 16, 3, 4, 16, 16] }]);
  });
  it('draws the denser copy from the same native rectangle at two, and stops when the scale goes back', async () => {
    const native = picture(), dense = await redrawn(native, 32, 32);
    const { context, raw, drawn } = surface();
    installCanvasDetail(context, 2);
    context.drawImage(native, 16, 40, 16, 16, 6, 8, 32, 32);
    expect(drawn).toEqual([{ image: dense, at: [32, 16, 32, 32, 6, 8, 32, 32] }]);
    installCanvasDetail(context, 1);
    expect(Object.hasOwn(raw, 'drawImage')).toBe(false); expect(worldDetailScale(context)).toBe(1);
  });
  it('counts a scaled context, flips included, and averages where fewer pixels show than there are', async () => {
    const native = picture(), dense = await redrawn(native), { context, raw, drawn } = surface();
    installCanvasDetail(context, 2);
    raw.a = -2; context.drawImage(native, 0, 0, 16, 16, 0, 0, 16, 16);
    expect(drawn.at(-1)).toEqual({ image: dense, at: [0, 0, 32, 32, 0, 0, 16, 16] });
    raw.a = 1; context.drawImage(native, 0, 0, 16, 16, 0, 0, 16, 16);
    expect(drawn.at(-1)!.image).toBe(native);
    let smooth: boolean | undefined;
    const other = surface(); Object.getPrototypeOf(other.raw).drawImage = function (this: { imageSmoothingEnabled: boolean }) { smooth = this.imageSmoothingEnabled; };
    installCanvasDetail(other.context, 2); other.context.drawImage(native, 0, 0, 16, 16, 0, 0, 24, 24);
    expect(smooth).toBe(true); expect(other.context.imageSmoothingEnabled).toBe(false);
  });
  it('draws a composed figure from native art only, whatever happens inside', async () => {
    const native = picture(); await redrawn(native);
    const { context, drawn } = surface();
    installCanvasDetail(context, 2);
    const draw = () => context.drawImage(native, 0, 0, 16, 16, 0, 0, 32, 32);
    withNativeArt(context, () => withNativeArt(context, draw));
    expect(drawn.at(-1)!.image).toBe(native);
    expect(() => withNativeArt(context, () => { throw new Error('figure'); })).toThrow('figure');
    draw(); expect(drawn.at(-1)!.image).not.toBe(native);
  });
  it('keeps the native size of a dense canvas for every form of drawImage', () => {
    const canvas = picture(512, 512), { context, drawn } = surface();
    markCanvasDensity(canvas, 2); installCanvasDetail(context, 2);
    context.drawImage(canvas, 5, 6); context.drawImage(canvas, 5, 6, 512, 512); context.drawImage(canvas, 16, 16, 32, 16, 0, 0, 64, 32);
    expect(drawn.map(({ at }) => at)).toEqual([[0, 0, 512, 512, 5, 6, 256, 256], [0, 0, 512, 512, 5, 6, 512, 512], [32, 32, 64, 32, 0, 0, 64, 32]]);
  });
  it('keeps recoloured sprites native, and copies derived from a page redrawn', async () => {
    const page = picture(); await redrawn(page);
    const recoloured = picture(), copy = picture(16, 16), sharp = picture(32, 32), { context, drawn } = surface();
    deriveArtDetail(copy, page, { x: 16, y: 0, width: 16, height: 16 }, () => sharp);
    installCanvasDetail(context, 2);
    context.drawImage(recoloured, 0, 0, 16, 16, 0, 0, 32, 32); expect(drawn.at(-1)!.image).toBe(recoloured);
    context.drawImage(copy, 0, 0, 16, 16, 0, 0, 32, 32); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    context.drawImage(copy, 0, 0, 16, 16, 0, 0, 32, 32); expect(drawn.at(-1)!.image).toBe(sharp);
  });
  it('gives tint and light canvases the denser pixels, or the native ones enlarged', async () => {
    const native = picture(), dense = await redrawn(native), target = surface(), { context, drawn } = surface();
    installCanvasDetail(target.context, 2);
    const art = denseSource(target.context, native, 0, 16)!;
    expect(art.image).toBe(dense);
    copyArt(context, { image: native, x: 16, y: 0 }, art, 16, 16, 4, 5, 2);
    copyArt(context, { image: native, x: 16, y: 0 }, null, 16, 16, 4, 5, 2);
    expect(drawn).toEqual([{ image: dense, at: [32, 0, 32, 32, 8, 10, 32, 32] }, { image: native, at: [16, 0, 16, 16, 8, 10, 32, 32] }]);
    expect(withNativeArt(target.context, () => denseSource(target.context, native, 0, 16))).toBeNull();
    installCanvasDetail(target.context, 1); expect(denseSource(target.context, native, 0, 16)).toBeNull();
  });
  it('gives back a drawImage that the context had of its own', () => {
    const { context } = surface(), own = vi.fn(); context.drawImage = own;
    installCanvasDetail(context, 2); expect(context.drawImage).not.toBe(own);
    removeCanvasDetail(context); expect(context.drawImage).toBe(own);
  });
  it('shows the redrawn art from afar too where that was asked for, averaged, and forgets it again', async () => {
    const native = picture(), dense = await redrawn(native), { context, drawn } = surface();
    expect(withRedrawnArt(context, .5, () => {
      expect(withRedrawnArt(context, .5, () => undefined)).toBe(false); // one within another does not end it
      context.drawImage(native, 0, 0, 16, 16, 0, 0, 8, 8); expect(worldDetailScale(context)).toBeGreaterThan(1);
    })).toBe(false);
    expect(drawn.at(-1)).toEqual({ image: dense, at: [0, 0, 32, 32, 0, 0, 8, 8] });
    const late = picture(); registerArtDetail(late, { 2: [{ y: 0, height: 64, bytes: 1, load: () => new Promise(() => undefined) }] });
    expect(withRedrawnArt(context, 2, () => { context.drawImage(late, 0, 0, 16, 16, 0, 0, 32, 32); })).toBe(true);
    context.drawImage(native, 0, 0, 16, 16, 0, 0, 8, 8);
    expect(drawn.at(-1)!.image).toBe(native); expect(worldDetailScale(context)).toBe(1);
    installCanvasDetail(context, 2); context.drawImage(native, 0, 0, 16, 16, 0, 0, 8, 8); expect(drawn.at(-1)!.image).toBe(native);
  });
  it('tells a picture that is not drawn every frame when more art has come', async () => {
    const native = picture(), arrived = vi.fn(), stop = watchWorldArt(arrived, vi.fn());
    await redrawn(native); expect(arrived).toHaveBeenCalledTimes(1);
    stop(); await redrawn(picture()); expect(arrived).toHaveBeenCalledTimes(1);
  });
  it('is switched by the pass: only a layout of two or more touches the context', () => {
    const created: ReturnType<typeof surface>[] = [];
    vi.stubGlobal('document', { createElement: () => {
      const made = surface(); created.push(made);
      Object.assign(made.raw, { setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn() });
      return { width: 0, height: 0, style: {}, getContext: () => made.context };
    } });
    const backend = new CanvasWorldPassBackend(); backend.reserve(64, 64, 0, 0);
    const layout = (integerScale: number) => ({ width: 32, height: 32, integerScale }) as Parameters<typeof backend.begin>[0];
    const raw = backend.context as object;
    backend.begin(layout(1)); expect(Object.hasOwn(raw, 'drawImage')).toBe(false);
    backend.begin(layout(2)); expect(Object.hasOwn(raw, 'drawImage')).toBe(true);
    backend.begin(layout(1)); expect(Object.hasOwn(raw, 'drawImage')).toBe(false);
  });
});

it('draws a picture that is fine by itself from the same pixels in every pass, and reads no transform back for it', () => {
  const rain = picture(), { context, raw, drawn } = surface(), read = vi.spyOn(raw, 'getTransform');
  drawDense(context, rain, 2, 12, 0, 12, 7, 5, 6, 12, 7);
  installCanvasDetail(context, 2); drawDense(context, rain, 2, 12, 0, 12, 7, 5, 6, 24, 14);
  installCanvasDetail(context, 1); drawDense(context, rain, 2, 12, 0, 12, 7, 5, 6, 12, 7);
  expect(drawn.map(({ at }) => at.slice(0, 4))).toEqual([[24, 0, 24, 14], [24, 0, 24, 14], [24, 0, 24, 14]]); expect(read).not.toHaveBeenCalled();
});

it('reuses the WholePixels transform tracker in withRedrawnArt without per-draw getTransform calls', async () => {
  const native = picture(); const dense = await redrawn(native);
  const drawn: Drawn[] = [];
  class PixelContext {
    imageSmoothingEnabled = false; imageSmoothingQuality = 'low'; lineWidth = 1;
    drawImage(image: unknown, ...at: number[]) { drawn.push({ image, at }); }
    fillRect() {} clearRect() {} rect() {} strokeRect() {}
    save() {} restore() {} translate() {} scale() {}
    getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; }
  }
  const raw = new PixelContext();
  const read = vi.spyOn(raw, 'getTransform');
  const context = raw as unknown as CanvasRenderingContext2D;
  withWholePixels(context, () => {
    withRedrawnArt(context, 0.25, () => {
      for (let i = 0; i < 40; i += 1) {
        context.drawImage(native, 0, 0, 16, 16, i * 4, 0, 4, 4);
      }
    });
  });
  expect(drawn).toHaveLength(40);
  expect(drawn[0]!.image).toBe(dense);
  expect(read).toHaveBeenCalledTimes(1);
});
