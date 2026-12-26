import type { AssetFrameSource } from '@orchard/ui';
import type { GroundSpriteBasis } from './ground-light-source.js';
import { canvasRevision } from './webgl/hooks.js';
import { copyArt, denseCanvas, type WorldArt } from './world-detail.js';

/**
 * High ground, cliffs and flat things on the ground with their light on them, kept from one frame to the next. Lighting such a strip takes a canvas of its own,
 * and a browser is slow at going back and forth between that canvas and the picture on the screen: a coast with 264 strips took 23 ms a frame, whatever their size.
 * So a strip that stands still is lit once, together with all others, on a shared sheet, and lit again only when the light under it changes.
 *
 * What is new, what moves and what somebody's shadow lies on is lit by the caller as before, so the picture is always that of this moment.
 */

/** Sides of a sheet in its own pixels. A coast at the largest window needs less than one. */
export const LIT_SHEET = { width: 1024, height: 768 } as const;
const SHEETS = 6;
/** Frames without use before a sheet goes. */
const IDLE = 300;
/** From this many strips on, all of a sheet is lit again: two copies of the sheet cost less than two for every strip. */
const MANY = 24;

/** The light on one height, in steps of `step` world pixels. */
export interface LitPlane {
  readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly step: number;
  readonly raster: { readonly pixels: Uint8ClampedArray; readonly revision: number };
}
/** The moving shadows of a height. */
export interface LitStamp { readonly empty?: boolean; readonly anchorX: number; readonly anchorY: number; readonly offsetX: number; readonly offsetY: number; readonly width: number; readonly height: number }
export interface LitScene {
  plane(level: number): LitPlane;
  surface(level: number, plane: never): CanvasImageSource;
  stamps(level: number): readonly LitStamp[];
}

interface Strip {
  readonly source: AssetFrameSource; readonly x: number; readonly y: number; readonly level: number; readonly basis: GroundSpriteBasis | undefined; readonly density: number;
  /** The rectangle of the world it covers. */
  readonly left: number; readonly top: number; readonly right: number; readonly bottom: number;
  art: WorldArt | null;
  /** Seen in this frame last, and first in this row of frames. */
  used: number; since: number;
  sheet: Sheet | null; slotX: number; slotY: number;
  /** The picture that was copied, and the light that lies on it. */
  revision: number; artImage: CanvasImageSource | null; artY: number;
  light: Uint32Array | null; plane: LitPlane['raster'] | null; planeRevision: number; planeLeft: number; planeTop: number;
  /** The frame in which its light was last known to be right. */
  checked: number;
}
interface Sheet {
  readonly density: number;
  /** The strips without light, and with it. */
  readonly plain: HTMLCanvasElement; readonly lit: HTMLCanvasElement; readonly result: { readonly image: HTMLCanvasElement };
  readonly strips: Set<Strip>;
  x: number; y: number; row: number; used: number;
}

const context2d = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('world_ground_surface_unavailable');
  return context;
};
/** NaN for a canvas that may be painted again without saying so. */
const revisionOf = (image: CanvasImageSource): number => 'getContext' in image ? canvasRevision(image) : 0;
/** A picture that was given back since it was seen has no size any more, and a browser refuses to draw it. */
const gone = (image: CanvasImageSource | undefined): boolean => image === undefined || Number((image as HTMLCanvasElement).width) === 0;
const words = new WeakMap<Uint8ClampedArray, Uint32Array>();
function texels(pixels: Uint8ClampedArray): Uint32Array {
  let view = words.get(pixels);
  if (view === undefined) words.set(pixels, view = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.byteLength / 4));
  return view;
}

export class LitGround {
  /** Off: every strip is lit anew for every draw, as an earlier version did. For comparing. */
  enabled = true;
  /** Strips that were lit on a sheet, and strips drawn from one. */
  builds = 0; reuses = 0;
  #frame = 0;
  #ready = false;
  #strips = new Map<CanvasImageSource, Map<string, Strip>>();
  readonly #sheets: Sheet[] = [];

  get bytes(): number { return this.#sheets.reduce((sum, { plain }) => sum + plain.width * plain.height * 8, 0); }
  begin(): void { this.#frame += 1; this.#ready = false; }
  reset(): void {
    for (const sheet of this.#sheets) this.#release(sheet);
    this.#sheets.length = 0; this.#strips.clear(); this.#ready = false;
  }

  /** The lit strip, or null when the caller has to light it for this draw. */
  source(scene: LitScene, source: AssetFrameSource, x: number, y: number, level: number, basis: GroundSpriteBasis | undefined, art: WorldArt | null): AssetFrameSource | null {
    if (!this.enabled) return null;
    // Only now, so that everything that paints the ground itself has been at work.
    if (!this.#ready) { this.#ready = true; this.#prepare(scene); }
    const revision = revisionOf(source.image), density = art?.density ?? 1;
    if (Number.isNaN(revision) || (art !== null && Number.isNaN(revisionOf(art.image)))) return null;
    let own = this.#strips.get(source.image);
    if (own === undefined) this.#strips.set(source.image, own = new Map());
    const key = `${source.x},${source.y},${source.width},${source.height},${x},${y},${level},${density}${basis === undefined ? '' : `,${basis.a},${basis.b},${basis.c},${basis.d}`}`;
    let strip = own.get(key);
    if (strip === undefined) own.set(key, strip = newStrip(source, x, y, level, basis, density, this.#frame));
    if (strip.used < this.#frame - 1) strip.since = this.#frame;
    strip.used = this.#frame; strip.art = art;
    const { sheet } = strip;
    if (sheet === null || strip.checked !== this.#frame || strip.revision !== revision || strip.artImage !== (art?.image ?? null) || strip.artY !== (art?.y ?? 0) || shaded(strip, scene.stamps(level))) return null;
    sheet.used = this.#frame; this.reuses += 1;
    return { image: sheet.result.image, x: strip.slotX / density, y: strip.slotY / density, width: source.width, height: source.height };
  }

  /** Lights what the frame before showed, as far as the light on it is another one now. */
  #prepare(scene: LitScene): void {
    const now = this.#frame, work = new Map<Sheet, Strip[]>();
    for (const [image, own] of this.#strips) {
      const revision = revisionOf(image);
      for (const [key, strip] of own) {
        if (strip.used < now - 1) {
          // What moves has a new place in every frame. What only left the picture may come back.
          if (strip.sheet === null) own.delete(key);
          continue;
        }
        // Seen twice at one place: it stands still.
        if (strip.sheet === null && (strip.since === strip.used || !this.#place(strip))) continue;
        const light = this.#light(strip, scene.plane(strip.level)), copied = strip.revision === revision && strip.artImage === (strip.art?.image ?? null) && strip.artY === (strip.art?.y ?? 0);
        if (light === 'outside' || Number.isNaN(revision)) continue;
        strip.checked = now;
        if (light === 'same' && copied) continue;
        if (!copied) {
          // copyArt uses the selected band even if its image was evicted since the previous frame.
          if (gone(strip.art === null ? strip.source.image : strip.art.image)) { forget(strip); continue; }
          this.#copy(strip); strip.revision = revision; strip.artImage = strip.art?.image ?? null; strip.artY = strip.art?.y ?? 0;
        }
        const list = work.get(strip.sheet!);
        if (list === undefined) work.set(strip.sheet!, [strip]); else list.push(strip);
      }
      if (own.size === 0) this.#strips.delete(image);
    }
    for (const [sheet, strips] of work) this.#paint(sheet, strips, scene);
    for (let i = this.#sheets.length - 1; i >= 0; i -= 1) if (this.#sheets[i]!.used < now - IDLE) this.#drop(this.#sheets[i]!);
  }

  /** Whether the light that the strip takes in is the one it was painted with. The picture of the light is stretched smoothly, so a strip also takes in the points beside it. */
  #light(strip: Strip, plane: LitPlane): 'same' | 'new' | 'outside' {
    const { raster, left, top, step, width, height } = plane;
    if (strip.light !== null && strip.plane === raster && strip.planeRevision === raster.revision && strip.planeLeft === left && strip.planeTop === top) return 'same';
    const x0 = Math.floor((strip.left - left) / step - .5) - 1, y0 = Math.floor((strip.top - top) / step - .5) - 1, x1 = Math.ceil((strip.right - left) / step + .5) + 1, y1 = Math.ceil((strip.bottom - top) / step + .5) + 1;
    if (x0 < 0 || y0 < 0 || x1 > width || y1 > height) return 'outside';
    const from = texels(raster.pixels), count = (x1 - x0) * (y1 - y0);
    let known = strip.light, same = known !== null && known.length === count;
    if (known === null || !same) known = strip.light = new Uint32Array(count);
    for (let y = y0, at = 0; y < y1; y += 1) for (let i = y * width + x0, end = i + x1 - x0; i < end; i += 1, at += 1) if (known[at] !== from[i]) { same = false; known[at] = from[i]!; }
    strip.plane = raster; strip.planeRevision = raster.revision; strip.planeLeft = left; strip.planeTop = top;
    return same ? 'same' : 'new';
  }

  #copy(strip: Strip): void {
    const { source, art, density, slotX, slotY } = strip, context = context2d(strip.sheet!.plain), width = source.width * density, height = source.height * density;
    context.imageSmoothingEnabled = false;
    context.clearRect(slotX, slotY, width, height);
    copyArt(context, source, art, source.width, source.height, slotX / density, slotY / density, density);
  }

  #paint(sheet: Sheet, changed: readonly Strip[], scene: LitScene): void {
    const context = context2d(sheet.lit), { plain, lit } = sheet, all = changed.length >= MANY;
    // A strip that was not looked at just now gets no light here, and is looked at again before anybody sees it.
    if (all) for (const strip of sheet.strips) if (strip.checked !== this.#frame) forget(strip);
    const strips = all ? [...sheet.strips].filter(({ checked }) => checked === this.#frame) : changed;
    this.builds += changed.length;
    const clipped = (strip: Strip, paint: () => void): void => {
      context.save();
      try { context.beginPath(); context.rect(strip.slotX, strip.slotY, strip.source.width * strip.density, strip.source.height * strip.density); context.clip(); paint(); } finally { context.restore(); }
    };
    const multiply = (strip: Strip): void => {
      const { basis, density, slotX, slotY, x, y } = strip, plane = scene.plane(strip.level);
      context.globalCompositeOperation = 'multiply'; context.imageSmoothingEnabled = true;
      if (basis === undefined) context.setTransform(density, 0, 0, density, slotX, slotY);
      else {
        const determinant = basis.a * basis.d - basis.b * basis.c;
        context.setTransform(basis.d / determinant * density, -basis.b / determinant * density, -basis.c / determinant * density, basis.a / determinant * density, slotX, slotY);
      }
      context.drawImage(scene.surface(strip.level, plane as never), plane.left - x, plane.top - y, plane.width * plane.step, plane.height * plane.step);
    };
    context.setTransform(1, 0, 0, 1, 0, 0); context.globalCompositeOperation = 'source-over'; context.imageSmoothingEnabled = false;
    if (all) {
      context.clearRect(0, 0, lit.width, lit.height);
      context.fillStyle = '#000'; context.fillRect(0, 0, lit.width, lit.height);
      context.drawImage(plain, 0, 0);
      for (const strip of strips) clipped(strip, () => multiply(strip));
      context.globalCompositeOperation = 'destination-in'; context.drawImage(plain, 0, 0); context.globalCompositeOperation = 'source-over';
    } else for (const strip of strips) clipped(strip, () => {
      const { slotX, slotY, density } = strip, width = strip.source.width * density, height = strip.source.height * density;
      context.clearRect(slotX, slotY, width, height);
      context.fillStyle = '#000'; context.fillRect(slotX, slotY, width, height);
      context.drawImage(plain, slotX, slotY, width, height, slotX, slotY, width, height);
      multiply(strip);
      context.setTransform(1, 0, 0, 1, 0, 0); context.globalCompositeOperation = 'destination-in'; context.imageSmoothingEnabled = false;
      context.drawImage(plain, slotX, slotY, width, height, slotX, slotY, width, height);
    });
    // What glows by itself keeps its own colours.
    for (const { source: { emissiveSpans }, slotX, slotY, density } of strips) for (let i = 0; i < (emissiveSpans?.length ?? 0); i += 3) {
      const x = slotX + emissiveSpans![i + 1]! * density, y = slotY + emissiveSpans![i]! * density, width = emissiveSpans![i + 2]! * density;
      context.clearRect(x, y, width, density); context.drawImage(plain, x, y, width, density, x, y, width, density);
    }
  }

  #place(strip: Strip): boolean {
    const { density } = strip, width = strip.source.width * density, height = strip.source.height * density;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width > LIT_SHEET.width || height > LIT_SHEET.height / 3) return false;
    let sheet = this.#sheets.find((one) => one.density === density && fit(one, strip, width, height));
    if (sheet === undefined) {
      if (this.#sheets.length >= SHEETS) {
        // The one not looked at for the longest time; one in use now stays, and the strip is lit as it is drawn.
        const oldest = this.#sheets.reduce((a, b) => b.used < a.used ? b : a);
        if (oldest.used >= this.#frame - 1) return false;
        this.#drop(oldest);
      }
      const canvas = (): HTMLCanvasElement => { const made = document.createElement('canvas'); made.width = LIT_SHEET.width; made.height = LIT_SHEET.height; return made; };
      const lit = canvas();
      denseCanvas(lit, density);
      sheet = { density, plain: canvas(), lit, result: { image: lit }, strips: new Set(), x: 0, y: 0, row: 0, used: this.#frame };
      this.#sheets.push(sheet); fit(sheet, strip, width, height);
    }
    strip.sheet = sheet; sheet.strips.add(strip); forget(strip); strip.revision = Number.NaN;
    return true;
  }
  #drop(sheet: Sheet): void {
    this.#release(sheet); this.#sheets.splice(this.#sheets.indexOf(sheet), 1);
    for (const strip of sheet.strips) { strip.sheet = null; strip.light = null; strip.plane = null; }
  }
  #release({ plain, lit }: Sheet): void { plain.width = plain.height = lit.width = lit.height = 0; }
}

function forget(strip: Strip): void { strip.light = null; strip.plane = null; strip.checked = -1; }

function fit(sheet: Sheet, strip: Strip, width: number, height: number): boolean {
  let { x, y, row } = sheet;
  if (x + width > LIT_SHEET.width) { x = 0; y += row; row = 0; }
  if (y + height > LIT_SHEET.height) return false;
  strip.slotX = x; strip.slotY = y;
  sheet.x = x + width; sheet.y = y; sheet.row = Math.max(row, height);
  return true;
}

function newStrip(source: AssetFrameSource, x: number, y: number, level: number, basis: GroundSpriteBasis | undefined, density: number, frame: number): Strip {
  const { width, height } = source, a = basis?.a ?? 1, b = basis?.b ?? 0, c = basis?.c ?? 0, d = basis?.d ?? 1;
  return { source: { ...source }, x, y, level, basis, density,
    left: x + Math.min(0, a * width) + Math.min(0, c * height), right: x + Math.max(0, a * width) + Math.max(0, c * height),
    top: y + Math.min(0, b * width) + Math.min(0, d * height), bottom: y + Math.max(0, b * width) + Math.max(0, d * height),
    art: null, used: frame, since: frame, sheet: null, slotX: 0, slotY: 0, revision: Number.NaN, artImage: null, artY: 0, light: null, plane: null, planeRevision: -1, planeLeft: 0, planeTop: 0, checked: -1 };
}

/** Somebody's shadow touches the strip. */
function shaded({ left, top, right, bottom }: Strip, stamps: readonly LitStamp[]): boolean {
  for (const stamp of stamps) {
    if (stamp.empty === true) continue;
    // Rounded to the pixels of the strip, as the light painter does.
    const stampX = Math.round(stamp.anchorX) + stamp.offsetX, stampY = Math.round(stamp.anchorY) + stamp.offsetY;
    if (stampX < right && stampY < bottom && stampX + stamp.width > left && stampY + stamp.height > top) return true;
  }
  return false;
}
