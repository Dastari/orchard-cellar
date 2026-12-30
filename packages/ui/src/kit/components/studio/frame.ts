import type { UiRect } from '../../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText, wrapPixelText } from '../../../pixel-ui.js';
import { UiElement } from '../../runtime/element.js';
import { uiFixed, type UiStyle } from '../../layout/box.js';
import { UI_GROUNDS, UI_STATUS_TONES, uiMixInk, type UiStatusState } from '../../skin/grounds.js';
import { paintUiSkin, uiElementGround, type UiKitArt } from '../art.js';
import { uiButton, type UiButtonFacePaint } from '../button.js';
import { paintUiStrip, paintUiTab, uiTabWidth, UI_KIT_ICON_SIZE, type UiKitIconName } from '../parts.js';
import { BASALT, BRASS, INK } from '../look-pen.js';
import { paintLookPlate } from '../look-buttons.js';
import { paintLookSlotFace, type LookQuality } from '../slot-look.js';
import { uiStudioLook } from './look.js';
import { paintUiSelector } from '../window.js';
import { uiFlex } from '../layout.js';
import { paintStudioPicture, studioPicture, type UiStudioPictureFit, type UiStudioPictureSource } from './picture.js';

/** The frame every Studio tool stands in: a strip on top (where you are, what you did, what goes live), the jobs down the
 * left, and a shelf at the foot with what the job works with. The thing being made has all the room that is left. */
export const UI_STUDIO_TOP = 26, UI_STUDIO_JOBS = 80, UI_STUDIO_SHELF = 50, UI_STUDIO_CHOICE = 46;
export type UiStudioEdge = 'top' | 'left' | 'bottom' | 'none';

const IRON = ['#140a12', '#5a6a86', '#333c56', '#0f0b14'] as const;
/** Smoked planks with an iron rail on the side of the map, riveted. */
export function uiStudioBand(options: { readonly id?: string; readonly edge: UiStudioEdge; readonly layout?: UiStyle; readonly children?: readonly UiElement[] }): UiElement {
  const { edge } = options, look = uiStudioLook();
  return new UiElement({ id: options.id, kind: 'studio-band', pointerMode: 'capture', props: { ground: look === 'glass' ? 'glass' : 'smoked' }, onPointer: () => true,
    style: { display: 'flex', direction: edge === 'left' ? 'column' : 'row', shrink: 0, align: edge === 'left' ? 'stretch' : 'center', ...options.layout }, children: options.children ?? [],
    paint(element, { context }) {
      if (look === 'glass') { glassBand(context, element.rect, edge); return; }
      const r = element.rect, ground = UI_GROUNDS.smoked, fill = (x: number, y: number, w: number, h: number, ink: string) => { context.fillStyle = ink; context.fillRect(x, y, w, h); };
      fill(r.x, r.y, r.width, r.height, ground.face);
      const grain = uiMixInk(ground.face, ground.line, .16), seam = uiMixInk(ground.face, ground.edge, .5);
      if (edge === 'left') for (let x = r.x + 21; x < r.x + r.width - 6; x += 22) { fill(x, r.y, .5, r.height, seam); fill(x + .5, r.y, .5, r.height, grain); }
      else for (let y = r.y + 12; y < r.y + r.height - 4; y += 13) { fill(r.x, y, r.width, .5, seam); fill(r.x, y + .5, r.width, .5, grain); }
      if (edge === 'none') return;
      const length = edge === 'left' ? r.height : r.width;
      (look === 'timber' ? [INK, BRASS[3]!, BRASS[1]!, INK] : IRON).forEach((ink, step) => {
        const at = step === 0 ? 0 : step === 1 ? .5 : step === 2 ? 1 : 3;
        if (edge === 'left') fill(r.x + r.width - 3.5 + at, r.y, step === 2 ? 2 : .5, r.height, ink);
        else if (edge === 'top') fill(r.x, r.y + r.height - 3.5 + at, r.width, step === 2 ? 2 : .5, ink);
        else fill(r.x, r.y + at, r.width, step === 2 ? 2 : .5, ink);
      });
      for (let along = 14; along < length - 4; along += 72) {
        const x = edge === 'left' ? r.x + r.width - 2.5 : r.x + along, y = edge === 'left' ? r.y + along : edge === 'top' ? r.y + r.height - 2.5 : r.y + 1;
        if (look === 'timber') { fill(x, y, 1.5, 1.5, BRASS[4]!); fill(x + .5, y + .5, 1, 1, BRASS[1]!); continue; } fill(x, y, 1.5, 1.5, '#8b9cb8'); fill(x + .5, y + .5, 1, 1, '#1d2236'); fill(x, y, .5, .5, '#d5e0f2');
      }
    } });
}

/** Dark glass with a thin line of bronze towards the work, the light of the glass along its upper edge. */
function glassBand(context: CanvasRenderingContext2D, r: UiRect, edge: UiStudioEdge): void {
  if (edge === 'none') { paintLookPlate(context, r, {}); return; }
  const fill = (x: number, y: number, w: number, h: number, ink: string) => { context.fillStyle = ink; context.fillRect(x, y, w, h); };
  fill(r.x, r.y, r.width, r.height, BASALT[1]!); if (edge === 'top') fill(r.x, r.y, r.width, .5, BASALT[2]!);
  const line = (at: number, thick: number, ink: string) => { if (edge === 'left') fill(r.x + r.width - 2 + at, r.y, thick, r.height, ink); else if (edge === 'top') fill(r.x, r.y + r.height - 2 + at, r.width, thick, ink); else fill(r.x, r.y + at, r.width, thick, ink); };
  line(0, .5, INK); line(.5, .5, BRASS[3]!); line(1, .5, BRASS[1]!); line(1.5, .5, INK);
}
const glassy = (): boolean => uiStudioLook() === 'glass';
/** Buttons have no ground of their own, so their ink is that of what they stand on. */
const groundOf = (element: UiElement) => uiElementGround(element) ?? (element.parent ? uiElementGround(element.parent) : null), inkOf = (element: UiElement) => groundOf(element) ?? UI_GROUNDS.smoked;
/** Direction B's sign of what is chosen: a plain brass plate with cut corners, that fits a low word and a tall tool alike. */
function brassPlate(context: CanvasRenderingContext2D, r: UiRect): void {
  const fill = (x: number, y: number, w: number, h: number, ink: string) => { context.fillStyle = ink; context.fillRect(r.x + x, r.y + y, w, h); }, w = r.width, h = r.height;
  fill(1, 0, w - 2, h, INK); fill(0, 1, w, h - 2, INK); fill(1, .5, w - 2, h - 1, BRASS[3]!); fill(.5, 1, w - 1, h - 2, BRASS[3]!);
  fill(1, .5, w - 2, .5, BRASS[4]!); fill(1, h - 1.5, w - 2, 1, BRASS[1]!);
}
/** A light behind what is under the pointer, and the raised plate of what is chosen. */
function plate(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, state: { readonly chosen: boolean; readonly hovered: boolean; readonly focused: boolean; readonly pressed: boolean; readonly disabled: boolean }): void {
  const look = uiStudioLook();
  if (look === 'glass') { if (state.chosen) paintLookPlate(context, r, { lit: true, pressed: state.pressed }); else if ((state.hovered || state.pressed) && !state.disabled) { context.fillStyle = state.pressed ? '#13121f' : BASALT[2]!; context.fillRect(r.x + 1, r.y + 1, r.width - 2, r.height - 3); } if (state.focused && !state.chosen) { context.fillStyle = BRASS[4]!; context.fillRect(r.x + 3, r.y + r.height - 2, r.width - 6, .5); } return; }
  if (state.chosen && look === 'timber') brassPlate(context, r);
  else if (state.chosen) paintUiSkin(context, art.skin.button, `primary.${r.height >= 22 ? 'lg' : r.height >= 18 ? 'md' : 'sm'}.chamfered.${state.pressed ? 'pressed' : 'idle'}`, r);
  else if ((state.hovered || state.pressed) && !state.disabled) { context.fillStyle = state.pressed ? 'rgba(0,0,0,.28)' : 'rgba(255,203,92,.14)'; context.fillRect(r.x, r.y, r.width, r.height); }
  if (state.focused && !(state.chosen && look === 'timber')) { context.fillStyle = '#ffd35a'; context.fillRect(r.x, r.y, r.width, .5); context.fillRect(r.x, r.y + r.height - .5, r.width, .5); context.fillRect(r.x, r.y, .5, r.height); context.fillRect(r.x + r.width - .5, r.y, .5, r.height); }
}
const CHOSEN_INK = () => glassy() ? '#ffe9a8' : uiStudioLook() === 'timber' ? '#36121a' : '#3f2010', LIFT = () => uiStudioLook() === 'now' ? 1 : 0;

export interface UiStudioButtonOptions { readonly id?: string; readonly label: string; readonly picture?: UiStudioPictureSource; readonly chosen?: boolean; readonly disabled?: boolean; readonly onPress?: () => void; readonly layout?: UiStyle }
const stateOf = (element: UiElement, paint: UiButtonFacePaint) => ({ chosen: element.props['selected'] === true, hovered: paint.hovered, focused: paint.focused, pressed: paint.pressed, disabled: paint.disabled });

/** One job in the strip down the left: its picture and its word. `mark` is a number that asks to be looked at. */
export function uiStudioJob(options: UiStudioButtonOptions & { readonly mark?: { readonly text: string; readonly tone: UiStatusState } }): UiElement {
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: uiFixed(24), width: 'grow', shrink: 0, ...options.layout },
    face(element, paint) {
      const { context, art } = paint, r = element.rect, state = stateOf(element, paint), ground = inkOf(element), ink = state.chosen ? CHOSEN_INK() : paint.disabled ? uiMixInk(ground.muted, ground.face, .5) : paint.hovered ? ground.text : ground.muted;
      plate(context, art, r, state);
      const box = { x: r.x + 3, y: r.y + Math.floor((r.height - 18) / 2) - (state.chosen ? LIFT() : 0), width: 18, height: 18 }, picture = studioPicture(options.picture);
      if (picture && !('icon' in picture || 'glyph' in picture)) { if (glassy()) { context.fillStyle = INK; context.fillRect(box.x, box.y, 18, 18); context.fillStyle = BASALT[2]!; context.fillRect(box.x + .5, box.y + .5, 17, 17); paintStudioPicture(context, art, picture, { x: box.x + 1, y: box.y + 1, width: 16, height: 16 }, ink, 'cover'); } else { paintUiSkin(context, art.skin.kit, 'card.sunk.smoked', box); paintStudioPicture(context, art, picture, { x: box.x + 1.5, y: box.y + 1.5, width: 15, height: 15 }, ink, 'cover'); } }
      else if (picture) paintStudioPicture(context, art, picture, box, state.chosen ? CHOSEN_INK() : ground.accent);
      const font = state.chosen ? 'bold' : 'body', mark = options.mark, room = r.width - 24 - (mark ? measurePixelText(mark.text, 1, 'bold') + 7 : 0);
      drawPixelText(context, art.pixel, fitPixelText(options.label, room, 1, font), r.x + 24, r.y + Math.floor(r.height / 2) - (state.chosen ? 4 + LIFT() : 4), { font, color: ink });
      if (mark) { const w = measurePixelText(mark.text, 1, 'bold') + 5, tone = UI_STATUS_TONES[mark.tone], x = r.x + r.width - w - 3, y = r.y + Math.floor(r.height / 2) - 6; context.fillStyle = tone.shade; context.fillRect(x, y, w, 11); context.fillStyle = tone.face; context.fillRect(x, y, w, 9.5); drawPixelText(context, art.pixel, mark.text, x + 2.5, y + 1.5, { font: 'bold', color: tone.glyph }); }
    } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}

/** One thing on the shelf: a picture in its well with the name below it. The chosen one stands in the kit's green corners. */
export function uiStudioChoice(options: UiStudioButtonOptions & { readonly fit?: UiStudioPictureFit; readonly favourite?: boolean; readonly note?: string; /** The rim of its slot. */ readonly quality?: LookQuality }): UiElement {
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: uiFixed(42), width: uiFixed(Math.max(UI_STUDIO_CHOICE, measurePixelText(options.label, 1, uiStudioLook() === 'now' ? 'body' : 'bold') + (uiStudioLook() === 'now' ? 4 : 6))), shrink: 0, ...options.layout },
    face(element, paint) {
      const { context, art } = paint, r = element.rect, state = stateOf(element, paint), ground = inkOf(element), ink = state.chosen ? ground.accent : paint.hovered ? ground.text : ground.muted;
      if (paint.hovered && !state.chosen && uiStudioLook() === 'now') plate(context, art, r, { ...state, chosen: false });
      const size = r.height - 14, box = { x: Math.round(r.x + (r.width - size - 4) / 2), y: r.y + 1, width: size + 4, height: size }, picture = studioPicture(options.picture);
      const slotted = uiStudioLook() !== 'now', well = slotted ? { x: box.x + 2.5, y: box.y + 2.5, width: box.width - 5, height: box.height - 7 } : { x: box.x + 2, y: box.y + 2, width: box.width - 4, height: box.height - 4 };
      // What one can take in the hand stands in the slot of the game.
      if (slotted) paintLookSlotFace(context, box, { quality: options.quality ?? 'common', hasItem: true, grey: paint.disabled, mark: state.chosen ? 'selected' : paint.hovered || state.focused ? 'hover' : null }); else paintUiSkin(context, art.skin.kit, 'card.sunk.smoked', box);
      if (picture) { context.save(); if (paint.disabled) context.globalAlpha *= .45; paintStudioPicture(context, art, picture, well, ground.accent, options.fit ?? 'cover'); context.restore(); }
      if (state.chosen && !slotted) paintUiSelector(context, art.skin.cursor, 'confirm', box, -1);
      if (options.favourite) drawPixelText(context, art.pixel, '*', box.x + box.width - 5, box.y + 1, { font: 'bold', color: '#ffd35a' });
      const font = state.chosen && measurePixelText(options.label, 1, 'bold') <= r.width - 2 ? 'bold' : 'body', text = fitPixelText(options.label, r.width - 2, 1, font);
      drawPixelText(context, art.pixel, text, Math.round(r.x + (r.width - measurePixelText(text, 1, font)) / 2), r.y + r.height - 10, { font, color: paint.disabled ? uiMixInk(ground.muted, ground.face, .5) : ink });
      if (state.focused && !slotted) { context.fillStyle = '#ffd35a'; context.fillRect(r.x + 4, r.y + r.height - 1, r.width - 8, .5); }
    } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}

/** As many things of a shelf as fit beside each other with their whole names, round the chosen one. */
export function studioShelfRun<T>(all: readonly T[], at: number, name: (one: T) => string, room: number): readonly T[] {
  const wide = (one: T) => Math.max(UI_STUDIO_CHOICE, measurePixelText(name(one), 1, 'bold') + 6) + 2; let from = Math.max(0, at), to = from, left = room;
  for (let more = true; more;) { more = false; for (const side of [-1, 1]) { const next = side < 0 ? from - 1 : to, one = all[next]; if (one === undefined || wide(one) > left) continue; left -= wide(one); if (side < 0) from = next; else to = next + 1; more = true; } }
  return all.slice(from, to);
}
/** A small tool of the hand (brush, line, box): its symbol over its word. */
export function uiStudioHand(options: UiStudioButtonOptions): UiElement {
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: uiFixed(30), width: uiFixed(Math.max(28, measurePixelText(options.label, 1, 'bold') + 7)), shrink: 0, ...options.layout },
    face(element, paint) {
      const { context, art } = paint, r = element.rect, state = stateOf(element, paint), ground = inkOf(element), ink = state.chosen ? CHOSEN_INK() : paint.disabled ? uiMixInk(ground.muted, ground.face, .5) : paint.hovered ? ground.text : ground.muted;
      plate(context, art, r, state); const lift = state.chosen ? LIFT() : 0, picture = studioPicture(options.picture), font = state.chosen ? 'bold' : 'body', text = fitPixelText(options.label, r.width - 2, 1, font);
      if (picture) paintStudioPicture(context, art, picture, { x: r.x + Math.floor((r.width - 14) / 2), y: r.y + 3 - lift, width: 14, height: 14 }, ink);
      drawPixelText(context, art.pixel, text, Math.round(r.x + (r.width - measurePixelText(text, 1, font)) / 2), r.y + r.height - 10 - lift, { font, color: ink });
    } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}

/** A quiet word on the strip: it has no slab of its own until the pointer is on it or it is chosen. */
export function uiStudioWord(options: UiStudioButtonOptions & { readonly bold?: boolean; readonly after?: string; /** Only its picture; the word is still read out. */ readonly bare?: boolean }): UiElement {
  const width = () => options.bare ? 18 : measurePixelText(options.label, 1, options.bold || options.chosen ? 'bold' : 'body') + (options.picture ? 13 : 0) + (options.after ? measurePixelText(options.after) + 5 : 0) + 10;
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: uiFixed(18), width: uiFixed(width()), shrink: 1, ...options.layout },
    face(element, paint) {
      const { context, art } = paint, r = element.rect, state = stateOf(element, paint), ground = inkOf(element), ink = state.chosen ? CHOSEN_INK() : paint.disabled ? uiMixInk(ground.muted, ground.face, .55) : options.bold || paint.hovered ? ground.text : ground.muted;
      plate(context, art, r, state); const lift = state.chosen ? LIFT() : 0, picture = studioPicture(options.picture), font = options.bold || state.chosen ? 'bold' : 'body'; let x = r.x + 5;
      if (picture) { paintStudioPicture(context, art, picture, { x: x - 1, y: r.y + 3 - lift, width: 12, height: 12 }, state.chosen ? CHOSEN_INK() : paint.disabled ? ink : ground.accent); x += 13; }
      if (options.bare) return;
      const after = options.after ? measurePixelText(options.after) + 5 : 0, text = fitPixelText(options.label, Math.max(0, r.x + r.width - 3 - after - x), 1, font);
      drawPixelText(context, art.pixel, text, x, r.y + 5 - lift, { font, color: ink });
      if (options.after) drawPixelText(context, art.pixel, options.after, r.x + r.width - 5 - measurePixelText(options.after), r.y + 5 - lift, { color: state.chosen ? '#7a4632' : uiMixInk(ground.muted, ground.face, .3) });
    } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}

/** The place where you say what you want: a sunk field that opens the finder. */
export function uiStudioFind(options: { readonly id?: string; readonly label: string; readonly keys?: string; readonly onPress: () => void; readonly layout?: UiStyle }): UiElement {
  return uiButton({ id: options.id, label: options.label, onPress: options.onPress, layout: { height: uiFixed(18), width: uiFixed(150), shrink: 1, ...options.layout },
    face(element, { context, art, hovered, focused }) {
      const r = element.rect, ground = inkOf(element); paintUiSkin(context, art.skin.kit, 'card.sunk.smoked', r);
      if (focused || hovered) { context.fillStyle = ground.accent; context.fillRect(r.x + 3, r.y + r.height - 2, r.width - 6, .5); }
      paintStudioPicture(context, art, { icon: 'search' }, { x: r.x + 3, y: r.y + 3, width: 12, height: 12 }, ground.accent);
      const keys = options.keys && r.width > 100 ? measurePixelText(options.keys) + 6 : 0;
      drawPixelText(context, art.pixel, fitPixelText(options.label, r.width - 22 - keys, 1, 'body'), r.x + 17, r.y + 5, { color: hovered ? ground.text : ground.muted });
      if (keys) drawPixelText(context, art.pixel, options.keys!, r.x + r.width - keys + 1, r.y + 5, { color: uiMixInk(ground.muted, ground.face, .35) });
    } });
}

/** A word from the editor on dark glass: what happened, what it means, and what can be done about it. */
export function uiStudioNote(options: { readonly id?: string; readonly state: UiStatusState; readonly icon?: UiKitIconName; readonly title: string; readonly words?: string; readonly width?: number; readonly actions?: readonly UiElement[]; readonly layout?: UiStyle }): UiElement {
  const width = options.width ?? 220, room = width - 30, lines = options.words ? wrapPixelText(options.words, room, 1, 'body').slice(0, 4) : [], head = 13 + lines.length * 9 + 4, foot = options.actions?.length ? 22 : 0;
  return new UiElement({ id: options.id, kind: 'studio-note', label: `${options.title}. ${options.words ?? ''}`, pointerMode: 'capture', props: { ground: 'glass' }, onPointer: () => true,
    style: { display: 'flex', direction: 'column', justify: 'end', width: uiFixed(width), height: uiFixed(head + foot), shrink: 0, ...options.layout },
    children: options.actions?.length ? [uiFlex({ direction: 'row', gap: 4, padding: { left: 24, right: 4, bottom: 4 }, align: 'center' }, options.actions)] : [],
    paint(element, { context, art }) {
      if (!art || art.missingArt) return; const r = element.rect, tone = UI_STATUS_TONES[options.state];
      paintUiStrip(context, art, r, options.state, true, options.icon);
      const left = r.x + 24;
      drawPixelText(context, art.pixel, fitPixelText(options.title, room, 1, 'bold'), left, r.y + 4, { font: 'bold', color: tone.bright });
      lines.forEach((line, index) => drawPixelText(context, art.pixel, line, left, r.y + 14 + index * 9, { color: UI_GROUNDS.glass.text }));
    } });
}

/** Facts about the tile under the pointer, on a slip of glass. */
export function uiStudioSlip(options: { readonly id?: string; readonly parts: () => readonly string[]; readonly layout?: UiStyle }): UiElement {
  return new UiElement({ id: options.id, kind: 'studio-slip', props: { ground: 'glass' }, style: { width: uiFixed(230), height: uiFixed(14), shrink: 0, ...options.layout },
    paint(element, { context, art }) {
      if (!art) return; const parts = options.parts(), r = element.rect; if (parts.length === 0) return; let x = r.x + 5; const ground = UI_GROUNDS.glass;
      const width = parts.reduce((sum, part, index) => sum + measurePixelText(part, 1, index === 0 ? 'bold' : 'body') + 10, 2);
      context.save(); context.globalAlpha *= .86; context.fillStyle = ground.face; context.fillRect(r.x, r.y, Math.min(r.width, width), r.height); context.restore();
      parts.forEach((part, index) => { const font = index === 0 ? 'bold' : 'body'; if (index > 0) { context.fillStyle = ground.line; context.fillRect(x - 5.5, r.y + 3, .5, 8); } drawPixelText(context, art.pixel, part, x, r.y + 3, { font, color: index === 0 ? ground.text : ground.muted }); x += measurePixelText(part, 1, font) + 10; });
    } });
}

/** A line of a list on any ground: picture, name, a quiet line below it and a value at the end. */
export function uiStudioRow(options: UiStudioButtonOptions & { readonly words?: string; /** Lines the words may take. */ readonly lines?: number; readonly after?: string; readonly tone?: 'muted' | 'good' | 'bad' | 'warn' | 'accent'; readonly children?: readonly UiElement[] }): UiElement {
  const lines = options.words ? options.lines ?? 1 : 0, tall = options.words ? 16 + lines * 10 : 20;
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: uiFixed(tall), width: 'grow', shrink: 0, ...options.layout },
    face(element, paint) {
      const { context, art } = paint, r = element.rect, ground = groundOf(element) ?? UI_GROUNDS.paper, state = stateOf(element, paint);
      if (state.chosen || paint.hovered || paint.focused) { context.fillStyle = uiMixInk(ground.face, ground.dark ? ground.accent : ground.line, state.chosen ? .26 : .14); context.fillRect(r.x, r.y, r.width, r.height); }
      if (state.chosen) { context.fillStyle = '#c47a30'; context.fillRect(r.x, r.y, 2, r.height); }
      const picture = studioPicture(options.picture), size = Math.min(tall, 26) - 4; let x = r.x + 4;
      if (picture) { const box = { x, y: r.y + 2, width: size, height: size }; if (!('icon' in picture || 'glyph' in picture)) paintStudioPicture(context, art, picture, box, ground.accent, 'contain'); else paintStudioPicture(context, art, picture, box, ground.accent); x += size + 5; }
      const after = options.after ? measurePixelText(options.after, 1, 'bold') + 6 : 0, room = r.x + r.width - 4 - after - x;
      drawPixelText(context, art.pixel, fitPixelText(options.label, room, 1, options.words || state.chosen ? 'bold' : 'body'), x, r.y + (options.words ? 4 : 6), { font: options.words || state.chosen ? 'bold' : 'body', color: ground.text });
      if (options.words) { const across = r.x + r.width - 4 - x, rows = wrapPixelText(options.words, across, 1, 'body'), shown = rows.slice(0, lines); if (rows.length > lines) shown[lines - 1] = fitPixelText(`${rows.slice(lines - 1).join(' ')}`, across, 1, 'body'); shown.forEach((line, index) => drawPixelText(context, art.pixel, line, x, r.y + 15 + index * 10, { color: ground.muted })); }
      if (options.after) drawPixelText(context, art.pixel, options.after, r.x + r.width - after + 2, r.y + (options.words ? 4 : 6), { font: 'bold', color: ground[options.tone ?? 'muted'] });
    }, children: undefined });
  button.setProps({ selected: options.chosen === true }, false);
  return options.children?.length ? uiFlex({ direction: 'row', align: 'center', gap: 2, width: 'grow', shrink: 0 }, [button, ...options.children]) : button;
}

function glassCard(element: UiElement, paint: UiButtonFacePaint, options: UiStudioButtonOptions & { readonly words?: string; readonly fit?: UiStudioPictureFit }): void {
  const { context, art } = paint, r = element.rect, ground = UI_GROUNDS.glass, foot = options.words ? 22 : 12, picture = studioPicture(options.picture), chosen = element.props['selected'] === true;
  paintLookSlotFace(context, r, { quality: 'common', hasItem: true, mark: chosen ? 'selected' : paint.hovered || paint.focused ? 'hover' : null });
  if (picture) paintStudioPicture(context, art, picture, { x: r.x + 4, y: r.y + 3, width: r.width - 8, height: r.height - foot - 8 }, ground.accent, options.fit ?? 'contain');
  const line = (text: string, y: number, font: 'bold' | 'body', color: string) => { const shown = fitPixelText(text, r.width - 10, 1, font); drawPixelText(context, art.pixel, shown, Math.round(r.x + (r.width - measurePixelText(shown, 1, font)) / 2), y, { font, color }); };
  line(options.label, r.y + r.height - foot - 2.5, 'body', chosen ? ground.accent : ground.text); if (options.words) line(options.words, r.y + r.height - 14, 'body', ground.muted);
}
/** A thing to open, large: its picture fills the card and its name stands on a board below it. */
export function uiStudioCard(options: UiStudioButtonOptions & { readonly words?: string; readonly fit?: UiStudioPictureFit; readonly badge?: { readonly text: string; readonly tone: UiStatusState } }): UiElement {
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { width: 'grow', height: uiFixed(74), ...options.layout },
    face(element, paint) {
      if (glassy()) { glassCard(element, paint, options); return; }
      const { context, art } = paint, r = element.rect, board = options.words ? 27 : 17, ground = UI_GROUNDS.board, picture = studioPicture(options.picture);
      const view = { x: r.x, y: r.y, width: r.width, height: r.height - board }, foot = { x: r.x, y: r.y + r.height - board, width: r.width, height: board };
      context.fillStyle = '#140a12'; context.fillRect(r.x, r.y, r.width, r.height);
      context.fillStyle = '#241720'; context.fillRect(view.x + 1, view.y + 1, view.width - 2, view.height - 1);
      if (picture) paintStudioPicture(context, art, picture, { x: view.x + 1.5, y: view.y + 1.5, width: view.width - 3, height: view.height - 2 }, UI_GROUNDS.smoked.accent, options.fit ?? 'contain');
      context.fillStyle = ground.lineLight; context.fillRect(foot.x + 1, foot.y, foot.width - 2, 1); context.fillStyle = paint.hovered ? uiMixInk(ground.face, ground.lineLight, .5) : ground.face; context.fillRect(foot.x + 1, foot.y + 1, foot.width - 2, foot.height - 2.5); context.fillStyle = ground.line; context.fillRect(foot.x + 1, foot.y + foot.height - 2, foot.width - 2, 1);
      drawPixelText(context, art.pixel, fitPixelText(options.label, foot.width - 10, 1, 'bold'), foot.x + 5, foot.y + 5, { font: 'bold', color: ground.text });
      if (options.words) drawPixelText(context, art.pixel, fitPixelText(options.words, foot.width - 10, 1, 'body'), foot.x + 5, foot.y + 15, { color: ground.muted });
      if (options.badge) { const tone = UI_STATUS_TONES[options.badge.tone], w = measurePixelText(options.badge.text, 1, 'bold') + 8; context.fillStyle = tone.shade; context.fillRect(view.x + view.width - w - 4, view.y + 4, w, 13); context.fillStyle = tone.face; context.fillRect(view.x + view.width - w - 4, view.y + 4, w, 11.5); drawPixelText(context, art.pixel, options.badge.text, view.x + view.width - w, view.y + 6.5, { font: 'bold', color: tone.glyph }); }
      if (paint.hovered || paint.focused || element.props['selected'] === true) { context.strokeStyle = '#ffcb5c'; context.lineWidth = 1; context.strokeRect(r.x + .5, r.y + .5, r.width - 1, r.height - 1); }
    } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}
/** One quiet line of help, in the soft ink of its ground. */
export function uiStudioQuiet(label: string, options: { readonly id?: string; readonly layout?: UiStyle } = {}): UiElement {
  const width = measurePixelText(label);
  return new UiElement({ id: options.id, kind: 'studio-quiet', label, style: { height: uiFixed(12), minWidth: uiFixed(0), ...options.layout }, measure: () => ({ min: { width: 0, height: 12 }, preferred: { width, height: 12 } }),
    paint(element, { context, art }) { if (!art) return; const r = element.rect; drawPixelText(context, art.pixel, fitPixelText(label, r.width, 1, 'body'), r.x, r.y + 2, { color: inkOf(element).muted }); } });
}
/** A thin upright line between groups on a band. */
export function uiStudioGap(options: { readonly tall?: number } = {}): UiElement {
  return new UiElement({ kind: 'studio-gap', style: { width: uiFixed(7), height: uiFixed(options.tall ?? 34), shrink: 0 }, paint(element, { context }) { const r = element.rect; if (glassy()) { context.fillStyle = INK; context.fillRect(r.x + 3, r.y, .5, r.height); context.fillStyle = BASALT[3]!; context.fillRect(r.x + 3.5, r.y, .5, r.height); return; } context.fillStyle = '#1c0f13'; context.fillRect(r.x + 3, r.y, .5, r.height); context.fillStyle = '#684032'; context.fillRect(r.x + 3.5, r.y, .5, r.height); } });
}
/** One tool in the strip on top: a tab that opens towards its page. */
export function uiStudioTab(options: UiStudioButtonOptions): UiElement {
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: 'grow', width: uiFixed(uiTabWidth({ label: options.label }) - 2), shrink: 0, ...options.layout },
    face(element, paint) { const r = element.rect; paintUiTab(paint.context, paint.art, { ...r, y: r.y + (options.chosen ? 0 : -1.5) }, { label: options.label }, options.chosen === true, inkOf(element), paint); } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}
export const UI_STUDIO_ICON = UI_KIT_ICON_SIZE;
