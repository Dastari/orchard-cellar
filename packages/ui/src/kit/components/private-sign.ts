import type { LoadedAsset } from '../../assets.js';
import { drawArt } from '../../art-density.js';
import { selectAtlasFrame } from '../../sprite.js';
import type { UiRect } from '../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { paintUiSkin, type UiKitArt } from './art.js';

/**
 * Two marks for places in which one should not be. An open palm where one is asked to leave, and crossed blades where one is attacked on sight. It stands on the board of a closed door, over the line on the floor, in the
 * prompt and on the sign, so that nobody has to know a colour to read it. The line itself is the same for both, yellow or red: it is a sign on the screen and no thing of the world. Nothing of it moves or flashes.
 */
const PALM = ['.......###..........', '.......###.###......', '...###.###.###......', '...###.###.###.##...', '...###.###.###.###..', '...###.###.###.###..', '...###.###.###.###..',
  '...###.###.###.###..', '...###.###.###.###..', '...###.###.###.###..', '...###############..', '##.###############..', '###.##############..', '####.#############..', '.#################..',
  '.#################..', '..################..', '...##############...', '....############....', '.....##########.....', '.....##########.....'];
/** `#` steel, `s` its shaded side, `r` the grip. */
const BLADES = ['##................##', '###..............##s', '.###............##s.', '..###..........##s..', '...###........##s...', '....###......##s....', '.....###....##s.....', '......###..##s......', '.......####s#.......', '........##s#........',
  '.......##s###.......', '......##s..###......', '.rr..##s....###..rr.', '.rrr##s......###rrr.', '..rrrs........srrr..', '...rrr........rrr...', '..rrrrr......rrrrr..', '.rrr.rrr....rrr.rrr.', 'rrr...rr....rr...rrr', 'rr................rr'];
/** The two kinds of line, by what happens behind it. */
export type UiPrivateKind = 'asked' | 'attacked';
const INK = '#241a1e', LIGHT = '#f5e7c8', SHADE = '#c4a582', GOLD = '#f0c96a', CALM = '#b9c4d6', WELL = '#120e14', TROUGH = '#5a4a45', SAND = '#e8b75a', YELLOW = '#f2cb5e', BRASS = '#b9782a', RED = '#c43d38', STEEL = '#8f9aa8', ALARM = '#f6b088';
/** What each kind of line is drawn in, and its lower edge. The red is light enough for brick and for the night. */
const LINES: Readonly<Record<UiPrivateKind, readonly [string, string]>> = { asked: [YELLOW, BRASS], attacked: ['#f0605a', '#a02c38'] };
/** The ink of words that belong to a line. */
export const PRIVATE_INK: Readonly<Record<UiPrivateKind, string>> = { asked: YELLOW, attacked: '#ff8f80' };
type Pen = Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>;
type Runs = readonly { readonly ink: string; readonly row: number; readonly column: number; readonly many: number }[];
/** What to fill for a drawing in letters, with a dark edge round it. */
function runsOf(rows: readonly string[], inkOf: (row: number, column: number, on: (row: number, column: number) => boolean) => string): Runs {
  const on = (row: number, column: number): boolean => (rows[row]?.[column] ?? '.') !== '.', found: { readonly ink: string; readonly row: number; readonly column: number; readonly many: number }[] = [];
  const inkAt = (row: number, at: number): string | null => on(row, at) ? inkOf(row, at, on) : on(row, at + 1) || on(row, at - 1) || on(row + 1, at) || on(row - 1, at) ? INK : null;
  for (let row = -1; row <= rows.length; row += 1) for (let column = -1; column <= 20; column += 1) {
    const ink = inkAt(row, column); if (ink === null) continue;
    const from = column; while (column < 20 && inkAt(row, column + 1) === ink) column += 1;
    found.push({ ink, row, column: from, many: column - from + 1 });
  }
  return found;
}
const MARKS: Readonly<Record<UiPrivateKind, Runs>> = {
  asked: runsOf(PALM, (row, at, on) => row > 16 || (!on(row, at + 1) && row > 9) ? SHADE : LIGHT),
  attacked: runsOf(BLADES, (row, at) => { const ink = BLADES[row]![at]; return ink === 'r' ? RED : ink === 's' ? STEEL : LIGHT; }),
};
/** Either mark is ten wide and as high, in two dots to the pixel. `scale`: device dots for one of its pixels. */
export const PRIVATE_PALM = Object.freeze({ width: 10, height: 11 });
export function paintPrivateMark(pen: Pen, x: number, y: number, scale = 1, kind: UiPrivateKind = 'asked'): void {
  const edge = (at: number): number => Math.round(at * scale) / 2;
  for (const { ink, row, column, many } of MARKS[kind]) { pen.fillStyle = ink; const left = x + edge(column), top = y + edge(row); pen.fillRect(left, top, x + edge(column + many) - left, y + edge(row + 1) - top); }
}
/** The board on a door that is closed: two cords, wood, the palm. `x`, `y`: its top left corner in device dots. */
export const PRIVATE_BOARD = Object.freeze({ width: 16, height: 20 });
export function paintPrivateBoard(pen: Pen, x: number, y: number, scale = 1, kind: UiPrivateKind = 'asked'): void {
  const box = (ink: string, left: number, top: number, width: number, height: number): void => { pen.fillStyle = ink; pen.fillRect(x + left * scale, y + top * scale, width * scale, height * scale); };
  box(INK, 7.5, 0, 1, 1); box(INK, 5.5, 1, 5, 1); box(INK, 4.5, 2, 1, 1.5); box(INK, 10.5, 2, 1, 1.5); box(INK, 3.5, 3, 1, 2); box(INK, 11.5, 3, 1, 2);
  box(INK, 0, 4.5, 16, 15); box('#58291f', .5, 5, 15, 14); box('#7a3f2c', 1, 5.5, 14, 13); box('#a05e3e', 1, 5.5, 14, .5);
  paintPrivateMark(pen, x + 3.2 * scale, y + 6.8 * scale, scale, kind);
}
/** The line on the floor of a way in with its mark over the middle: yellow dashes or red ones. Its ends are in device dots; it runs along the floor or down it. */
export function paintPrivateLine(pen: Pen, from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }, scale = 1, mark = true, kind: UiPrivateKind = 'asked'): void {
  const along = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y), length = (along ? Math.abs(to.x - from.x) : Math.abs(to.y - from.y)) / scale, left = Math.min(from.x, to.x), top = Math.min(from.y, to.y);
  const box = (ink: string, at: number, across: number, long: number, wide: number): void => { pen.fillStyle = ink; if (along) pen.fillRect(left + at * scale, from.y + across * scale, long * scale, wide * scale); else pen.fillRect(from.x + across * scale, top + at * scale, wide * scale, long * scale); };
  const [ink, shade] = LINES[kind], count = Math.max(1, Math.floor((length + 1) / 5)), first = (length - (count * 5 - 2)) / 2;
  for (let dash = 0; dash < count; dash += 1) { const at = first + dash * 5; box(INK, at - .5, -1.5, 4, 3); box(ink, at, -1, 3, 1.5); box(shade, at, .5, 3, .5); }
  if (!mark) return;
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  paintPrivateMark(pen, middle.x - 5 * scale, along ? middle.y - 15 * scale : middle.y - 5.5 * scale, scale, kind);
}

/** A thread across a door frame, tied to a small nail at either end, for whoever has found it. Its ends are in device dots; `up`: how high over the floor it is. */
export function paintDoorThread(pen: Pen, from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }, scale = 1, up = 3): void {
  const lift = up * scale, dot = scale / 2, left = Math.min(from.x, to.x), top = Math.min(from.y, to.y), wide = Math.abs(to.x - from.x), high = Math.abs(to.y - from.y);
  pen.fillStyle = INK; pen.fillRect(left - dot, top - lift - dot, wide + dot * 3, high + dot * 3);
  pen.fillStyle = LIGHT; pen.fillRect(left, top - lift, wide + dot, high + dot);
  for (const { x, y } of [from, to]) { pen.fillStyle = INK; pen.fillRect(x - dot * 2, y - lift - dot * 2, dot * 5, dot * 5); pen.fillStyle = STEEL; pen.fillRect(x - dot, y - lift - dot, dot * 3, dot * 3); }
}

/** The sign while one is where one should not be. */
export interface UiPrivateSignModel {
  /** Left out: one is asked to leave. */ readonly kind?: UiPrivateKind;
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
export function paintUiPrivateSign(context: CanvasRenderingContext2D, art: UiKitArt, { x, y, width, height }: UiRect, { kind = 'asked', place, says, eye, seen, left }: UiPrivateSignModel, small = false): void {
  paintUiSkin(context, art.skin.frame, seen ? 'tooltip_dark.legendary' : 'tooltip_dark.neutral', { x, y, width, height });
  // A second rim in red, and the blades: also without its colour this sign has another shape than the other.
  if (kind === 'attacked') for (const [ink, inset] of [[INK, 2], [RED, 3], [INK, 4]] as const) { context.fillStyle = ink; for (const [left, top, wide, high] of [[inset, inset, width - 2 * inset, 1], [inset, height - inset - 1, width - 2 * inset, 1], [inset, inset, 1, height - 2 * inset], [width - inset - 1, inset, 1, height - 2 * inset]] as const) context.fillRect(x + left, y + top, wide, high); }
  const frame = eye === undefined ? null : selectAtlasFrame(eye.metadata, 'base', 0), look = (atX: number, atY: number): void => { if (eye !== undefined && frame) drawArt(context, eye.image, frame.x, frame.y, frame.width, frame.height, atX, atY, 16, 16); };
  if (small) { paintPrivateMark(context, x + 8, y + 7, 1, kind); look(x + 22, y + 4); } else {
    paintPrivateMark(context, x + 10, y + 12, 1, kind); look(x + 26, y + 17);
    drawPixelText(context, art.pixel, fitPixelText(place, width - 36), x + 28, y + 8, { color: kind === 'attacked' ? ALARM : LIGHT });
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
/** Why one should not go in, beside the mark of the line. */
export interface UiPrivateNoteModel { readonly kind: UiPrivateKind; readonly words: string }
/** The second line of a prompt, about the place and not about a key: the mark and why. */
export function uiPrivateNote(model: () => UiPrivateNoteModel | undefined, id?: string): UiElement {
  return new UiElement({ ...(id === undefined ? {} : { id }), kind: 'private-note', measure: (_element, available) => { const width = Math.min(available.width, measurePixelText(model()?.words ?? '') + 15); return { min: { width: 0, height: 13 }, preferred: { width, height: 13 } }; },
    paint(element, { context, art }) { const note = model(); if (!art || note === undefined) return; const words = fitPixelText(note.words, element.rect.width - 15), x = Math.round(element.rect.x + (element.rect.width - measurePixelText(words) - 15) / 2);
      paintPrivateMark(context, x, element.rect.y + 1, 1, note.kind); drawPixelText(context, art.pixel, words, x + 15, element.rect.y + 4, { color: note.kind === 'attacked' ? ALARM : GOLD }); } });
}
