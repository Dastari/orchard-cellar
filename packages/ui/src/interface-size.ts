/** How large the interface is drawn. There are two saved sizes: one for the HUD and the windows of the game, one for
 * the camp. A size counts CSS pixels to a logical pixel of the kit, so it means the same on every display; each surface
 * takes the nearest step that is sharp there and fits the window. Nothing saved, or `null`, is Auto. */
export type InterfaceSize = number | null;
export const INTERFACE_SIZE_KEY = 'orchard.interface.size', CAMP_SIZE_KEY = 'orchard.camp.size';

export const UI_SCALE_LEVELS = [1, 2, 3] as const;
export type UiScale = typeof UI_SCALE_LEVELS[number];
export const DEFAULT_UI_SCALE: UiScale = 2;
/** Minimum logical HUD canvas retained at every UI scale. The height prevents phone-landscape HUD stacks from
 * selecting 2x and overlapping. */
export const MIN_UI_LOGICAL_WIDTH = 323;
export const MIN_UI_LOGICAL_HEIGHT = 270;
/** A larger size chosen on a touch screen keeps a little more: with less, windows that are shown twice as large there
 * would become smaller instead. */
const MIN_TOUCH_LOGICAL_HEIGHT = 300;

/** The size Auto takes. */
export function fittedUiScale(desired: UiScale, canvasWidth: number, canvasHeight: number): UiScale {
  const widthLimit = Math.max(1, Math.floor(canvasWidth / MIN_UI_LOGICAL_WIDTH));
  const heightLimit = Math.max(1, Math.floor(canvasHeight / MIN_UI_LOGICAL_HEIGHT));
  const limit = Math.min(desired, widthLimit, heightLimit);
  return UI_SCALE_LEVELS.findLast((scale) => scale <= limit) ?? 1;
}

/** A window in CSS pixels. */
export interface InterfaceView { readonly width: number; readonly height: number; readonly dpr: number; readonly touch?: boolean }
/** Screen pixels to a logical pixel at which both art and letters fall on whole screen pixels, each with the smallest
 * CSS size at which its letters can still be read. Half a logical pixel is whole at the even ones; at 3 letters take two
 * screen pixels. At 5 and 7 neither letters nor art come out whole. */
const SHARP: readonly (readonly [pixels: number, least: number])[] = [[1, .8], [2, 4 / 3], [3, 1], [4, 4 / 3], [6, 4 / 3], [8, 4 / 3], [12, 4 / 3]];
const NEAR = .005;
/** Auto waits for a small margin of extra room before stepping up to the next even size, and steps back down only once
 * that size no longer fits — preventing flicker while a window edge is dragged across a threshold. */
const AUTO_STEP_UP_MARGIN = 1.05;

function maxFittingScale({ width, height, touch = false }: InterfaceView): number {
  return Math.min(width / MIN_UI_LOGICAL_WIDTH, height / (touch ? MIN_TOUCH_LOGICAL_HEIGHT : MIN_UI_LOGICAL_HEIGHT));
}
function largestFittingScale(view: InterfaceView): number {
  const most = maxFittingScale(view);
  return most > 0 ? Math.min(DEFAULT_UI_SCALE, most) * (1 - 1e-9) : 1;
}
/** Every size from `SHARP` that draws evenly on this display and fits the window, smallest first. */
export function sharpInterfaceSizes(view: InterfaceView): readonly number[] {
  const { dpr, touch = false } = view, most = maxFittingScale(view);
  return SHARP.map(([pixels, least]) => ({ size: pixels / dpr, least }))
    .filter(({ size, least }) => size >= Math.max(least, touch ? 1 : 0) - NEAR && size <= most)
    .map(({ size }) => size);
}
/** Every size to choose from in this window, smallest first. None on a screen where no two of them fit: Auto is all there is. */
export function interfaceSizes(view: InterfaceView): readonly number[] {
  const all = sharpInterfaceSizes(view);
  return all.length > 1 ? all : [];
}
/** The place in `sizes` of the one that looks most like `size`. */
export function nearestSize(sizes: readonly number[], size: number): number {
  const far = (value: number): number => Math.abs(Math.log(value / size));
  return sizes.reduce((best, value, index) => best < 0 || far(value) < far(sizes[best]!) - 1e-9 ? index : best, -1);
}
/** Where `size` lies on a slider over these sizes: their number, and a part of the way between two for an Auto that is none of them. */
export function sizePlace(sizes: readonly number[], size: number): number {
  const over = sizes.findIndex(value => value >= size - NEAR);
  if (over <= 0) return over < 0 ? Math.max(0, sizes.length - 1) : 0;
  const low = sizes[over - 1]!, high = sizes[over]!;
  return size >= high - NEAR ? over : over - 1 + Math.log(size / low) / Math.log(high / low);
}
/** CSS pixels to a logical pixel in this window. Auto picks the nearest size from `SHARP` that draws evenly on this
 * display and still fits, or the largest scale that fits when none in `SHARP` does. Passing `previous` keeps Auto from
 * flickering between two even sizes while a window is being resized. */
export function interfaceScale(size: InterfaceSize, view: InterfaceView, previous?: number): number {
  const sharp = sharpInterfaceSizes(view);
  if (sharp.length === 0) return largestFittingScale(view);
  if (size !== null) return sharp[nearestSize(sharp, size)]!;
  const wanted = sharp[nearestSize(sharp, DEFAULT_UI_SCALE)]!;
  if (previous !== undefined) {
    const held = sharp.find(value => Math.abs(value - previous) < NEAR);
    if (held !== undefined && wanted > held + NEAR) {
      const most = maxFittingScale(view);
      const ready = sharp.findLast(value => value <= wanted + NEAR && most >= value * AUTO_STEP_UP_MARGIN);
      return ready !== undefined && ready > held + NEAR ? ready : held;
    }
  }
  return wanted;
}
/** Tracks the last Auto size for a surface so resizing across a step boundary never flickers between two even sizes. */
export function createAutoInterfaceScale(): (size: InterfaceSize, view: InterfaceView) => number {
  let lastAuto: number | undefined;
  return (size, view) => {
    if (size !== null) { lastAuto = undefined; return interfaceScale(size, view); }
    lastAuto = interfaceScale(null, view, lastAuto);
    return lastAuto;
  };
}
/** The next smaller or larger size, or the same one at the end. */
export function steppedInterfaceSize(size: InterfaceSize, view: InterfaceView, direction: -1 | 1, previous?: number): InterfaceSize {
  const now = interfaceScale(size, view, previous), sizes = interfaceSizes(view);
  return (direction > 0 ? sizes.find(value => value > now + NEAR) : sizes.findLast(value => value < now - NEAR)) ?? size;
}
/** 100 is the ordinary size, two CSS pixels to a logical one. */
export const interfacePercent = (scale: number): number => Math.round(scale * 50);

/** What a settings page shows. */
export interface InterfaceSizeModel { readonly auto: boolean; readonly now: number; readonly sizes: readonly number[] }
export const interfaceSizeModel = (view: InterfaceView, size = readInterfaceSize(), previous?: number): InterfaceSizeModel =>
  ({ auto: size === null, now: interfaceScale(size, view, previous), sizes: interfaceSizes(view) });

interface StorageAccess { getItem(key: string): string | null; setItem(key: string, value: string): void }
const local = (): StorageAccess | undefined => typeof localStorage === 'undefined' ? undefined : localStorage;
/** Anything that is not a sensible size is Auto. */
function parsed(saved: string | null | undefined): InterfaceSize {
  const size = Number(saved ?? NaN);
  return Number.isFinite(size) && size >= .5 && size <= 12 ? size : null;
}
function savedSize(key: string) {
  const listeners = new Set<() => void>();
  let choice: InterfaceSize | undefined;
  return {
    /** Asked for every picture, so storage is read once. */
    read(this: void, storage?: StorageAccess): InterfaceSize {
      if (storage === undefined && choice !== undefined) return choice;
      let saved: InterfaceSize = null;
      try { saved = parsed((storage ?? local())?.getItem(key)); } catch { /* Without storage the size still holds until the page closes. */ }
      if (storage === undefined) choice = saved;
      return saved;
    },
    change(this: void, size: InterfaceSize, storage?: StorageAccess): void {
      const next = size === null ? null : parsed(String(size)), before = choice;
      choice = next;
      try { (storage ?? local())?.setItem(key, next === null ? 'auto' : String(next)); } catch { /* as above */ }
      if (next !== before) for (const listener of [...listeners]) listener();
    },
    /** Surfaces that do not draw every picture lay themselves out again. Answers how to stop. */
    on(this: void, listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
/** The size of the HUD and the windows, and of the camp's cards while they lie over the world. */
export const { read: readInterfaceSize, change: changeInterfaceSize, on: onInterfaceSize } = savedSize(INTERFACE_SIZE_KEY);
/** The size of the camp: its screens, and the account form in its card. */
export const { read: readCampSize, change: changeCampSize, on: onCampSize } = savedSize(CAMP_SIZE_KEY);
