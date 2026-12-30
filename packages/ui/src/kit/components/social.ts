import { sentenceCase } from '../../wording.js';
import { artDetailVersion, artSurfaceDensity, drawArt } from '../../art-density.js';
import { containsPoint, type UiRect } from '../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText, wrapPixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import type { LoadedAsset } from '../../assets.js';
import type { UiKitArt } from './art.js';
import { atlasFrames } from '../../sprite.js';
import type { UiLoadedSkinFamily } from '../skin/load.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { paintUiSkin, uiElementGround, uiSkinFrame } from './art.js';
import { UI_TAB_HEIGHT, paintUiKitIcon, paintUiTab, uiTabWidth, type UiKitIconName } from './parts.js';
import { uiButton } from './button.js';
import { uiFlex } from './layout.js';
import { UI_TEXT_METRICS } from '../tokens.js';
import { uiRichText, uiText, uiTextLines } from './text.js';
import { uiGlyphButton } from './window.js';
import type { UiTextLinkTarget } from '../../design-system/rich-text.js';

const INK = '#3f2832', MUTED = '#7a4632';

type Press = (event: Parameters<NonNullable<UiElement['hooks']['onPointer']>>[0], element: UiElement) => boolean;
/** Release-inside activation shared by the custom controls in this module. */
function pressHooks(onPress: () => void, enabled: () => boolean = () => true): { onPointer: Press; onKey: (event: { readonly key: string; readonly repeat?: boolean }) => boolean; readonly pressed: () => boolean } {
  let pressed = false;
  return {
    onPointer(event, element) {
      if (!enabled()) { pressed = false; return false; }
      if (event.type === 'down' && event.button === 0) { pressed = true; event.capture(); element.invalidateRoot?.(false); return true; }
      if (event.type === 'up' && pressed) { pressed = false; event.release(); element.invalidateRoot?.(false); if (containsPoint(element.clip, event.point)) onPress(); return true; }
      if (event.type === 'cancel') { pressed = false; event.release(); element.invalidateRoot?.(false); return true; }
      return pressed;
    },
    onKey(event) { if (!enabled() || (event.key !== 'Enter' && event.key !== ' ')) return false; if (!event.repeat) onPress(); return true; },
    pressed: () => pressed,
  };
}

export interface UiFolderTab { readonly id: string; readonly label: string; readonly icon?: UiKitIconName }
/** A row of labelled folder tabs sitting on a page edge; the current tab stands raised. */
export function uiFolderTabs(options: { readonly id?: string; readonly tabs: readonly UiFolderTab[]; readonly active: string; readonly onSelect: (id: string) => void }): UiElement {
  return uiFlex({ id: options.id, direction: 'row', gap: 0, align: 'end', shrink: 0 }, options.tabs.map(tab => {
    const hooks = pressHooks(() => options.onSelect(tab.id));
    return new UiElement({ id: options.id ? `${options.id}.${tab.id}` : undefined, kind: 'tab', label: tab.label, focusable: true, pointerMode: 'capture', props: { selected: tab.id === options.active },
      style: { width: uiFixed(uiTabWidth(tab)), height: uiFixed(UI_TAB_HEIGHT), shrink: 0 }, ...hooks,
      paint(element, { context, art, hovered, focused }) {
        if (!art) return;
        paintUiTab(context, art, element.rect, tab, tab.id === options.active, uiElementGround(element) ?? UI_GROUNDS.paper, { hovered, focused });
      } });
  }));
}

/** Whether a choice of one line has room for all its words; if not, they end in dots. */
export const uiChoiceFits = (label: string, width: number, marked = false): boolean => measurePixelText(label, 1, UI_TEXT_METRICS.body.font) <= width - 24 - (marked ? CHOICE_MARK.room : 0) - 8;

/** A small sign before the words of a choice: a quest mark, or a tick for what is done. It is as high as the words and keeps their distance. */
export type UiChoiceMark = 'check' | LoadedAsset;
const CHOICE_MARK = { size: 10, room: 13 } as const;
function paintChoiceMark(context: CanvasRenderingContext2D, art: UiKitArt, mark: UiChoiceMark, x: number, y: number, ink: string): void {
  if (mark === 'check') { paintUiKitIcon(context, art, 'check', x, y, ink); return; }
  const frame = atlasFrames(mark.metadata, Object.keys(mark.metadata.animations)[0] ?? 'base')[0];
  if (frame) drawArt(context, mark.image, frame.x, frame.y, frame.width, frame.height, x, y, CHOICE_MARK.size, CHOICE_MARK.size);
}

/** A dialogue or menu choice: the peach button face, a number key badge and left-set wording. A note stands at its right end, or below the words where there is no room; it needs `wrap`. */
export function uiChoiceButton(options: { readonly id?: string; readonly icon?: UiKitIconName; readonly index?: number; readonly mark?: UiChoiceMark; readonly wrap?: boolean; readonly label: string; readonly note?: string; readonly tone?: 'primary' | 'success' | 'danger'; /** The one that is open beside the window. */ readonly chosen?: boolean; readonly disabled?: boolean; readonly onPress: () => void; readonly layout?: UiStyle }): UiElement {
  const leading = (options.index !== undefined ? 24 : options.icon ? 21 : 8) + (options.mark ? CHOICE_MARK.room : 0);
  const trailing = 8;
  const { lineHeight } = UI_TEXT_METRICS.body;
  const wrappedLines = (label: string, width: number) => uiTextLines(label, width - leading - trailing, 'body');
  const { note } = options, wide = (text: string): number => measurePixelText(text, 1, UI_TEXT_METRICS.body.font);
  const beside = (label: string, width: number): boolean => note === undefined || leading + wide(label) + 16 + wide(note) + trailing <= width;
  const wordLines = (label: string, width: number): number => beside(label, width) ? wrappedLines(label, width).length : wrappedLines(label, width).length + wrappedLines(note!, width).length;
  const hooks = pressHooks(options.onPress, () => node.disabled !== true);
  const node: UiElement = new UiElement({ id: options.id, kind: 'button', label: [options.index !== undefined ? `${options.index}. ${options.label}` : options.label, note].filter(Boolean).join(' - '), focusable: true, disabled: options.disabled, pointerMode: 'capture',
    props: { tone: options.tone ?? 'primary', buttonSurface: true, label: options.label }, style: { height: options.wrap ? 'fit' : uiFixed(18), alignSelf: 'stretch', shrink: 0, ...options.layout }, ...hooks,
    measure: options.wrap ? (element, available) => {
      const height = wordLines(String(element.props['label'] ?? options.label), available.width) * lineHeight + 10;
      return { min: { width: 0, height }, preferred: { width: available.width, height } };
    } : undefined,
    paint(element, { context, art, hovered, focused }) {
      if (!art) return;
      // Label and tone are live props so hosts can relabel a retained button.
      const tone = (element.props['tone'] as 'primary' | 'success' | 'danger' | undefined) ?? 'primary', label = String(element.props['label'] ?? options.label);
      // A tall row for a finger still shows a compact button, in its middle.
      const words = options.wrap ? wordLines(label, element.rect.width) : 1, tall = Math.min(Math.max(24, words * lineHeight + 10), element.rect.height), r = { ...element.rect, y: element.rect.y + Math.floor((element.rect.height - tall) / 2), height: tall };
      const state = element.disabled ? 'disabled' : hooks.pressed() ? 'pressed' : 'idle', drop = hooks.pressed() ? 1 : 0;
      paintUiSkin(context, art.skin.button, `${element.disabled ? 'muted' : options.chosen ? 'warning' : tone}.md.chamfered.${state}`, r);
      if (options.chosen) paintUiKitIcon(context, art, 'right', r.x + r.width - 16, r.y + Math.floor((r.height - 12) / 2), INK);
      const ink = tone === 'primary' && !element.disabled ? INK : '#fff6e0';
      const text = label;
      const inside = beside(label, r.width), below = note === undefined || inside ? [] : wrappedLines(note, r.width);
      const lines = options.wrap ? [...wrappedLines(text, r.width), ...below]
        : [fitPixelText(text, r.width - leading - trailing, 1, art.pixel.font)];
      const labelY = r.y + Math.floor((r.height - 8 - (lines.length - 1) * lineHeight) / 2) + drop;
      let x = r.x + 8;
      if (options.index !== undefined) { drawPixelText(context, art.pixel, `${options.index}.`, x, labelY, { font: 'bold', color: tone === 'primary' && !element.disabled ? '#7a2c1c' : ink }); x += 16; }
      else if (options.icon) { paintUiKitIcon(context, art, options.icon, x, labelY - 1, tone === 'primary' && !element.disabled ? '#7a2c1c' : ink); x += 13; }
      if (options.mark) { paintChoiceMark(context, art, options.mark, x, labelY - 1, tone === 'primary' && !element.disabled ? '#7a2c1c' : ink); x += CHOICE_MARK.room; }
      const soft = tone === 'primary' && !element.disabled ? '#7a2c1c' : ink;
      for (const [i, line] of lines.entries()) drawPixelText(context, art.pixel, line, x, labelY + i * lineHeight, { color: i < lines.length - below.length ? ink : soft });
      if (note !== undefined && inside) drawPixelText(context, art.pixel, note, r.x + r.width - trailing - wide(note), labelY, { color: soft });
      if ((hovered || focused) && !element.disabled) paintUiSkin(context, art.skin.button, `outline.md.chamfered.${state}.${focused ? 'white' : 'gold'}`, r);
    } });
  return node;
}

/** A framed portrait well for dialogue and trade partners. */
export function uiPortraitWell(options: { readonly label: string; readonly size?: number; readonly paint: (context: CanvasRenderingContext2D, bounds: UiRect) => void }): UiElement {
  const size = options.size ?? 52;
  return new UiElement({ kind: 'portrait', label: options.label, style: { width: uiFixed(size), height: uiFixed(size + 3), shrink: 0 },
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect;
      paintUiSkin(context, art.skin.frame, 'thin', r);
      context.save(); context.beginPath(); context.rect(r.x + 4, r.y + 4, r.width - 8, r.height - 11); context.clip();
      options.paint(context, { x: r.x + 4, y: r.y + 4, width: r.width - 8, height: r.height - 11 }); context.restore();
    } });
}

/** NPC conversation body: portrait, flowing text and numbered choices (number keys pick them). */
export function uiDialogueBody(options: { readonly speaker: string; readonly body: string; readonly choices: readonly { readonly id: string; readonly label: string; readonly tone?: 'primary' | 'success' | 'danger' }[];
  readonly portrait: (context: CanvasRenderingContext2D, bounds: UiRect) => void; readonly onChoose: (id: string) => void; readonly onLink?: (target: UiTextLinkTarget) => void; readonly width?: number }): UiElement {
  const width = options.width ?? 320;
  const text = uiRichText(options.body, { wrap: true, onLink: options.onLink, layout: { width: uiFixed(width - 52 - 8) } });
  // Dialogue is speech: the body and the player's numbered replies keep their authored case inside caps windows.
  return new UiElement({ kind: 'dialogue', label: `${options.speaker} says`, style: { display: 'flex', direction: 'column', gap: 8, width: uiFixed(width) },
    children: [uiFlex({ direction: 'row', gap: 8, align: 'start' }, [uiPortraitWell({ label: options.speaker, paint: options.portrait }), text]),
      uiFlex({ direction: 'column', gap: 2, alignSelf: 'stretch' }, options.choices.map((choice, index) => uiChoiceButton({ id: `dialogue.choice.${choice.id}`, index: index + 1, label: choice.label, tone: choice.tone, onPress: () => options.onChoose(choice.id) })))],
    onKey(event) { const index = Number(event.key) - 1; const choice = options.choices[index]; if (!choice || event.repeat) return false; options.onChoose(choice.id); return true; } });
}

/** Minus / count / plus with authored glyph buttons; Arrow keys step by one, Page keys by ten. */
export function uiQuantityStepper(options: { readonly id?: string; readonly value: number; readonly max: number; readonly onChange: (value: number) => void }): UiElement {
  const set = (value: number) => options.onChange(Math.max(0, Math.min(options.max, value)));
  const count = new UiElement({ kind: 'text', label: `Quantity ${options.value}`, style: { width: uiFixed(20), height: uiFixed(16) },
    paint(element, { context, art }) { if (!art) return; const text = String(options.value), w = measurePixelText(text, 1, art.pixel.font); drawPixelText(context, art.pixel, text, element.rect.x + Math.floor((20 - w) / 2), element.rect.y + 5, { color: options.value ? INK : MUTED }); } });
  return new UiElement({ id: options.id, kind: 'stepper', label: 'Quantity', style: { display: 'flex', direction: 'row', align: 'center', gap: 0, shrink: 0 },
    children: [uiGlyphButton({ glyph: 'glyph.minus', chrome: 'none', label: 'Fewer', disabled: options.value <= 0, onPress: () => set(options.value - 1) }), count,
      uiGlyphButton({ glyph: 'glyph.plus', chrome: 'none', label: 'More', disabled: options.value >= options.max, onPress: () => set(options.value + 1) })],
    onKey(event) {
      const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[event.key]; if (!step) return false;
      set(options.value + step); return true;
    } });
}

/** Classic settings inks: brown labels, a lighter brown for hints and a greyed brown for reserved rows. */
export const UI_SETTINGS_INKS = Object.freeze({ label: '#6b4428', hint: '#8c5d3a', muted: '#8c6c54' });
/** Settings line: label (and optional hint) on the left, its control on the right. */
export function uiSettingRow(label: string, control: UiElement, hint?: string, options: { readonly muted?: boolean; readonly wrap?: boolean } = {}): UiElement {
  const note = hint;
  const text = options.wrap ? uiFlex({ width: 'grow', gap: 2 }, [
    uiText(label, { wrap: true, layout: { width: 'grow' } }).setProps({ ink: options.muted ? UI_SETTINGS_INKS.muted : UI_SETTINGS_INKS.label }),
    ...(note ? [uiText(note, { wrap: true, layout: { width: 'grow' } }).setProps({ ink: UI_SETTINGS_INKS.hint })] : []),
  ]) : new UiElement({ kind: 'text', label, style: { grow: 1, height: uiFixed(note ? 20 : 18) },
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect;
      drawPixelText(context, art.pixel, fitPixelText(label, r.width, 1, art.pixel.font), r.x, r.y + (note ? 1 : 6), { color: options.muted ? UI_SETTINGS_INKS.muted : UI_SETTINGS_INKS.label });
      if (note) drawPixelText(context, art.pixel, fitPixelText(note, r.width, 1, art.pixel.font), r.x, r.y + 11, { color: UI_SETTINGS_INKS.hint });
    } });
  return new UiElement({ kind: 'setting-row', label, style: { display: 'flex', direction: 'row', gap: 8, align: 'center', alignSelf: 'stretch', padding: { top: 2, bottom: 2 }, shrink: 0 },
    children: [text, control] });
}

/** A reserved setting's current value, sunk into the page: something to read, not to press. */
export function uiSettingValue(value: string, options: { readonly width?: number } = {}): UiElement {
  return new UiElement({ kind: 'button', label: value, disabled: true, props: { disabled: true },
    style: { width: uiFixed(options.width ?? 132), height: uiFixed(18), shrink: 0 },
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect;
      paintUiSkin(context, art.skin.kit, 'card.sunk.paper', { ...r, y: r.y + 1, height: r.height - 2 });
      const text = fitPixelText(value, r.width - 12, 1, art.pixel.font), width = measurePixelText(text, 1, art.pixel.font);
      drawPixelText(context, art.pixel, text, r.x + Math.floor((r.width - width) / 2), r.y + 6, { color: UI_GROUNDS.paper.muted });
    } });
}

/** A tab at the side of its page. The chosen one has the page's colour and runs into it (the page opens its rim there:
 * `paintUiSideTabJoin`); the others stand back, sunk. With `standalone` it is an ordinary amber button in the column. */
export function uiMenuTab(options: { readonly id?: string; readonly label: string; readonly icon?: UiKitIconName; readonly active: boolean | (() => boolean); readonly onPress: () => void; readonly width?: number; readonly height?: number; readonly standalone?: boolean; /** Symbol only, for narrow screens; the label stays the accessible name. */ readonly iconOnly?: boolean }): UiElement {
  const hooks = pressHooks(options.onPress), active = () => typeof options.active === 'function' ? options.active() : options.active;
  return new UiElement({ id: options.id, kind: 'tab', label: options.label, focusable: true, pointerMode: 'capture', props: { selected: active() },
    style: { width: uiFixed(options.width ?? (options.iconOnly ? 24 : 106)), height: uiFixed(options.height ?? 20), shrink: 0 }, ...hooks,
    // A live active state keeps the tab (and its focus) while the selection moves.
    onArrange(element) { const now = active(); if (element.props['selected'] !== now) element.setProps({ selected: now }, false); },
    paint(element, { context, art, hovered, focused }) {
      if (!art) return;
      const current = active(), ground = uiElementGround(element) ?? UI_GROUNDS.paper, down = hooks.pressed(), height = Math.min(element.rect.height, options.standalone ? 18 : 22);
      const r = { ...element.rect, y: element.rect.y + Math.floor((element.rect.height - height) / 2), height };
      let ink = current ? ground.text : hovered || focused ? ground.accent : ground.muted, middle = r.y + Math.floor(r.height / 2);
      if (options.standalone) { const state = down ? 'pressed' : 'idle'; paintUiSkin(context, art.skin.button, `neutral.md.chamfered.${state}`, r); if (hovered || focused) paintUiSkin(context, art.skin.button, `outline.md.chamfered.${state}.${focused ? 'white' : 'gold'}`, r); ink = '#1c0e1b'; middle += down ? 0 : -1; }
      else {
        // One pixel past its own end, so the page's rim closes the card.
        context.save(); context.beginPath(); context.rect(r.x, r.y, r.width, r.height); context.clip();
        paintUiSkin(context, art.skin.kit, current ? 'card.paper.light' : 'card.sunk.paper', { x: r.x + (current ? 0 : 3), y: r.y, width: r.width + 6 - (current ? 0 : 3), height: r.height }); context.restore();
      }
      const text = options.iconOnly ? '' : fitPixelText(options.label, r.width - 26, 1, current ? 'bold' : 'body');
      const wide = text ? measurePixelText(text, 1, current ? 'bold' : 'body') : 0;
      const left = options.iconOnly ? r.x + Math.floor((r.width - 10) / 2) : options.standalone ? r.x + Math.floor((r.width - wide - 13) / 2) : r.x + 8;
      if (options.icon) paintUiKitIcon(context, art, options.icon, left, middle - 5, current && !options.standalone ? ground.accent : ink);
      if (text) drawPixelText(context, art.pixel, text, left + (options.icon ? 14 : 0), middle - 3, { font: current || options.standalone ? 'bold' : 'body', color: ink });
      if (focused && !options.standalone) { context.fillStyle = ground.accent; context.fillRect(r.x + 8, r.y + r.height - 4, Math.max(0, r.width - 16), 1); }
    } });
}
/** Opens the page's left rim where the chosen side tab meets it. Call it while painting the page. */
export function paintUiSideTabJoin(context: CanvasRenderingContext2D, page: UiRect, tab: UiElement | undefined, face: string): void {
  if (!tab || !tab.visible || tab.clip.height < 6) return;
  const height = Math.min(tab.rect.height, 22), y = tab.rect.y + Math.floor((tab.rect.height - height) / 2);
  const top = Math.max(y + 1, tab.clip.y), bottom = Math.min(y + height - 2, tab.clip.y + tab.clip.height);
  if (bottom > top) { context.fillStyle = face; context.fillRect(page.x, top, 2, bottom - top); }
}

const creamGlyphs = new Map<string, CanvasImageSource>();
/** The authored glyph's pixels re-inked cream, for legibility on saturated button faces. */
function creamGlyph(display: CanvasRenderingContext2D, family: UiLoadedSkinFamily, key: string): CanvasImageSource | null {
  const entry = family[key], source = entry && uiSkinFrame(entry); if (!entry || !source) return null;
  const density = artSurfaceDensity(display, entry.asset.image), size = 16 * density, name = density === 1 ? key : `${key}:${density}:${artDetailVersion()}`;
  const cached = creamGlyphs.get(name); if (cached) return cached;
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: size, height: size }) : null;
  const context = canvas?.getContext('2d') as CanvasRenderingContext2D | null | undefined; if (!canvas || !context) return null;
  if (density > 1) context.scale(density, density);
  drawArt(context, entry.asset.image, source.x, source.y, 16, 16, 0, 0, 16, 16);
  context.globalCompositeOperation = 'source-in'; context.fillStyle = '#fff6e0'; context.fillRect(0, 0, 16, 16);
  creamGlyphs.set(name, canvas as CanvasImageSource); return canvas as CanvasImageSource;
}

/** Square mute toggle: green with the live speaker or note, red with the struck-out one when muted. */
export function uiMuteButton(options: { readonly id?: string; readonly label: string; readonly kind: 'sound' | 'music'; readonly muted: boolean | (() => boolean); readonly onToggle: () => void }): UiElement {
  const muted = () => typeof options.muted === 'function' ? options.muted() : options.muted;
  const hooks = pressHooks(options.onToggle);
  return new UiElement({ id: options.id, kind: 'button', label: `${muted() ? 'Unmute' : 'Mute'} ${options.label}`, focusable: true, pointerMode: 'capture', props: { tone: muted() ? 'danger' : 'success', buttonSurface: true, label: muted() ? 'Unmute' : 'Mute' },
    style: { width: uiFixed(20), height: uiFixed(20), shrink: 0 }, ...hooks,
    paint(element, { context, art, hovered, focused }) {
      if (!art) return; const r = element.rect, face = { x: r.x + Math.floor((r.width - 16) / 2), y: r.y + Math.floor((r.height - 16) / 2), width: 16, height: 16 }, state = hooks.pressed() ? 'pressed' : 'idle';
      const off = muted(); paintUiSkin(context, art.skin.button, `${off ? 'danger' : 'success'}.sm.square.${state}`, face);
      const glyph = creamGlyph(context, art.skin.icon, `audio.${options.kind}.success`); if (glyph) context.drawImage(glyph, face.x, face.y + (hooks.pressed() ? 1 : 0), 16, 16);
      if (off) { context.fillStyle = '#fff6e0'; for (let i = 0; i < 10; i++) context.fillRect(face.x + 3 + i, face.y + 3 + i, 1, 1); }
      if (hovered || focused) paintUiSkin(context, art.skin.button, `outline.sm.square.${state}.${focused ? 'white' : 'gold'}`, face);
    } });
}

/** Reward offer on the dark item frame, rimmed by rarity: label in quality ink, name, effect and its price. */
export function uiOfferCard(options: { readonly rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'; readonly name: string; readonly effect: string; readonly price: string; readonly affordable: boolean; readonly hotkey?: string; readonly onBuy: () => void;
  /** Card and buy-button ids; `disabled` locks an affordable offer (for example while a choice is pending). */
  readonly id?: string; readonly buyId?: string; readonly disabled?: boolean;
  /** Replaces the price on an affordable button, such as `Choose` for a free boon. */
  readonly buyLabel?: string; readonly layout?: UiStyle }) {
  const inks = { common: '#b7aa91', uncommon: '#63c74d', rare: '#5a8ee0', epic: '#b56be0', legendary: '#f6b83f' } as const;
  const line = (text: string, ink: string) => new UiElement({ kind: 'text', label: text, props: { text, ink }, style: { alignSelf: 'stretch', shrink: 0 },
    measure(_element, available) { const rows = wrapPixelText(text, available.width).length; return { min: { width: 0, height: rows * 10 }, preferred: { width: available.width, height: rows * 10 } }; },
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect;
      wrapPixelText(text, r.width).forEach((row, index) => drawPixelText(context, art.pixel, row, r.x, r.y + index * 10, { color: ink }));
    } });
  const buy = uiButton({ id: options.buyId, tone: 'primary', disabled: !options.affordable || options.disabled,
    label: options.affordable ? options.buyLabel ?? options.price : `Needs ${options.price}`,
    ariaLabel: options.buyLabel ? `${options.buyLabel} ${options.name}` : `Buy ${options.name} for ${options.price}`,
    layout: { height: uiFixed(18), alignSelf: 'stretch' }, onPress: () => options.onBuy?.() });
  const card = new UiElement({ id: options.id, kind: 'offer-card', label: `${options.rarity} ${options.name}`, props: { itemInks: true }, style: { display: 'flex', direction: 'column', gap: 4, padding: 6, width: uiFixed(116), height: uiFixed(104), shrink: 0, ...options.layout },
    // A growing spacer keeps every card's price button on the same baseline.
    children: [line(`${options.hotkey ? `${options.hotkey}  ` : ''}${sentenceCase(options.rarity)}`, inks[options.rarity]), line(options.name, '#f4f1e8'), line(options.effect, '#a9a3b8'), uiFlex({ grow: 1 }, []), buy],
    paint(element, { context, art }) { if (art) paintUiSkin(context, art.skin.frame, `tooltip_dark.${options.rarity}`, element.rect); } });
  return Object.assign(card, { buy });
}
