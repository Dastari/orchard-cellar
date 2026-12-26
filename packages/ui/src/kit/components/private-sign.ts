import type { LoadedAsset } from '../../assets.js';
import { drawArt } from '../../art-density.js';
import { selectAtlasFrame } from '../../sprite.js';
import type { UiRect } from '../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { paintUiSkin, type UiKitArt } from './art.js';

/**
 * One mark for every place in which one should not be: an open palm. It stands on the board of a closed door, over the line on the floor, in the
 * prompt and on the sign, so that nobody has to know a colour to read it. Nothing of it moves or flashes.
 */
const PALM = ['.......###..........', '.......###.###......', '...###.###.###......', '...###.###.###.##...', '...###.###.###.###..', '...###.###.###.###..', '...###.###.###.###..',
  '...###.###.###.###..', '...###.###.###.###..', '...###.###.###.###..', '...###############..', '##.###############..', '###.##############..', '####.#############..', '.#################..',
  '.#################..', '..################..', '...##############...', '....############....', '.....##########.....', '.....##########.....'];
const INK = '#241a1e', LIGHT = '#f5e7c8', SHADE = '#c4a582', GOLD = '#f0c96a', CALM = '#b9c4d6', WELL = '#120e14', TROUGH = '#5a4a45', SAND = '#e8b75a';
type Pen = Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>;
const RUNS = (() => {
  const on = (row: number, column: number): boolean => PALM[row]?.[column] === '#', found: { readonly ink: string; readonly row: number; readonly column: number; readonly many: number }[] = [];
  for (let row = -1; row <= PALM.length; row += 1) for (let column = -1; column <= 20; column += 1) {
    const inkAt = (at: number): string | null => on(row, at) ? row > 16 || (!on(row, at + 1) && row > 9) ? SHADE : LIGHT : on(row, at + 1) || on(row, at - 1) || on(row + 1, at) || on(row - 1, at) ? INK : null;
    const ink = inkAt(column); if (ink === null) continue;
    const from = column; while (column < 20 && inkAt(column + 1) === ink) column += 1;
    found.push({ ink, row, column: from, many: column - from + 1 });
  }
  return found;
})();
/** The palm is ten wide and as high, in two dots to the pixel. `scale`: device dots for one of its pixels. */
export const PRIVATE_PALM = Object.freeze({ width: 10, height: 11 });
export function paintPrivatePalm(pen: Pen, x: number, y: number, scale = 1): void {
  const edge = (at: number): number => Math.round(at * scale) / 2;
  for (const { ink, row, column, many } of RUNS) { pen.fillStyle = ink; const left = x + edge(column), top = y + edge(row); pen.fillRect(left, top, x + edge(column + many) - left, y + edge(row + 1) - top); }
}
/** The board on a door that is closed: two cords, wood, the palm. `x`, `y`: its top left corner in device dots. */
export const PRIVATE_BOARD = Object.freeze({ width: 16, height: 20 });
export function paintPrivateBoard(pen: Pen, x: number, y: number, scale = 1): void {
  const box = (ink: string, left: number, top: number, width: number, height: number): void => { pen.fillStyle = ink; pen.fillRect(x + left * scale, y + top * scale, width * scale, height * scale); };
  box(INK, 7.5, 0, 1, 1); box(INK, 5.5, 1, 5, 1); box(INK, 4.5, 2, 1, 1.5); box(INK, 10.5, 2, 1, 1.5); box(INK, 3.5, 3, 1, 2); box(INK, 11.5, 3, 1, 2);
  box(INK, 0, 4.5, 16, 15); box('#58291f', .5, 5, 15, 14); box('#7a3f2c', 1, 5.5, 14, 13); box('#a05e3e', 1, 5.5, 14, .5);
  paintPrivatePalm(pen, x + 3.2 * scale, y + 6.8 * scale, scale);
}
/** The line on the floor of a way in, dashed, with the palm over its middle. Its ends are in device dots; it runs along the floor or down it. */
export function paintPrivateLine(pen: Pen, from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }, scale = 1, palm = true): void {
  const along = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y), length = (along ? Math.abs(to.x - from.x) : Math.abs(to.y - from.y)) / scale, left = Math.min(from.x, to.x), top = Math.min(from.y, to.y);
  const count = Math.max(1, Math.floor((length + 1) / 5)), first = (length - (count * 5 - 2)) / 2;
  const box = (ink: string, at: number, across: number, long: number, wide: number): void => { pen.fillStyle = ink; if (along) pen.fillRect(left + at * scale, from.y + across * scale, long * scale, wide * scale); else pen.fillRect(from.x + across * scale, top + at * scale, wide * scale, long * scale); };
  for (let dash = 0; dash < count; dash += 1) { const at = first + dash * 5; box(INK, at - .5, -1.5, 4, 3); box(LIGHT, at, -1, 3, 1.5); box(SHADE, at, .5, 3, .5); }
  if (!palm) return;
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  paintPrivatePalm(pen, middle.x - 5 * scale, along ? middle.y - 14 * scale : middle.y - 5.5 * scale, scale);
}

/** The sign while one is where one should not be. */
export interface UiPrivateSignModel {
  /** What the place is, "Private: the store room". */ readonly place: string;
  /** What about it: whether anybody has seen one, or that it is time to go. */ readonly says: string;
  /** The eye beside it, shut while nobody has seen one. */ readonly eye?: LoadedAsset;
  /** Somebody has: the frame is gold and the letters too, beside the open eye. */ readonly seen: boolean;
  /** The time to leave that is left, 1 to 0. */ readonly left?: number;
}
const SIGN = { most: 230, small: 24 } as const;
/** `small`: only the palm, the eye and the time, for a screen without room for words. */
export function uiPrivateSignSize({ place, says, eye, left }: UiPrivateSignModel, small = false): { readonly width: number; readonly height: number } {
  if (small) return { width: eye === undefined ? 26 : 46, height: SIGN.small + (left === undefined ? 0 : 4) };
  return { width: Math.min(SIGN.most, Math.max(measurePixelText(place), measurePixelText(says) + (eye === undefined ? 0 : 17)) + 38), height: left === undefined ? 36 : 41 };
}
export function paintUiPrivateSign(context: CanvasRenderingContext2D, art: UiKitArt, { x, y, width, height }: UiRect, { place, says, eye, seen, left }: UiPrivateSignModel, small = false): void {
  paintUiSkin(context, art.skin.frame, seen ? 'tooltip_dark.legendary' : 'tooltip_dark.neutral', { x, y, width, height });
  const frame = eye === undefined ? null : selectAtlasFrame(eye.metadata, 'base', 0), look = (atX: number, atY: number): void => { if (eye !== undefined && frame) drawArt(context, eye.image, frame.x, frame.y, frame.width, frame.height, atX, atY, 16, 16); };
  if (small) { paintPrivatePalm(context, x + 8, y + 7); look(x + 22, y + 4); } else {
    paintPrivatePalm(context, x + 10, y + 12); look(x + 26, y + 17);
    drawPixelText(context, art.pixel, fitPixelText(place, width - 36), x + 28, y + 8, { color: LIGHT });
    drawPixelText(context, art.pixel, fitPixelText(says, width - (eye === undefined ? 36 : 53)), x + (eye === undefined ? 28 : 45), y + 21, { color: seen ? GOLD : CALM });
  }
  if (left === undefined) return;
  const from = x + (small ? 7 : 28), wide = x + width - (small ? 7 : 10) - from, top = y + height - 8;
  context.fillStyle = WELL; context.fillRect(from, top, wide, 3); context.fillStyle = TROUGH; context.fillRect(from + .5, top + .5, wide - 1, 2);
  context.fillStyle = SAND; context.fillRect(from + .5, top + .5, Math.round((wide - 1) * Math.max(0, Math.min(1, left))), 2);
}
/** It only shows, and never takes the pointer. */
export function uiPrivateSign(options: { readonly id?: string; readonly sign: () => UiPrivateSignModel | null; readonly small?: () => boolean }): UiElement {
  return new UiElement({ id: options.id ?? 'hud.private-sign', kind: 'hud-private-sign', pointerMode: 'passthrough',
    paint(element, { context, art }) { const sign = options.sign(); if (art && sign) paintUiPrivateSign(context, art, element.rect, sign, options.small?.() === true); } });
}
/** The second line of a prompt, about the place and not about a key: the palm and why. */
export function uiPrivateNote(note: () => string, id?: string): UiElement {
  return new UiElement({ ...(id === undefined ? {} : { id }), kind: 'private-note', measure: (_element, available) => { const width = Math.min(available.width, measurePixelText(note()) + 15); return { min: { width: 0, height: 13 }, preferred: { width, height: 13 } }; },
    paint(element, { context, art }) { if (!art) return; const words = fitPixelText(note(), element.rect.width - 15), x = Math.round(element.rect.x + (element.rect.width - measurePixelText(words) - 15) / 2);
      paintPrivatePalm(context, x, element.rect.y + 1); drawPixelText(context, art.pixel, words, x + 15, element.rect.y + 4, { color: GOLD }); } });
}
