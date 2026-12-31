import type { UiRect } from '../../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText, wrapPixelText } from '../../../pixel-ui.js';
import { UiElement } from '../../runtime/element.js';
import { uiFixed, type UiStyle } from '../../layout/box.js';
import { UI_GROUNDS, UI_STATUS_TONES, uiMixInk, type UiStatusState } from '../../skin/grounds.js';
import { uiElementGround } from '../art.js';
import { uiButton, type UiButtonFacePaint } from '../button.js';
import { paintUiKitIcon, paintUiTab, uiTabWidth, UI_KIT_ICON_SIZE, type UiKitIconName } from '../parts.js';
import { BASALT, BRASS, INK } from '../look-pen.js';
import { paintLookField, paintLookPlate } from '../look-buttons.js';
import { paintLookSlotFace, type LookQuality } from '../slot-look.js';
import { uiFlex } from '../layout.js';
import { paintStudioPicture, studioPicture, type UiStudioPictureFit, type UiStudioPictureSource } from './picture.js';

/** The frame every Studio tool stands in: a strip on top (where you are, what you did, what goes live), the jobs down the
 * left, and a shelf at the foot with what the job works with. The thing being made has all the room that is left. */
export const UI_STUDIO_TOP = 26, UI_STUDIO_JOBS = 80, UI_STUDIO_SHELF = 50, UI_STUDIO_CHOICE = 46;
export type UiStudioEdge = 'top' | 'left' | 'bottom' | 'none';

/** Dark glass with a thin line of bronze towards the work, and the light of the glass along its upper edge. A strip that lies over
 * the work has the bronze rim all round. */
export function uiStudioBand(options: { readonly id?: string; readonly edge: UiStudioEdge; readonly layout?: UiStyle; readonly children?: readonly UiElement[] }): UiElement {
  const { edge } = options;
  return new UiElement({ id: options.id, kind: 'studio-band', pointerMode: 'capture', props: { ground: 'pane' }, onPointer: () => true,
    style: { display: 'flex', direction: edge === 'left' ? 'column' : 'row', shrink: 0, align: edge === 'left' ? 'stretch' : 'center', ...options.layout }, children: options.children ?? [],
    paint(element, { context }) {
      const r = element.rect; if (edge === 'none') { paintLookPlate(context, r, {}); return; }
      const fill = (x: number, y: number, w: number, h: number, ink: string) => { context.fillStyle = ink; context.fillRect(x, y, w, h); };
      fill(r.x, r.y, r.width, r.height, BASALT[1]!); if (edge === 'top') fill(r.x, r.y, r.width, .5, BASALT[2]!);
      const line = (at: number, ink: string) => { if (edge === 'left') fill(r.x + r.width - 2 + at, r.y, .5, r.height, ink); else if (edge === 'top') fill(r.x, r.y + r.height - 2 + at, r.width, .5, ink); else fill(r.x, r.y + at, r.width, .5, ink); };
      [INK, BRASS[3]!, BRASS[1]!, INK].forEach((ink, step) => line(step / 2, ink));
    } });
}

/** Buttons have no ground of their own, so their ink is that of what they stand on. */
const groundOf = (element: UiElement) => uiElementGround(element) ?? (element.parent ? uiElementGround(element.parent) : null), inkOf = (element: UiElement) => groundOf(element) ?? UI_GROUNDS.pane;
/** A light behind what is under the pointer, and the gold rim of what is chosen, as the chosen slot has it. */
function plate(context: CanvasRenderingContext2D, r: UiRect, state: { readonly chosen: boolean; readonly hovered: boolean; readonly focused: boolean; readonly pressed: boolean; readonly disabled: boolean }): void {
  if (state.chosen) { paintLookPlate(context, r, { lit: true, pressed: state.pressed }); return; }
  if ((state.hovered || state.pressed) && !state.disabled) { context.fillStyle = state.pressed ? BASALT[0]! : BASALT[2]!; context.fillRect(r.x + 1, r.y + 1, r.width - 2, r.height - 3); }
  if (state.focused) { context.fillStyle = BRASS[4]!; context.fillRect(r.x + 3, r.y + r.height - 2, r.width - 6, .5); }
}
const CHOSEN_INK = '#ffe9a8';

export interface UiStudioButtonOptions { readonly id?: string; readonly label: string; readonly picture?: UiStudioPictureSource; readonly chosen?: boolean; readonly disabled?: boolean; readonly onPress?: () => void; readonly layout?: UiStyle }
const stateOf = (element: UiElement, paint: UiButtonFacePaint) => ({ chosen: element.props['selected'] === true, hovered: paint.hovered, focused: paint.focused, pressed: paint.pressed, disabled: paint.disabled });

/** One job in the strip down the left: its picture and its word. `mark` is a number that asks to be looked at. */
export function uiStudioJob(options: UiStudioButtonOptions & { readonly mark?: { readonly text: string; readonly tone: UiStatusState } }): UiElement {
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: uiFixed(24), width: 'grow', shrink: 0, ...options.layout },
    face(element, paint) {
      const { context, art } = paint, r = element.rect, state = stateOf(element, paint), ground = inkOf(element), ink = state.chosen ? CHOSEN_INK : paint.disabled ? uiMixInk(ground.muted, ground.face, .5) : paint.hovered ? ground.text : ground.muted;
      plate(context, r, state);
      const box = { x: r.x + 3, y: r.y + Math.floor((r.height - 18) / 2), width: 18, height: 18 }, picture = studioPicture(options.picture);
      if (picture && !('icon' in picture || 'glyph' in picture)) { context.fillStyle = INK; context.fillRect(box.x, box.y, 18, 18); context.fillStyle = BASALT[2]!; context.fillRect(box.x + .5, box.y + .5, 17, 17); paintStudioPicture(context, art, picture, { x: box.x + 1, y: box.y + 1, width: 16, height: 16 }, ink, 'cover'); }
      // A sign is no larger than its word.
      else if (picture) paintStudioPicture(context, art, picture, { x: box.x + 3, y: box.y + 3, width: 12, height: 12 }, state.chosen ? CHOSEN_INK : ground.accent);
      const font = state.chosen ? 'bold' : 'body', mark = options.mark, room = r.width - 24 - (mark ? measurePixelText(mark.text, 1, 'bold') + 7 : 0);
      drawPixelText(context, art.pixel, fitPixelText(options.label, room, 1, font), r.x + 24, r.y + Math.floor(r.height / 2) - 4, { font, color: ink });
      if (mark) { const w = measurePixelText(mark.text, 1, 'bold') + 5, tone = UI_STATUS_TONES[mark.tone], x = r.x + r.width - w - 3, y = r.y + Math.floor(r.height / 2) - 6; context.fillStyle = tone.shade; context.fillRect(x, y, w, 11); context.fillStyle = tone.face; context.fillRect(x, y, w, 9.5); drawPixelText(context, art.pixel, mark.text, x + 2.5, y + 1.5, { font: 'bold', color: tone.glyph }); }
    } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}

/** One thing on the shelf: its picture in the slot of the game with its whole name below it. The chosen one has the gold rim. */
export function uiStudioChoice(options: UiStudioButtonOptions & { readonly fit?: UiStudioPictureFit; readonly favourite?: boolean; /** The rim of its slot. */ readonly quality?: LookQuality }): UiElement {
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: uiFixed(42), width: uiFixed(choiceWidth(options.label)), shrink: 0, ...options.layout },
    face(element, paint) {
      const { context, art } = paint, r = element.rect, state = stateOf(element, paint), ground = inkOf(element), ink = state.chosen ? ground.accent : paint.hovered ? ground.text : ground.muted;
      const size = r.height - 14, box = { x: Math.round(r.x + (r.width - size - 4) / 2), y: r.y + 1, width: size + 4, height: size }, picture = studioPicture(options.picture);
      paintLookSlotFace(context, box, { quality: options.quality ?? 'common', hasItem: true, grey: paint.disabled, mark: state.chosen ? 'selected' : paint.hovered || state.focused ? 'hover' : null });
      if (picture) { context.save(); if (paint.disabled) context.globalAlpha *= .45; paintStudioPicture(context, art, picture, { x: box.x + 2.5, y: box.y + 2.5, width: box.width - 5, height: box.height - 7 }, ground.accent, options.fit ?? 'cover'); context.restore(); }
      if (options.favourite) drawPixelText(context, art.pixel, '*', box.x + box.width - 5, box.y + 1, { font: 'bold', color: '#ffd35a' });
      const font = state.chosen ? 'bold' : 'body', text = fitPixelText(options.label, r.width - 2, 1, font);
      drawPixelText(context, art.pixel, text, Math.round(r.x + (r.width - measurePixelText(text, 1, font)) / 2), r.y + r.height - 10, { font, color: paint.disabled ? uiMixInk(ground.muted, ground.face, .5) : ink });
    } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}
const choiceWidth = (name: string): number => Math.max(UI_STUDIO_CHOICE, measurePixelText(name, 1, 'bold') + 6);
/** As many things of a shelf as fit beside each other with their whole names, round the chosen one. */
export function studioShelfRun<T>(all: readonly T[], at: number, name: (one: T) => string, room: number): readonly T[] {
  const wide = (one: T) => choiceWidth(name(one)) + 2; let from = Math.max(0, at), to = from, left = room;
  for (let more = true; more;) { more = false; for (const side of [-1, 1]) { const next = side < 0 ? from - 1 : to, one = all[next]; if (one === undefined || wide(one) > left) continue; left -= wide(one); if (side < 0) from = next; else to = next + 1; more = true; } }
  return all.slice(from, to);
}
/** A small tool of the hand (brush, line, box): its symbol over its word. */
export function uiStudioHand(options: UiStudioButtonOptions): UiElement {
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: uiFixed(30), width: uiFixed(Math.max(28, measurePixelText(options.label, 1, 'bold') + 7)), shrink: 0, ...options.layout },
    face(element, paint) {
      const { context, art } = paint, r = element.rect, state = stateOf(element, paint), ground = inkOf(element), ink = state.chosen ? CHOSEN_INK : paint.disabled ? uiMixInk(ground.muted, ground.face, .5) : paint.hovered ? ground.text : ground.muted;
      plate(context, r, state); const picture = studioPicture(options.picture), font = state.chosen ? 'bold' : 'body', text = fitPixelText(options.label, r.width - 2, 1, font);
      if (picture) paintStudioPicture(context, art, picture, { x: r.x + Math.floor((r.width - 14) / 2), y: r.y + 3, width: 14, height: 14 }, ink);
      drawPixelText(context, art.pixel, text, Math.round(r.x + (r.width - measurePixelText(text, 1, font)) / 2), r.y + r.height - 10, { font, color: ink });
    } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}

/** A quiet word on the strip: it has no slab of its own until the pointer is on it or it is chosen. */
export function uiStudioWord(options: UiStudioButtonOptions & { readonly bold?: boolean; readonly after?: string; /** Only its picture; the word is still read out. */ readonly bare?: boolean }): UiElement {
  // As wide as its bold word, so that nothing beside it moves when it is chosen.
  const width = () => options.bare ? 18 : measurePixelText(options.label, 1, 'bold') + (options.picture ? 13 : 0) + (options.after ? measurePixelText(options.after) + 5 : 0) + 10;
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: uiFixed(18), width: uiFixed(width()), shrink: 1, ...options.layout },
    face(element, paint) {
      const { context, art } = paint, r = element.rect, state = stateOf(element, paint), ground = inkOf(element), ink = state.chosen ? CHOSEN_INK : paint.disabled ? uiMixInk(ground.muted, ground.face, .55) : options.bold || paint.hovered ? ground.text : ground.muted;
      plate(context, r, state); const picture = studioPicture(options.picture), font = options.bold || state.chosen ? 'bold' : 'body'; let x = r.x + 5;
      if (picture) { paintStudioPicture(context, art, picture, { x: x - 1, y: r.y + 3, width: 12, height: 12 }, state.chosen ? CHOSEN_INK : paint.disabled ? ink : ground.accent); x += 13; }
      if (options.bare) return;
      const after = options.after ? measurePixelText(options.after) + 5 : 0, text = fitPixelText(options.label, Math.max(0, r.x + r.width - 3 - after - x), 1, font);
      drawPixelText(context, art.pixel, text, x, r.y + 5, { font, color: ink });
      if (options.after) drawPixelText(context, art.pixel, options.after, r.x + r.width - 5 - measurePixelText(options.after), r.y + 5, { color: uiMixInk(ground.muted, ground.face, state.chosen ? 0 : .3) });
    } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}

/** The place where you say what you want: a sunk field that opens the finder. */
export function uiStudioFind(options: { readonly id?: string; readonly label: string; readonly keys?: string; readonly onPress: () => void; readonly layout?: UiStyle }): UiElement {
  return uiButton({ id: options.id, label: options.label, onPress: options.onPress, layout: { height: uiFixed(18), width: uiFixed(150), shrink: 1, ...options.layout },
    face(element, { context, art, hovered, focused }) {
      const r = element.rect, ground = inkOf(element); paintLookField(context, r, { hover: hovered, focused });
      paintStudioPicture(context, art, { icon: 'search' }, { x: r.x + 3, y: r.y + 3, width: 12, height: 12 }, ground.accent);
      const keys = options.keys && r.width > 100 ? measurePixelText(options.keys) + 6 : 0;
      drawPixelText(context, art.pixel, fitPixelText(options.label, r.width - 22 - keys, 1, 'body'), r.x + 17, r.y + 5, { color: hovered ? ground.text : ground.muted });
      if (keys) drawPixelText(context, art.pixel, options.keys!, r.x + r.width - keys + 1, r.y + 5, { color: uiMixInk(ground.muted, ground.face, .35) });
    } });
}

/** A word from the editor on dark glass: what happened, what it means, and what can be done about it. The small sign says how it is. */
export function uiStudioNote(options: { readonly id?: string; readonly state: UiStatusState; readonly icon?: UiKitIconName; readonly title: string; readonly words?: string; readonly width?: number; readonly actions?: readonly UiElement[]; readonly layout?: UiStyle }): UiElement {
  const width = options.width ?? 220, room = width - 30, lines = options.words ? wrapPixelText(options.words, room, 1, 'body').slice(0, 4) : [], head = 14 + lines.length * 9 + 5, foot = options.actions?.length ? 22 : 0;
  return new UiElement({ id: options.id, kind: 'studio-note', label: `${options.title}. ${options.words ?? ''}`, pointerMode: 'capture', props: { ground: 'pane' }, onPointer: () => true,
    style: { display: 'flex', direction: 'column', justify: 'end', width: uiFixed(width), height: uiFixed(head + foot), shrink: 0, ...options.layout },
    children: options.actions?.length ? [uiFlex({ direction: 'row', gap: 4, padding: { left: 24, right: 4, bottom: 4 }, align: 'center' }, options.actions)] : [],
    paint(element, { context, art }) {
      if (!art || art.missingArt) return; const r = element.rect, tone = UI_STATUS_TONES[options.state];
      paintLookPlate(context, r, {});
      const left = r.x + 24, sign = { x: r.x + 6, y: r.y + 4, size: 13 }; context.fillStyle = tone.shade; context.fillRect(sign.x, sign.y, sign.size, sign.size); context.fillStyle = tone.face; context.fillRect(sign.x, sign.y, sign.size, sign.size - 1.5);
      paintUiKitIcon(context, art, options.icon ?? tone.icon as UiKitIconName, sign.x + 1.5, sign.y + 1, tone.glyph);
      drawPixelText(context, art.pixel, fitPixelText(options.title, room, 1, 'bold'), left, r.y + 5, { font: 'bold', color: tone.bright });
      lines.forEach((line, index) => drawPixelText(context, art.pixel, line, left, r.y + 15 + index * 9, { color: UI_GROUNDS.pane.text }));
    } });
}

/** Facts about the tile under the pointer, on a slip of glass. */
export function uiStudioSlip(options: { readonly id?: string; readonly parts: () => readonly string[]; readonly layout?: UiStyle }): UiElement {
  return new UiElement({ id: options.id, kind: 'studio-slip', props: { ground: 'pane' }, style: { width: uiFixed(230), height: uiFixed(14), shrink: 0, ...options.layout },
    paint(element, { context, art }) {
      if (!art) return; const parts = options.parts(), r = element.rect; if (parts.length === 0) return; let x = r.x + 5; const ground = UI_GROUNDS.pane;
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

/** A thing to open, large: its picture in a slot, its name below it. `lines` keeps room for that many lines of the name, so that
 * a long one is not cut and all cards of a row stay alike. */
export function uiStudioCard(options: UiStudioButtonOptions & { readonly words?: string; readonly lines?: number; readonly fit?: UiStudioPictureFit }): UiElement {
  const lines = options.lines ?? 1, foot = 3 + lines * 9 + (options.words ? 10 : 0);
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { width: 'grow', height: uiFixed(74), ...options.layout },
    face(element, { context, art, hovered, focused }) {
      const r = element.rect, ground = UI_GROUNDS.pane, picture = studioPicture(options.picture), chosen = element.props['selected'] === true, room = r.width - 10;
      paintLookSlotFace(context, r, { quality: 'common', hasItem: true, mark: chosen ? 'selected' : hovered || focused ? 'hover' : null });
      if (picture) paintStudioPicture(context, art, picture, { x: r.x + 4, y: r.y + 3, width: r.width - 8, height: r.height - foot - 10 }, ground.accent, options.fit ?? 'contain');
      const line = (text: string, y: number, color: string) => { const shown = fitPixelText(text, room, 1, 'body'); drawPixelText(context, art.pixel, shown, Math.round(r.x + (r.width - measurePixelText(shown, 1, 'body')) / 2), y, { color }); };
      const all = wrapPixelText(options.label, room, 1, 'body'), names = all.length > lines ? [...all.slice(0, lines - 1), all.slice(lines - 1).join(' ')] : all, top = r.y + r.height - foot - 5 + (lines - names.length) * 4.5;
      names.forEach((text, index) => line(text, top + index * 9, chosen ? ground.accent : ground.text)); if (options.words) line(options.words, r.y + r.height - 16, ground.muted);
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
  return new UiElement({ kind: 'studio-gap', style: { width: uiFixed(7), height: uiFixed(options.tall ?? 34), shrink: 0 }, paint(element, { context }) { const r = element.rect; context.fillStyle = INK; context.fillRect(r.x + 3, r.y, .5, r.height); context.fillStyle = BASALT[3]!; context.fillRect(r.x + 3.5, r.y, .5, r.height); } });
}
/** One tool in the strip on top: a tab that opens towards its page. */
export function uiStudioTab(options: UiStudioButtonOptions): UiElement {
  const button = uiButton({ id: options.id, label: options.label, disabled: options.disabled, onPress: options.onPress, layout: { height: 'grow', width: uiFixed(uiTabWidth({ label: options.label }) - 2), shrink: 0, ...options.layout },
    face(element, paint) { const r = element.rect; paintUiTab(paint.context, paint.art, { ...r, y: r.y + (options.chosen ? 0 : -1.5) }, { label: options.label }, options.chosen === true, inkOf(element), paint); } });
  button.setProps({ selected: options.chosen === true }, false); return button;
}
export const UI_STUDIO_ICON = UI_KIT_ICON_SIZE;
