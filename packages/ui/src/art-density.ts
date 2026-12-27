/**
 * Detail art: the same atlas page drawn at 2 or 4 times the pixels (wiki: Decisions/ART-D1 Faithful Art Revamp).
 *
 * Every coordinate in the game stays in native pixels. A page image may have denser copies with exactly the same
 * layout; `drawArt` (interface) and `worldArt` (world pass) pick the copy that suits the size on screen. An image
 * without a denser copy, or one whose copy has not arrived yet, draws as it always did.
 */
import { handOverArt } from './art-handover.js';
import { onWholePixels } from './device-pixels.js';

export type ArtDensity = 2 | 4;
/** Some whole rows of a page, redrawn: native rows `y` to `y + height`. */
export interface ArtDetailBand {
  readonly y: number; readonly height: number; readonly load: () => Promise<CanvasImageSource>;
  /** Two pages with the same band (the normal page and the one without baked shadows) load it once. */
  readonly key?: string;
  /** Decoded size, for the world's memory limit. */
  readonly bytes?: number;
  /** Positions, in this list, of the bands that hold other frames of the same assets. */
  readonly peers?: readonly number[];
}
export type ArtDetailSource = Readonly<Partial<Record<ArtDensity, readonly ArtDetailBand[]>>>;

/** One downloaded band. `held` bands were drawn by the interface, which repaints rarely, so they are never dropped. */
interface BandArt {
  readonly load: () => Promise<CanvasImageSource>; readonly bytes: number;
  image: CanvasImageSource | undefined; loading: Promise<CanvasImageSource> | undefined;
  used: number; held: boolean; retryAt: number;
}
class ArtLevel implements WorldArt {
  peers: readonly ArtLevel[] = [];
  constructor(readonly density: ArtDensity, readonly y: number, readonly height: number, readonly band: BandArt) {}
  get image(): CanvasImageSource { return this.band.image!; }
}
const details = new WeakMap<object, readonly ArtLevel[]>();
/** Pages whose detail list is still on its way. */
const expected = new WeakSet<object>();
const shared = new Map<string, WeakRef<BandArt>>();
const listeners = new Set<() => void>();
let version = 0, worldVersion = 0;
const worldListeners = new Set<() => void>();
function worldArtChanged(): void {
  worldVersion += 1;
  for (const listener of worldListeners) listener();
}

/** Grows by one whenever a detail image the interface asked for becomes drawable. Caches of painted art add it to their key. */
export function artDetailVersion(): number { return version; }
/** Called after such an image becomes drawable, so a retained surface can repaint. */
export function onArtDetailReady(listener: () => void): () => void {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
/** Tells every retained surface that better art can be drawn now: a detail image, or a sheet of the wardrobe. */
export function announceArt(): void {
  version += 1;
  for (const listener of listeners) listener();
}
function bandArt(band: ArtDetailBand): BandArt {
  const known = band.key === undefined ? undefined : shared.get(band.key)?.deref();
  if (known !== undefined) return known;
  const art: BandArt = { load: band.load, bytes: band.bytes ?? 0, image: undefined, loading: undefined, used: 0, held: false, retryAt: 0 };
  if (band.key !== undefined) shared.set(band.key, new WeakRef(art));
  return art;
}
/** Ties denser copies to a page image. A band is fetched when it is first drawn large enough to show. */
export function registerArtDetail(image: CanvasImageSource, source: ArtDetailSource): void {
  const awaited = expected.delete(image as object);
  if (details.has(image as object)) { if (awaited) worldArtChanged(); return; }
  const levels = ([2, 4] as const).flatMap(density => {
    const bands = source[density] ?? [], made = bands.map(band => new ArtLevel(density, band.y, band.height, bandArt(band)));
    made.forEach((level, index) => { level.peers = (bands[index]!.peers ?? []).map(peer => made[peer]!); });
    return made;
  });
  if (levels.length > 0) details.set(image as object, levels);
  if (awaited) worldArtChanged();
}
/** Says that a detail list may follow, so the world does not settle on the native art too early. */
export function expectArtDetail(image: CanvasImageSource): void { if (!details.has(image as object)) expected.add(image as object); }

function request({ band }: ArtLevel): Promise<CanvasImageSource> {
  if (band.loading !== undefined) return band.loading;
  const loading = band.loading = band.load();
  loading.then(image => {
    const ready = (): void => {
      if (band.loading !== loading) return;
      band.image = image; worldArtChanged();
      // The world repaints every frame; only the interface has surfaces to refresh.
      if (band.held) announceArt();
    };
    if (band.held) ready(); else handOverArt(image, ready);
  }, (error: unknown) => { console.warn('Detail art failed to load; keeping the native art', error); });
  return loading;
}

export interface ArtRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
/** Copies a rectangle, in the given image's own pixels, to an image of its own. */
export type ArtCrop = (image: CanvasImageSource, rect: ArtRect) => CanvasImageSource;
interface DerivedArt { readonly page: CanvasImageSource; readonly rect: ArtRect; readonly crop: ArtCrop; readonly size: { readonly width: number; readonly height: number } }
const derived = new WeakMap<object, DerivedArt>();
/** Marks `image` as a copy of `rect` on `page`, so it draws with that page's detail, cut out the same way. A copy that
 * was given another shape says its own native `size`. */
export function deriveArtDetail(image: CanvasImageSource, page: CanvasImageSource, rect: ArtRect, crop: ArtCrop, size: DerivedArt['size'] = rect): void {
  derived.set(image as object, { page, rect, crop, size });
}
function levelsOf(image: CanvasImageSource): readonly ArtLevel[] | undefined {
  const own = details.get(image as object);
  if (own !== undefined) return own;
  const origin = derived.get(image as object);
  // The page's detail list can arrive after the copy was made, so this looks again until it is there.
  const page = origin === undefined ? undefined : details.get(origin.page as object);
  if (origin === undefined || page === undefined) return undefined;
  const { rect, crop, size } = origin;
  const levels = page.filter(level => rect.y >= level.y && rect.y + rect.height <= level.y + level.height)
    .map(level => new ArtLevel(level.density, 0, size.height, bandArt({ y: 0, height: size.height,
      bytes: size.width * size.height * level.density * level.density * 4,
      load: async () => crop(await request(level), { x: rect.x * level.density, y: (rect.y - level.y) * level.density,
        width: rect.width * level.density, height: rect.height * level.density }) })));
  details.set(image as object, levels);
  return levels;
}

/** Asks for the 2x copy of a picture and says whether it is here, for pictures that should not differ in density side by side. */
export function artDetailReady(image: CanvasImageSource): boolean {
  const levels = levelsOf(image)?.filter(({ density }) => density === 2) ?? [];
  for (const level of levels) { hold(level.band); void request(level).catch(() => undefined); }
  return levels.every(({ band }) => band.image !== undefined);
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

const canvasDensities = new WeakMap<object, number>();
/** Marks a canvas that was painted with `density` times the pixels. Source rectangles on it stay in native pixels. */
export function markCanvasDensity(canvas: CanvasImageSource, density: number): void { canvasDensities.set(canvas as object, density); }
export function canvasDensity(image: CanvasImageSource): number { return canvasDensities.get(image as object) ?? 1; }

/** The density for a surface painted once in native pixels and then shown through `context`: 2 where the page has
 * detail and the surface is enlarged, else 1. Such a surface is kept per density and per `artDetailVersion`. */
export function artSurfaceDensity(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, image: CanvasImageSource): 1 | ArtDensity {
  const levels = levelsOf(image);
  if (levels === undefined || levels.length === 0) return 1;
  const transform = context.getTransform();
  return Math.hypot(transform.a, transform.b) <= 1.001 ? 1 : 2;
}

const cuts = new WeakMap<object, Map<string, CanvasImageSource>>();
const MOST_CUTS = 512;
/** One frame of a sheet as a picture of its own. Averaging a sheet down also reads what lies around the frame, up to
 * two pixels on graphics cards, and its neighbour would shine through at the edge. */
function cutOut(image: CanvasImageSource, x: number, y: number, width: number, height: number): CanvasImageSource | null {
  if (typeof document === 'undefined') return null;
  let known = cuts.get(image as object);
  if (known === undefined) cuts.set(image as object, known = new Map());
  const key = `${x}:${y}:${width}:${height}`, before = known.get(key);
  if (before !== undefined) return before;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const target = canvas.getContext('2d');
  if (target === null) return null;
  target.drawImage(image, x, y, width, height, 0, 0, width, height);
  if (known.size >= MOST_CUTS) known.clear();
  known.set(key, canvas);
  return canvas;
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
      const level = levels.find(candidate => candidate.density === wanted.density)!;
      hold(level.band); void request(level).catch(() => undefined);
      const ready = levels.filter(candidate => candidate.band.image !== undefined);
      const choice = chooseArtDensity(scale, ready.map(candidate => candidate.density));
      const detail = ready.find(candidate => candidate.density === choice.density);
      if (detail !== undefined) {
        const { density } = detail, smoothing = context.imageSmoothingEnabled, quality = context.imageSmoothingQuality;
        context.imageSmoothingEnabled = choice.smooth;
        if (choice.smooth) context.imageSmoothingQuality = 'high';
        const left = sx * density, top = (sy - detail.y) * density, wide = sw * density, high = sh * density;
        const alone = choice.smooth && onWholePixels(context) && Number.isInteger(wide) && Number.isInteger(high) ? cutOut(detail.image, left, top, wide, high) : null;
        if (alone !== null) context.drawImage(alone, 0, 0, wide, high, dx, dy, dw, dh);
        else context.drawImage(detail.image, left, top, wide, high, dx, dy, dw, dh);
        context.imageSmoothingEnabled = smoothing;
        if (choice.smooth) context.imageSmoothingQuality = quality;
        return;
      }
    }
  }
  const dense = canvasDensity(image);
  context.drawImage(image, sx * dense, sy * dense, sw * dense, sh * dense, dx, dy, dw, dh);
}

/* ---- The world pass ---- */

/** A denser copy that is ready to draw: `image` holds native rows from `y` down, at `density` times the pixels. */
export interface WorldArt { readonly image: CanvasImageSource; readonly density: number; readonly y: number }
const MIB = 1024 * 1024;
/** A band that was not drawn for this long may be dropped to make room. */
export const WORLD_ART_IDLE_MS = 4000;
const RETRY_MS = 30_000, REFUSAL_MS = 500;
/** Decoded detail the world may keep at once: less on a phone or a computer with little memory. */
export function defaultWorldArtBudget(host: { readonly deviceMemory?: number | undefined; readonly coarse: boolean }): number {
  return (host.coarse || (host.deviceMemory ?? 8) <= 4 ? 64 : 160) * MIB;
}
/** What this device says about itself, for `defaultWorldArtBudget`. */
export function artHost(): { readonly deviceMemory?: number | undefined; readonly coarse: boolean } {
  return { deviceMemory: typeof navigator === 'undefined' ? undefined : (navigator as { deviceMemory?: number }).deviceMemory,
    coarse: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches };
}
function hostBudget(): number { return defaultWorldArtBudget(artHost()); }
const worldBands = new Set<BandArt>();
const droppedListeners = new Set<(image: CanvasImageSource) => void>();
let worldBytes = 0, budget: number | undefined, clock = 0, refusedUntil = 0, refusals = 0, drops = 0;

/** Starts a world frame; the time decides which bands are out of use. */
export function beginWorldArtFrame(now: number): void { clock = now; }
/** Grows whenever `worldArt` may answer differently because something arrived. */
export function worldArtVersion(): number { return worldVersion; }
/** Called whenever that number grows, for a world picture that is not drawn again every frame (the map editor). */
export function onWorldArtChanged(listener: () => void): () => void {
  worldListeners.add(listener); return () => { worldListeners.delete(listener); };
}
export function setWorldArtBudget(bytes: number | undefined): void { budget = bytes; }
export function onWorldArtDropped(listener: (image: CanvasImageSource) => void): () => void {
  droppedListeners.add(listener); return () => { droppedListeners.delete(listener); };
}
export function worldArtDiagnostics() {
  let ready = 0;
  for (const band of worldBands) if (band.image !== undefined) ready += 1;
  return { bands: worldBands.size, ready, bytes: worldBytes, budget: budget ??= hostBudget(), drops, refusals };
}
function release(band: BandArt): void { if (worldBands.delete(band)) worldBytes -= band.bytes; }
function hold(band: BandArt): void { if (!band.held) { band.held = true; release(band); } }
/** Drops the bands that were unused for longest. False when everything in memory is in use. */
function makeRoom(bytes: number): boolean {
  budget ??= hostBudget();
  while (worldBytes + bytes > budget) {
    let oldest: BandArt | undefined;
    for (const band of worldBands) {
      if (band.image !== undefined && clock - band.used > WORLD_ART_IDLE_MS && (oldest === undefined || band.used < oldest.used)) oldest = band;
    }
    if (oldest === undefined) return false;
    const { image } = oldest;
    oldest.image = undefined; oldest.loading = undefined; release(oldest); drops += 1;
    for (const listener of droppedListeners) listener(image!);
  }
  return true;
}
/** True when the band can be drawn now; otherwise it is fetched, if there is room for it. */
function readyInWorld(level: ArtLevel): boolean {
  const { band } = level;
  band.used = clock;
  if (band.image !== undefined) return true;
  if (band.loading !== undefined || clock < refusedUntil) return false;
  if (!band.held) {
    if (!makeRoom(band.bytes)) { refusedUntil = clock + REFUSAL_MS; refusals += 1; return false; }
    worldBands.add(band); worldBytes += band.bytes;
  }
  request(level).catch(() => { band.loading = undefined; band.retryAt = clock + RETRY_MS; release(band); worldArtChanged(); });
  return false;
}
/**
 * The denser copy for native rows `sy` to `sy + sh`, drawn at `scale` screen pixels per native pixel. `null` when the
 * art has none, `'pending'` while it loads. An asset answers as a whole: its frames may lie in several bands, and it
 * stays native until all of them are here, so one tile set or animation never shows half of each drawing.
 */
export function worldArt(image: CanvasImageSource, sy: number, sh: number, scale: number): WorldArt | 'pending' | null {
  if (!(scale > 1.001)) return null;
  const levels = levelsOf(image);
  if (levels === undefined) {
    const origin = derived.get(image as object)?.page ?? image;
    return expected.has(origin as object) ? 'pending' : null;
  }
  // The largest copy that is not denser than the screen, or else the smallest: whole pixels stay whole.
  let chosen: ArtLevel | undefined;
  for (const level of levels) {
    if (sy < level.y || sy + sh > level.y + level.height) continue;
    if (chosen === undefined || (level.density <= scale + .001 ? level.density > chosen.density : level.density < chosen.density)) chosen = level;
  }
  if (chosen === undefined || chosen.band.retryAt > clock) return null;
  let ready = readyInWorld(chosen);
  for (const peer of chosen.peers) {
    if (peer.band.retryAt > clock) return null;
    if (!readyInWorld(peer)) ready = false;
  }
  return ready ? chosen : 'pending';
}
