import { beginWorldArtFrame, canvasDensity, markCanvasDensity, onArtMended, onWorldArtChanged, screenMatrix, worldArt, type WorldArt } from '@orchard/ui';
import { onLazyArtReady } from './lazy-art.js';
export { markCanvasDensity, canvasDensity, type WorldArt } from '@orchard/ui';

/**
 * Redrawn world art (wiki: Decisions/ART-D1 Faithful Art Revamp). Painters keep native coordinates and call
 * `drawImage` as they always did; a world pass drawn at two or more pixels per native pixel answers with the denser
 * copy of the same page. At one pixel nothing here runs, so that picture stays as it was, byte for byte.
 */
interface DetailState { scale: number; native: number; always: boolean; missing: ((image: CanvasImageSource, sy: number, sh: number) => void) | undefined;
  /** The context's own `drawImage` before this one replaced it, or `null` when it only had the inherited one. */ replaced: DrawImage | null | undefined }
const states = new WeakMap<object, DetailState>();
/** Just above native size: enough to be answered with the redrawn art. */
const FROM_AFAR = 1.01;
type DrawImage = (this: CanvasRenderingContext2D, image: CanvasImageSource, ...numbers: number[]) => void;

/** Tells a world context how many of its pixels cover one native pixel. The backend calls this for every frame. */
export function setWorldDetail(context: CanvasRenderingContext2D, scale: number, now = performance.now()): void {
  const state = states.get(context);
  if (scale > 1) beginWorldArtFrame(now);
  if (state !== undefined) { state.scale = scale; state.native = 0; }
  else if (scale > 1) states.set(context, { scale, native: 0, always: false, missing: undefined, replaced: undefined });
}
/** 1 where only native art may be used. */
export function worldDetailScale(context: CanvasRenderingContext2D): number {
  const state = states.get(context);
  return state === undefined || state.native > 0 ? 1 : state.scale;
}
/** Draws one figure from native art only. A figure composed of several sheets uses this while any of them has no
 * redrawn copy, so it never mixes whole and half pixels. */
export function withNativeArt<T>(context: CanvasRenderingContext2D, draw: () => T): T {
  const state = states.get(context);
  if (state === undefined) return draw();
  state.native += 1;
  try { return draw(); } finally { state.native -= 1; }
}
/** The denser pixels behind native rows of `image`, for painters that copy art to a canvas of their own. */
export function denseSource(context: CanvasRenderingContext2D, image: CanvasImageSource, sy: number, sh: number): WorldArt | null {
  const scale = worldDetailScale(context);
  if (scale <= 1) return null;
  const density = canvasDensity(image);
  if (density > 1) return { image, density, y: 0 };
  const art = worldArt(image, sy, sh, scale);
  return art === 'pending' ? null : art;
}

function size(image: CanvasImageSource, axis: 'width' | 'height'): number {
  if ('naturalWidth' in image) return axis === 'width' ? image.naturalWidth : image.naturalHeight;
  return Number((image as HTMLCanvasElement)[axis]);
}
/** For a world picture that is drawn only when something asks for it: `arrived` when a new picture would show more art, `mended` when art
 * that showed as the missing picture has come, so what was painted with it is painted again. Returns what stops both. */
export function watchWorldArt(arrived: () => void, mended: () => void): () => void {
  const stops = [onWorldArtChanged(arrived), onLazyArtReady(arrived), onArtMended(mended)];
  return () => { for (const stop of stops) stop(); };
}
/** Draws a part of the world in the redrawn art, at any size, and gives the context back as it was. From afar there are fewer pixels on
 * screen than in the native art, so the denser copy is averaged down; the native art would show the drawing from before the redraw. For
 * Studio, which shares its canvas with buttons and panels; the game never looks from so far away. True when some of that art is still
 * missing. */
export function withRedrawnArt(context: CanvasRenderingContext2D, zoom: number, draw: () => void): boolean {
  if (worldDetailScale(context) > 1) { draw(); return false; } // within another one, which will tell
  const { a, b } = screenMatrix(context);
  let missing = false;
  installCanvasDetail(context, Math.max(zoom * Math.hypot(a, b), FROM_AFAR), () => { missing = true; });
  states.get(context)!.always = true;
  try { draw(); } finally { removeCanvasDetail(context); }
  return missing;
}
/** Gives a Canvas context its own `drawImage`, which resolves the denser copy. Only used above one pixel per pixel. */
export function installCanvasDetail(context: CanvasRenderingContext2D, scale: number, missing?: DetailState['missing'], now?: number): void {
  setWorldDetail(context, scale, now);
  if (scale <= 1) { removeCanvasDetail(context); return; }
  const state = states.get(context)!;
  state.missing = missing;
  if (state.replaced !== undefined) return;
  const native = context.drawImage as unknown as (
    this: CanvasRenderingContext2D,
    image: CanvasImageSource,
    a0: number, a1: number, a2?: number, a3?: number,
    a4?: number, a5?: number, a6?: number, a7?: number,
  ) => void;
  state.replaced = Object.hasOwn(context, 'drawImage') ? (native as unknown as DrawImage) : null;
  const draw = function detailDrawImage(
    this: CanvasRenderingContext2D,
    image: CanvasImageSource,
    a0: number, a1: number, a2?: number, a3?: number,
    a4?: number, a5?: number, a6?: number, a7?: number,
  ): void {
    const own = canvasDensity(image);
    if (a7 === undefined) {
      // Without a source rectangle, a dense canvas still has the size it stands for.
      const width = size(image, 'width') / own, height = size(image, 'height') / own;
      if (a2 === undefined && !(own === 1 && state.native > 0)) draw.call(this, image, 0, 0, width, height, a0, a1, width, height);
      else if (a3 !== undefined) draw.call(this, image, 0, 0, width, height, a0, a1, a2, a3);
      else native.call(this, image, a0, a1);
      return;
    }
    const sx = a0, sy = a1, sw = a2!, sh = a3!, dx = a4!, dy = a5!, dw = a6!, dh = a7;
    let density = own, source = image, top = 0;
    let shown = dw / sw;
    // Most painters scale their rectangles; the few that scale the context instead pay for reading it back.
    if (!(shown > 1.001)) { const transform = screenMatrix(this); shown *= Math.hypot(transform.a, transform.b); }
    if (own === 1 && state.native === 0) {
      const art = worldArt(image, sy, sh, state.always ? Math.max(shown, FROM_AFAR) : shown);
      if (art === 'pending') state.missing?.(image, sy, sh);
      else if (art !== null) { source = art.image; density = art.density; top = art.y; }
    }
    if (density === 1) { native.call(this, image, sx, sy, sw, sh, dx, dy, dw, dh); return; }
    // Fewer pixels on screen than in the copy: average them, rather than dropping every other one.
    const smooth = this.imageSmoothingEnabled, average = !smooth && shown < density * .999;
    // More than two pixels into one need the better filter, or thin lines come and go.
    const far = average && state.always && shown < density * .5;
    const quality = far ? this.imageSmoothingQuality : undefined;
    if (average) this.imageSmoothingEnabled = true;
    if (far) this.imageSmoothingQuality = 'medium';
    native.call(this, source, sx * density, (sy - top) * density, sw * density, sh * density, dx, dy, dw, dh);
    if (far) this.imageSmoothingQuality = quality!;
    if (average) this.imageSmoothingEnabled = smooth;
  };
  context.drawImage = draw as unknown as CanvasRenderingContext2D['drawImage'];
}
export function removeCanvasDetail(context: CanvasRenderingContext2D): void {
  const state = states.get(context);
  if (state === undefined) return;
  const { replaced } = state;
  state.scale = 1; state.always = false; state.missing = undefined; state.replaced = undefined;
  if (replaced === null) delete (context as { drawImage?: unknown }).drawImage;
  else if (replaced !== undefined) context.drawImage = replaced as unknown as CanvasRenderingContext2D['drawImage'];
}

/** Copies one frame, at its full detail, to the native rectangle `x, y` of a canvas that is `density` times as dense. */
export function copyArt(context: CanvasRenderingContext2D, source: { readonly image: CanvasImageSource; readonly x: number; readonly y: number },
  art: WorldArt | null, width: number, height: number, x: number, y: number, density: number, left = 0, top = 0): void {
  if (art === null) context.drawImage(source.image, source.x + left, source.y + top, width, height, x * density, y * density, width * density, height * density);
  else context.drawImage(art.image, (source.x + left) * art.density, (source.y + top - art.y) * art.density, width * art.density, height * art.density,
    x * density, y * density, width * density, height * density);
}
export function denseCanvas(canvas: HTMLCanvasElement, density: number): void { if (density > 1) markCanvasDensity(canvas, density); }
/** Draws a rectangle, in native pixels, of a picture that holds `density` pixels for each. Told so, a world pass draws it at once; for one that
 * looks as if it had no finer copy it reads the transform of the canvas back, which costs more than the drawing. */
export function drawDense(context: CanvasRenderingContext2D, image: CanvasImageSource, density: number, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void {
  if ((states.get(context)?.scale ?? 1) > 1) {
    if (canvasDensity(image) !== density) markCanvasDensity(image, density);
    context.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);
  } else context.drawImage(image, sx * density, sy * density, sw * density, sh * density, dx, dy, dw, dh);
}
