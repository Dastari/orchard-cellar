import { containsPoint, type UiRect } from '../../geometry.js';
import { drawPixelText } from '../../pixel-ui.js';
import { fill, uiPixelGrid } from './unit-frame-parts.js';
import { uiFixed } from '../layout/box.js';
import { UiElement } from '../runtime/element.js';
import type { UiKitArt } from './art.js';
import { LOOK_SWITCH_INKS } from './look-buttons.js';
import { LookPlace } from './look-pen.js';

/** The item bar is the first bar. The spell bars after it take only spells. */
export type UiBarFace = 'item' | 'spell';
export const UI_BAR_SWITCH = { width: 17, height: 31, touchWidth: 26, touchHeight: 64 } as const;
export type UiBarSwitchPart = 'up' | 'down';
export interface UiBarSwitchLook { readonly bar: number; readonly face: UiBarFace; readonly hot?: UiBarSwitchPart | null; readonly down?: UiBarSwitchPart | null }
/** Up, the number of the bar, down: one piece, as tall as the bar it stands beside. */
export function paintUiBarSwitch(context: CanvasRenderingContext2D, art: UiKitArt, r: UiRect, look: UiBarSwitchLook): void {
  new LookPlace(context, r).drawRaw(`switch${look.face}/${look.hot ?? ''}/${look.down ?? ''}`, (target, { s, X, Y }) => { target.setTransform(s, 0, 0, s, X, Y); paintSwitch(target, { x: 0, y: 0, width: r.width, height: r.height }, look); });
  const middle = switchMiddle(r.height);
  drawPixelText(context, art.pixel, String(look.bar), r.x + r.width / 2, r.y + (r.height - middle) / 2 + (middle - 7) / 2, { font: 'bold', align: 'center', color: LOOK_SWITCH_INKS[look.face].number });
}
const switchMiddle = (height: number): number => height > 40 ? 14 : 10;
function paintSwitch(context: CanvasRenderingContext2D, r: UiRect, look: UiBarSwitchLook): void {
  uiPixelGrid(context); const ink = LOOK_SWITCH_INKS[look.face], put = (x: number, y: number, width: number, height: number, colour: string) => fill(context, r.x + x, r.y + y, width, height, colour);
  const w = r.width, h = r.height, middle = switchMiddle(h), button = (h - middle) / 2, big = h > 40 ? 1.5 : 1;
  put(1, 1, w - 2, h - 2, ink.rim); put(1.5, .5, w - 3, h - 1, ink.rim); put(.5, 1.5, w - 1, h - 3, ink.rim);
  put(1.5, button, w - 3, middle, ink.well);
  for (const part of ['up', 'down'] as const) {
    const y = part === 'up' ? 1.5 : h - button, tall = button - 1.5, low = look.down === part, hot = look.hot === part, top = low ? ink.shade : hot ? ink.light : ink.face;
    put(1.5, y, w - 3, tall, ink.shade); put(1.5, y + (low ? .5 : 0), w - 3, tall - (low ? .5 : 1.5), top); if (!low) { put(1.5, y, w - 3, .5, ink.light); put(1.5, y, .5, tall - 1.5, ink.light); }
    const cx = w / 2, cy = y + (tall - 1.5) / 2 + (low ? .5 : 0), rows = 7;
    for (let row = 0; row < rows; row++) { const half = (row + 1) * .5 * big, at = (part === 'up' ? row : rows - 1 - row) * .5 * big - rows * .25 * big; put(cx - half, cy + at + .5, half * 2, .5 * big, ink.rim); }
    for (let row = 0; row < rows; row++) { const half = (row + 1) * .5 * big, at = (part === 'up' ? row : rows - 1 - row) * .5 * big - rows * .25 * big; put(cx - half, cy + at, half * 2, .5 * big, hot && !low ? '#ffffff' : ink.arrow); }
  }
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
