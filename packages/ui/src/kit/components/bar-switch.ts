import { artDetailVersion, artSurfaceDensity, markCanvasDensity } from '../../art-density.js';
import { containsPoint, type UiRect } from '../../geometry.js';
import { drawPixelText } from '../../pixel-ui.js';
import { fill, uiPixelGrid } from './unit-frame-parts.js';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import { paintUiSkin, type UiKitArt } from './art.js';

/** The item bar is the first bar. The spell bars after it take only spells. */
export type UiBarFace = 'item' | 'spell';
/** The hue of a spell bar: the slot's own drawing in night blue. */
const SPELL_HUE = '#646a9c';
const faces = new WeakMap<object, Map<string, CanvasImageSource>>();
function scratch(width: number, height: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas;
}
/** The slot of a spell bar: the shape everyone knows, in another material, with a small star while it is empty. */
export function paintUiSpellSlotFace(context: CanvasRenderingContext2D, skin: UiKitArt['skin']['slot'], r: UiRect, empty: boolean): void {
  const entry = skin['slot.idle.0'], image = entry?.asset.image; if (!entry || !image) return;
  const density = artSurfaceDensity(context, image), key = `${density}:${artDetailVersion()}`;
  let kept = faces.get(image as object); if (!kept) { kept = new Map(); faces.set(image as object, kept); }
  let face = kept.get(key);
  if (!face) {
    const canvas = scratch(28 * density, 31 * density), pen = canvas?.getContext('2d') as CanvasRenderingContext2D | null | undefined; if (!canvas || !pen) { paintUiSkin(context, skin, 'slot.idle.0', r); return; }
    const all = { x: 0, y: 0, width: 28, height: 31 };
    pen.imageSmoothingEnabled = false; pen.scale(density, density); paintUiSkin(pen, skin, 'slot.idle.0', all);
    // Only the hue changes: light, shade and edges stay those of the drawing.
    pen.globalCompositeOperation = 'color'; pen.fillStyle = SPELL_HUE; pen.fillRect(0, 0, 28, 31);
    pen.globalCompositeOperation = 'destination-in'; paintUiSkin(pen, skin, 'slot.idle.0', all);
    kept.clear(); face = canvas as CanvasImageSource; markCanvasDensity(face, density); kept.set(key, face);
  }
  context.save(); context.imageSmoothingEnabled = false; context.drawImage(face, r.x, r.y, r.width, r.height); context.restore();
  if (empty) paintStar(context, r.x + r.width / 2, r.y + r.height / 2 - 1.5, r.width / 28);
}
function paintStar(context: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  uiPixelGrid(context); const put = (left: number, top: number, width: number, height: number, ink: string) => fill(context, x + left * scale, y + top * scale, width * scale, height * scale, ink);
  for (let step = 0; step < 8; step++) { const long = 4 - step / 2, half = step < 5 ? .25 : step < 7 ? .5 : 1; put(-half, -long, half * 2, .5, '#4a5388'); put(-half, long - .5, half * 2, .5, '#4a5388'); put(-long, -half, .5, half * 2, '#4a5388'); put(long - .5, -half, .5, half * 2, '#4a5388'); }
  put(-1, -1, 2, 2, '#7a86c8');
}

/** Wood for the item bar, night blue for a spell bar. */
const INKS = {
  item: { rim: '#2a1016', light: '#e0a06a', face: '#b06a40', shade: '#7c4030', well: '#2c1a1e', arrow: '#fff0cf', number: '#ffe6b0' },
  spell: { rim: '#0e0e2a', light: '#a4abd8', face: '#666da4', shade: '#41466f', well: '#17182a', arrow: '#f0f4ff', number: '#d8e2ff' },
} as const;
export const UI_BAR_SWITCH = { width: 17, height: 31, touchWidth: 26, touchHeight: 64 } as const;
export type UiBarSwitchPart = 'up' | 'down';
export interface UiBarSwitchLook { readonly bar: number; readonly face: UiBarFace; readonly hot?: UiBarSwitchPart | null; readonly down?: UiBarSwitchPart | null }
/** Up, the number of the bar, down: one piece, as tall as the bar it stands beside. */
export function paintUiBarSwitch(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, look: UiBarSwitchLook): void {
  uiPixelGrid(context); const ink = INKS[look.face], put = (x: number, y: number, width: number, height: number, colour: string) => fill(context, r.x + x, r.y + y, width, height, colour);
  const w = r.width, h = r.height, middle = h > 40 ? 14 : 10, button = (h - middle) / 2, big = h > 40 ? 1.5 : 1;
  put(1, 1, w - 2, h - 2, ink.rim); put(1.5, .5, w - 3, h - 1, ink.rim); put(.5, 1.5, w - 1, h - 3, ink.rim);
  put(1.5, button, w - 3, middle, ink.well);
  for (const part of ['up', 'down'] as const) {
    const y = part === 'up' ? 1.5 : h - button, tall = button - 1.5, low = look.down === part, hot = look.hot === part, top = low ? ink.shade : hot ? ink.light : ink.face;
    put(1.5, y, w - 3, tall, ink.shade); put(1.5, y + (low ? .5 : 0), w - 3, tall - (low ? .5 : 1.5), top); if (!low) { put(1.5, y, w - 3, .5, ink.light); put(1.5, y, .5, tall - 1.5, ink.light); }
    const cx = w / 2, cy = y + (tall - 1.5) / 2 + (low ? .5 : 0), rows = 7;
    for (let row = 0; row < rows; row++) { const half = (row + 1) * .5 * big, at = (part === 'up' ? row : rows - 1 - row) * .5 * big - rows * .25 * big; put(cx - half, cy + at + .5, half * 2, .5 * big, ink.rim); }
    for (let row = 0; row < rows; row++) { const half = (row + 1) * .5 * big, at = (part === 'up' ? row : rows - 1 - row) * .5 * big - rows * .25 * big; put(cx - half, cy + at, half * 2, .5 * big, hot && !low ? '#ffffff' : ink.arrow); }
  }
  drawPixelText(context, art.pixel, String(look.bar), r.x + w / 2, r.y + button + (middle - 7) / 2, { font: 'bold', align: 'center', color: ink.number });
}
export interface UiBarSwitchOptions {
  readonly id?: string; readonly touch?: boolean; readonly bar: () => number; readonly face: () => UiBarFace;
  /** One bar up (-1) or down (1). */ readonly onStep: (step: -1 | 1) => void;
  readonly label?: () => string;
}
/** The arrows beside the bar. The whole upper and lower half can be pressed. */
export function uiBarSwitch(options: UiBarSwitchOptions): UiElement {
  let hot: UiBarSwitchPart | null = null, down: UiBarSwitchPart | null = null;
  const partAt = (element: UiElement, y: number): UiBarSwitchPart => y < element.rect.y + element.rect.height / 2 ? 'up' : 'down';
  return new UiElement({ id: options.id ?? 'hud.bar-switch', kind: 'bar-switch', label: options.label?.() ?? 'Next bar', focusable: true, pointerMode: 'capture',
    style: { width: uiFixed(options.touch ? UI_BAR_SWITCH.touchWidth : UI_BAR_SWITCH.width), height: uiFixed(options.touch ? UI_BAR_SWITCH.touchHeight : UI_BAR_SWITCH.height), shrink: 0 },
    onPointer(event, element) {
      hot = containsPoint(element.rect, event.point) ? partAt(element, event.point.y) : null; element.invalidateRoot?.(false);
      if (event.type === 'down' && event.button === 0) { down = hot; event.capture(); return true; }
      if (event.type === 'up' && down) { const pressed = down; down = null; event.release(); if (hot === pressed) options.onStep(pressed === 'up' ? -1 : 1); return true; }
      if (event.type === 'cancel') { down = null; event.release(); return true; }
      return down !== null;
    },
    onKey(event) { if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false; options.onStep(event.key === 'ArrowUp' ? -1 : 1); return true; },
    paint(element, { context, art, hovered, focused }) { if (art) paintUiBarSwitch(context, art, element.rect, { bar: options.bar(), face: options.face(), hot: hovered || focused ? hot ?? (focused ? 'down' : null) : null, down }); } });
}
