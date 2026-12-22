/**
 * Detail art: the same atlas page drawn at 2 or 4 times the pixels (wiki: Decisions/ART-D1 Faithful Art Revamp).
 *
 * Every coordinate in the game stays in native pixels. A page image may have denser copies with exactly the same
 * layout; `drawArt` picks the copy that suits the size on screen and scales the source rectangle to match. An image
 * without a denser copy, or one whose copy has not arrived yet, draws as it always did.
 */
export type ArtDensity = 2 | 4;
/** Some whole rows of a page, redrawn: native rows `y` to `y + height`. */
export interface ArtDetailBand { readonly y: number; readonly height: number; readonly load: () => Promise<CanvasImageSource> }
export type ArtDetailSource = Readonly<Partial<Record<ArtDensity, readonly ArtDetailBand[]>>>;

interface ArtLevel extends ArtDetailBand { readonly density: ArtDensity; image?: CanvasImageSource; loading?: Promise<CanvasImageSource> }
const details = new WeakMap<object, readonly ArtLevel[]>();
const listeners = new Set<() => void>();
let version = 0;

/** Grows by one whenever a detail image becomes drawable. Caches of painted art add it to their key. */
export function artDetailVersion(): number { return version; }
/** Called after a detail image becomes drawable, so a retained surface can repaint. */
export function onArtDetailReady(listener: () => void): () => void {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
/** Tells every retained surface that better art can be drawn now: a detail image, or a sheet of the wardrobe. */
export function announceArt(): void {
  version += 1;
  for (const listener of listeners) listener();
}
/** Ties denser copies to a page image. A band is fetched when it is first drawn large enough to show. */
export function registerArtDetail(image: CanvasImageSource, source: ArtDetailSource): void {
  if (details.has(image as object)) return;
  const levels = ([2, 4] as const).flatMap(density => (source[density] ?? []).map(band => ({ ...band, density })));
  if (levels.length > 0) details.set(image as object, levels);
}
function request(level: ArtLevel): Promise<CanvasImageSource> {
  if (level.loading !== undefined) return level.loading;
  const loading = level.loading = level.load();
  loading.then(image => {
    level.image = image; announceArt();
  }, (error: unknown) => { console.warn('Detail art failed to load; keeping the native art', error); });
  return loading;
}

export interface ArtRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
/** Copies a rectangle, in the given image's own pixels, to an image of its own. */
export type ArtCrop = (image: CanvasImageSource, rect: ArtRect) => CanvasImageSource;
interface DerivedArt { readonly page: CanvasImageSource; readonly rect: ArtRect; readonly crop: ArtCrop }
const derived = new WeakMap<object, DerivedArt>();
/** Marks `image` as a copy of `rect` on `page`, so it draws with that page's detail, cut out the same way. */
export function deriveArtDetail(image: CanvasImageSource, page: CanvasImageSource, rect: ArtRect, crop: ArtCrop): void {
  derived.set(image as object, { page, rect, crop });
}
function levelsOf(image: CanvasImageSource): readonly ArtLevel[] | undefined {
  const own = details.get(image as object);
  if (own !== undefined) return own;
  const origin = derived.get(image as object);
  // The page's detail list can arrive after the copy was made, so this looks again until it is there.
  const page = origin === undefined ? undefined : details.get(origin.page as object);
  if (origin === undefined || page === undefined) return undefined;
  const { rect, crop } = origin;
  const levels = page.filter(level => rect.y >= level.y && rect.y + rect.height <= level.y + level.height)
    .map((level): ArtLevel => ({ y: 0, height: rect.height, density: level.density,
      load: async () => crop(await request(level), { x: rect.x * level.density, y: (rect.y - level.y) * level.density,
        width: rect.width * level.density, height: rect.height * level.density }) }));
  details.set(image as object, levels);
  return levels;
}

export interface ArtDensityChoice { readonly density: 1 | ArtDensity; readonly smooth: boolean }
/**
 * The density for a drawing scale (screen pixels per native pixel). An exact multiple keeps hard pixels. Between
 * steps a denser copy is averaged down, which keeps far more detail than uneven native pixels.
 */
export function chooseArtDensity(scale: number, available: readonly ArtDensity[]): ArtDensityChoice {
  const native = { density: 1, smooth: false } as const;
  if (!Number.isFinite(scale) || scale <= 1.001 || available.length === 0) return native;
  const ascending = [...available].sort((left, right) => left - right);
  const exact = ascending.filter(density => Math.abs(scale / density - Math.round(scale / density)) < .001 && scale / density > .999).at(-1);
  if (exact !== undefined) return { density: exact, smooth: false };
  const denser = ascending.find(density => density > scale);
  return denser === undefined ? { density: ascending.at(-1)!, smooth: false } : { density: denser, smooth: true };
}

/** The density for a surface painted once in native pixels and then shown through `context`: 2 where the page has
 * detail and the surface is enlarged, else 1. Such a surface is kept per density and per `artDetailVersion`. */
export function artSurfaceDensity(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, image: CanvasImageSource): 1 | ArtDensity {
  const levels = levelsOf(image);
  if (levels === undefined || levels.length === 0) return 1;
  const transform = context.getTransform();
  return Math.hypot(transform.a, transform.b) <= 1.001 ? 1 : 2;
}

/** `context.drawImage` with a source rectangle in native pixels, using the denser copy of the page when it helps. */
export function drawArt(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, image: CanvasImageSource,
  sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number,
): void {
  const levels = levelsOf(image)?.filter(level => sy >= level.y && sy + sh <= level.y + level.height);
  if (levels !== undefined && levels.length > 0 && sw > 0 && dw > 0) {
    const transform = context.getTransform();
    const scale = dw / sw * Math.hypot(transform.a, transform.b);
    const wanted = chooseArtDensity(scale, levels.map(level => level.density));
    if (wanted.density > 1) {
      void request(levels.find(level => level.density === wanted.density)!).catch(() => undefined);
      const ready = levels.filter(level => level.image !== undefined);
      const choice = chooseArtDensity(scale, ready.map(level => level.density));
      const detail = ready.find(level => level.density === choice.density);
      if (detail?.image !== undefined) {
        const { density } = detail, smoothing = context.imageSmoothingEnabled, quality = context.imageSmoothingQuality;
        context.imageSmoothingEnabled = choice.smooth;
        if (choice.smooth) context.imageSmoothingQuality = 'high';
        context.drawImage(detail.image, sx * density, (sy - detail.y) * density, sw * density, sh * density, dx, dy, dw, dh);
        context.imageSmoothingEnabled = smoothing;
        if (choice.smooth) context.imageSmoothingQuality = quality;
        return;
      }
    }
  }
  context.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);
}
