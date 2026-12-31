import { artDetailVersion, artSurfaceDensity, drawArt } from '../../art-density.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import type { UiRect } from '../../geometry.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UI_GROUNDS, UI_STATUS_TONES, uiMixInk, type UiGround, type UiGroundInks, type UiStatusState } from '../skin/grounds.js';
import { paintUiSkin, uiElementGround, uiElementTextContrast, uiSkinFrame, type UiKitArt } from './art.js';

/** The small parts of the redrawn kit: symbols, headings, bars, status strips, cards and tabs. Painters take logical
 * rects; every element version reads the inks of the ground it stands on. */
export const UI_KIT_ICONS = ['gear', 'check', 'cross', 'lever', 'pause', 'warn', 'box', 'wrench', 'lock', 'hourglass', 'play', 'stop', 'plus', 'minus', 'load', 'collect', 'left', 'right', 'up', 'down', 'swap', 'list', 'info', 'bag', 'flame', 'drop', 'turn', 'heat', 'clock', 'dot', 'tools', 'search', 'sort'] as const;
export type UiKitIconName = typeof UI_KIT_ICONS[number];
export const UI_KIT_ICON_SIZE = 10;

type Surface = HTMLCanvasElement | OffscreenCanvas;
const inked = new Map<string, Surface>();
function surface(width: number, height: number): Surface | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas;
}
/** A symbol in one ink. The white art is multiplied by the ink once and kept: there are few symbols and few inks. */
export function paintUiKitIcon(context: CanvasRenderingContext2D, art: UiKitArt, name: UiKitIconName, x: number, y: number, ink: string): void {
  const entry = art.skin.kit[`icon.${name}`], source = entry && uiSkinFrame(entry); if (!entry || !source) return;
  const density = artSurfaceDensity(context, entry.asset.image), key = `${name}:${ink}:${density}:${density === 1 ? 0 : artDetailVersion()}`, size = UI_KIT_ICON_SIZE;
  let canvas = inked.get(key);
  if (!canvas) {
    const made = surface(size * density, size * density), target = made?.getContext('2d') as CanvasRenderingContext2D | null;
    if (!made || !target) { drawArt(context, entry.asset.image, source.x, source.y, size, size, x, y, size, size); return; }
    const draw = () => drawArt(target, entry.asset.image, source.x, source.y, size, size, 0, 0, size, size);
    target.imageSmoothingEnabled = false; target.scale(density, density); draw();
    target.globalCompositeOperation = 'multiply'; target.fillStyle = ink; target.fillRect(0, 0, size, size);
    target.globalCompositeOperation = 'destination-in'; draw();
    if (inked.size > 400) inked.clear();
    inked.set(key, canvas = made);
  }
  context.drawImage(canvas, x, y, size, size);
}
export function uiKitIcon(name: UiKitIconName, options: { readonly ink?: string; readonly label?: string; readonly layout?: UiStyle } = {}): UiElement {
  return new UiElement({ kind: 'kit-icon', label: options.label, props: { icon: name, ink: options.ink }, style: { width: uiFixed(UI_KIT_ICON_SIZE), height: uiFixed(UI_KIT_ICON_SIZE), shrink: 0, ...options.layout },
    paint(element, { context, art }) {
      if (!art || art.missingArt) return; const r = element.rect;
      paintUiKitIcon(context, art, element.props['icon'] as UiKitIconName, r.x + Math.floor((r.width - UI_KIT_ICON_SIZE) / 2), r.y + Math.floor((r.height - UI_KIT_ICON_SIZE) / 2),
        typeof element.props['ink'] === 'string' ? element.props['ink'] : uiElementTextContrast(element).color);
    } });
}

export const UI_BAR_KINDS = ['work', 'fuel', 'heat', 'power', 'water', 'short', 'ready', 'paused', 'needs', 'full', 'trouble', 'waiting', 'off'] as const;
export type UiBarKind = typeof UI_BAR_KINDS[number];
export const UI_BAR_HEIGHT = 5;
/** A bar at one of its two drawn heights (5 or 4). The full bar is drawn once per width and clipped to the value, so a
 * moving bar makes no new surface. `mark` is a line at what is needed. */
export function paintUiBar(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, value: number, kind: UiBarKind = 'work', options: { readonly mark?: number; readonly reversed?: boolean } = {}): void {
  const size = r.height < 5 ? 4 : 5, family = size === 4 ? 'thin' : 'bar', rect = { x: r.x, y: r.y + Math.floor((r.height - size) / 2), width: r.width, height: size };
  if (rect.width < 6) return;
  const skin = art.skin.kit; if (!skin[`${family}.empty`]) return;
  paintUiSkin(context, skin, `${family}.empty`, rect);
  const share = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)), length = share <= 0 ? 0 : Math.max(2, Math.round((rect.width - 2) * share));
  if (length > 0) {
    const from = options.reversed ? rect.x + rect.width - 1 - length : rect.x + 1;
    context.save(); context.beginPath(); context.rect(from, rect.y, length, size); context.clip();
    paintUiSkin(context, skin, `${family}.${kind}`, rect); context.restore();
    if (share < 1) { context.fillStyle = '#fff0d2'; context.fillRect(options.reversed ? from : from + length - .5, rect.y + 1, .5, size - 2); }
  }
  if (options.mark !== undefined && options.mark > 0 && options.mark < 1) { context.fillStyle = '#ffeccb'; context.fillRect(rect.x + 1 + Math.round((rect.width - 2) * options.mark), rect.y, .5, size); }
}

/** Heading of a section: its name, then a rule that ends in a small diamond. */
export const UI_HEADING_HEIGHT = 11;
export function paintUiHeading(context: CanvasRenderingContext2D, art: UiKitArt, ground: UiGroundInks, x: number, y: number, width: number, title: string,
  options: { readonly icon?: UiKitIconName; readonly right?: string } = {}): void {
  let left = x, end = x + width;
  if (options.icon) { paintUiKitIcon(context, art, options.icon, left - 1, y - 1, ground.accent); left += 11; }
  if (options.right) { const w = measurePixelText(options.right); drawPixelText(context, art.pixel, options.right, end - w, y + 1, { color: ground.muted }); end -= w + 5; }
  const text = fitPixelText(title, Math.max(0, end - left), 1, 'bold');
  drawPixelText(context, art.pixel, text, left, y + 1, { font: 'bold', color: ground.accent });
  left += measurePixelText(text, 1, 'bold') + 5;
  if (end - left > 7) { rule(context, ground, left, y + 4, end - left - 4); ruleDiamond(context, end - 2.5, y + 4.25); }
}
function rule(context: CanvasRenderingContext2D, ground: UiGroundInks, x: number, y: number, width: number): void {
  context.fillStyle = ground.line; context.fillRect(x, y, width, .5);
  context.fillStyle = ground.lineLight; context.fillRect(x, y + .5, width, .5);
}
function ruleDiamond(context: CanvasRenderingContext2D, cx: number, y: number): void {
  context.fillStyle = '#c47a30';
  for (const [dy, half] of [[-1.5, .25], [-1, .75], [-.5, 1.25], [0, 1.75], [.5, 1.25], [1, .75], [1.5, .25]] as const) context.fillRect(cx - half, y + dy, half * 2, .5);
  context.fillStyle = '#ffe79a'; context.fillRect(cx - .75, y - .5, 1, .5);
}
/** The rule under a page's centred title: a diamond in its middle. */
export function paintUiHeadingRule(context: CanvasRenderingContext2D, x: number, y: number, width: number, ground: UiGroundInks = UI_GROUNDS.paper): void {
  if (width < 12) return; const cx = Math.floor(x + width / 2);
  rule(context, ground, x, y, cx - 4 - x); rule(context, ground, cx + 4, y, x + width - cx - 4); ruleDiamond(context, cx, y + .25);
}
export function uiHeading(title: string, options: { readonly icon?: UiKitIconName; readonly right?: string; readonly id?: string; readonly layout?: UiStyle } = {}): UiElement {
  return new UiElement({ id: options.id, kind: 'heading', label: title, props: { text: title, right: options.right }, style: { height: uiFixed(UI_HEADING_HEIGHT), alignSelf: 'stretch', shrink: 0, ...options.layout },
    measure(element) { const width = measurePixelText(String(element.props['text']), 1, 'bold') + (options.icon ? 11 : 0); return { min: { width: 0, height: UI_HEADING_HEIGHT }, preferred: { width, height: UI_HEADING_HEIGHT } }; },
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect, right = element.props['right'];
      paintUiHeading(context, art, uiElementGround(element) ?? UI_GROUNDS.paper, r.x, r.y, r.width, String(element.props['text']), { icon: options.icon, right: typeof right === 'string' ? right : undefined });
    } });
}

/** A line of a list under the pointer, or the chosen one: a light wash, and an edge that marks the choice. */
export function paintUiRowWash(context: CanvasRenderingContext2D, r: UiRect, state: { readonly selected?: boolean; readonly hovered?: boolean; readonly focused?: boolean }, ground: UiGroundInks = UI_GROUNDS.paper): void {
  if (!state.selected && !state.hovered && !state.focused) return;
  context.fillStyle = uiMixInk(ground.face, ground.dark ? ground.accent : ground.line, state.selected ? .24 : .13); context.fillRect(r.x, r.y, r.width, r.height);
  if (state.selected) { context.fillStyle = '#c47a30'; context.fillRect(r.x, r.y, 1.5, r.height); context.fillStyle = '#ffd77e'; context.fillRect(r.x, r.y, .5, r.height); }
  if (state.focused) { context.fillStyle = ground.accent; context.fillRect(r.x + 2, r.y + r.height - 1, Math.max(0, r.width - 2), .5); }
}
/** The kit's box with its tick, 12 by 12. */
export function paintUiCheck(context: CanvasRenderingContext2D, art: UiKitArt, x: number, y: number, on: boolean): void {
  if (!art.missingArt) paintUiSkin(context, art.skin.kit, `checkbox.${on ? 'on' : 'off'}`, { x, y, width: 12, height: 12 });
}

/** The name of a ground in the drawn skins. The glass of the editor sinks its cards and cuts its tabs as all glass does. */
const groundName = (inks: UiGroundInks): UiGround => inks === UI_GROUNDS.pane ? 'glass' : (Object.keys(UI_GROUNDS) as UiGround[]).find(name => UI_GROUNDS[name] === inks) ?? 'paper';
export type UiCardKind = 'sunk' | 'plank' | 'paper';
/** A part of a page of its own: sunk into the ground (values, lists), a raised plank, or a slip of paper. */
export function uiCard(options: { readonly id?: string; readonly kind?: UiCardKind; readonly title?: string; readonly icon?: UiKitIconName; readonly right?: string; readonly ground?: UiGround; readonly layout?: UiStyle; readonly children?: readonly UiElement[] }): UiElement {
  const kind = options.kind ?? 'sunk';
  return new UiElement({ id: options.id, kind: 'card', ...(kind === 'paper' || options.ground ? { props: { ground: kind === 'paper' ? 'paper' : options.ground } } : {}),
    style: { display: 'flex', direction: 'column', gap: 4, padding: { left: 6, right: 6, top: 4, bottom: 6 }, shrink: 0, ...options.layout },
    children: [...(options.title ? [uiHeading(options.title, { icon: options.icon, right: options.right })] : []), ...(options.children ?? [])],
    paint(element, { context, art }) {
      if (!art || art.missingArt) return;
      const below = element.parent ? uiElementGround(element.parent) ?? UI_GROUNDS.paper : UI_GROUNDS.paper;
      paintUiSkin(context, art.skin.kit, kind === 'paper' ? `card.paper.${below.dark ? 'dark' : 'light'}` : `card.${kind}.${groundName(options.ground ? UI_GROUNDS[options.ground] : below)}`, element.rect);
    } });
}
/** The face behind text on a sunk card. */
export const uiSunkFace = (ground: UiGroundInks): string => ground.dark ? uiMixInk(ground.face, '#0a0408', .36) : uiMixInk(ground.face, ground.line, .2);

/** A fact: its symbol, its quiet name and its value at the end of the line. */
export function uiFact(options: { readonly id?: string; readonly icon?: UiKitIconName; readonly name: string; readonly value: string; readonly tone?: 'text' | 'good' | 'bad' | 'warn' | 'accent'; readonly layout?: UiStyle }): UiElement {
  return new UiElement({ id: options.id, kind: 'fact', label: `${options.name}: ${options.value}`, props: { name: options.name, value: options.value, factTone: options.tone ?? 'text' },
    style: { height: uiFixed(12), alignSelf: 'stretch', shrink: 0, ...options.layout },
    measure(element) { const width = measurePixelText(String(element.props['name'])) + measurePixelText(String(element.props['value']), 1, 'bold') + (options.icon ? 13 : 0) + 8; return { min: { width: 0, height: 12 }, preferred: { width, height: 12 } }; },
    paint(element, { context, art }) {
      if (!art) return; const r = element.rect, ground = uiElementGround(element) ?? UI_GROUNDS.paper; let left = r.x;
      if (options.icon) { paintUiKitIcon(context, art, options.icon, left, r.y + 1, ground.accent); left += 13; }
      const value = String(element.props['value']), width = measurePixelText(value, 1, 'bold');
      drawPixelText(context, art.pixel, fitPixelText(String(element.props['name']), Math.max(0, r.x + r.width - width - 4 - left), 1, 'body'), left, r.y + 2, { color: ground.muted });
      drawPixelText(context, art.pixel, value, r.x + r.width - width, r.y + 2, { font: 'bold', color: ground[element.props['factTone'] as 'text'] });
    } });
}

/** Paints a status strip: the badge with its symbol, and the strip's own ground for what the caller writes on it. */
export function paintUiStrip(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, state: UiStatusState, dark: boolean, icon?: UiKitIconName): void {
  paintUiSkin(context, art.skin.kit, `strip.${state}.${dark ? 'dark' : 'light'}`, r);
  const tone = UI_STATUS_TONES[state];
  paintUiKitIcon(context, art, icon ?? tone.icon as UiKitIconName, r.x + 4, r.y + Math.floor((r.height - UI_KIT_ICON_SIZE) / 2), tone.glyph);
}

export const UI_TAB_HEIGHT = 17;
export interface UiTabFace { readonly label?: string; readonly icon?: UiKitIconName }
export function uiTabWidth(tab: UiTabFace): number { return (tab.icon ? 12 : 0) + (tab.label ? measurePixelText(tab.label, 1, 'bold') : 0) + 13; }
/** One folder tab. The chosen tab has the colour of its page and joins it; the others stand behind the line. */
export function paintUiTab(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, tab: UiTabFace, chosen: boolean, ground: UiGroundInks, state: { readonly hovered?: boolean; readonly focused?: boolean; readonly disabled?: boolean } = {}): void {
  const face = { x: r.x, y: r.y + r.height - UI_TAB_HEIGHT, width: r.width, height: UI_TAB_HEIGHT };
  paintUiSkin(context, art.skin.kit, `tab.${groundName(ground)}.${chosen ? 'on' : 'off'}`, face);
  const font = chosen ? 'bold' : 'body', ink = state.disabled ? uiMixInk(ground.muted, ground.face, .35) : chosen ? ground.text : ground.dark ? state.hovered ? ground.text : ground.muted : state.hovered ? ground.accent : '#5a2c1c';
  const label = fitPixelText(tab.label ?? '', Math.max(0, r.width - (tab.icon ? 18 : 8)), 1, font), textWidth = label ? measurePixelText(label, 1, font) : 0, width = textWidth + (tab.icon ? label ? 12 : 10 : 0);
  let x = face.x + Math.floor((face.width - width) / 2); const middle = face.y + (chosen ? 8 : 10);
  if (tab.icon) { paintUiKitIcon(context, art, tab.icon, x, middle - 5, chosen ? ground.accent : ink); x += 12; }
  if (label) drawPixelText(context, art.pixel, label, x, middle - 3, { font, color: ink });
  if (state.focused) { context.fillStyle = ground.accent; context.fillRect(face.x + 6, middle + 5, Math.max(0, face.width - 12), 1); }
}
/** The line tabs stand on; the chosen tab breaks it. */
export function paintUiTabLine(context: CanvasRenderingContext2D, r: UiRect, ground: UiGroundInks): void {
  context.fillStyle = ground.dark ? ground.edge : '#4a2620'; context.fillRect(r.x, r.y + r.height - 1, r.width, .5);
  context.fillStyle = ground.dark ? ground.line : '#fffaf0'; context.fillRect(r.x, r.y + r.height - .5, r.width, .5);
}
