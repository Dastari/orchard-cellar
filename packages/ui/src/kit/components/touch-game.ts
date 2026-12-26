import { drawOutlinedPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed } from '../layout/box.js';
import { paintUiSkin } from './art.js';
import { LOOK_INK, LOOK_OUTLINE, lookDiscCentre, paintLookDisc, paintLookDiscRest, paintLookKnob, paintLookPad, type LookGlass } from './look-buttons.js';

type UiTouchArt = NonNullable<Parameters<NonNullable<UiElement['hooks']['paint']>>[1]['art']>;
export type UiTouchTone = 'primary' | 'success' | 'info' | 'danger';
/** The glass under the symbol of each tone. */
const TOUCH_GLASS: Readonly<Record<UiTouchTone, LookGlass>> = { primary: 'plain', success: 'go', info: 'move', danger: 'hold' };
/** Kept free below a thumb button for its shadow. */
const FOOT = 2;

/** The movement pad: dark glass one can see through, in a bronze ring with four marks. */
export function paintUiTouchPad(context: CanvasRenderingContext2D, r: { x: number; y: number; width: number; height: number }): void { paintLookPad(context, r); }
/** The thumb stick: a domed bronze cap. */
export function paintUiTouchKnob(context: CanvasRenderingContext2D, x: number, y: number, radius = 13): void { paintLookKnob(context, x, y, radius); }
/** The face centre of a round button painted by `paintUiTouchDisc` in `r`. */
export function uiTouchDiscCentre(r: { x: number; y: number; width: number; height: number }, pressed = false): { readonly x: number; readonly y: number } {
  const { x, y } = lookDiscCentre(r, pressed, FOOT); return { x: Math.round(x), y: Math.floor(y) };
}
/** A round thumb button of the slot family (wiki Roadmap/Slots and Bar New Look): glass in a bronze ring that sinks when
 * pressed, its symbol and its key; `cooldown` is the same sinking line as in a slot. */
export function paintUiTouchDisc(context: CanvasRenderingContext2D, art: UiTouchArt, r: { x: number; y: number; width: number; height: number },
  options: { readonly tone?: UiTouchTone; readonly icon?: string; readonly key?: string; readonly pressed?: boolean; readonly lit?: boolean; readonly cooldown?: number }): void {
  const { x: cx, y: cy } = uiTouchDiscCentre(r, options.pressed), key = options.key;
  paintLookDisc(context, r, { glass: TOUCH_GLASS[options.tone ?? 'primary'], pressed: options.pressed === true, hover: options.lit === true, foot: FOOT });
  if (options.icon) paintUiSkin(context, art.skin.icon, options.icon, { x: cx - 8, y: cy - (key ? 11 : 8), width: 16, height: 16 });
  if (options.cooldown) paintLookDiscRest(context, r, options.cooldown, FOOT);
  if (key) drawOutlinedPixelText(context, art.pixel, key, cx - Math.floor(measurePixelText(key, 1, art.pixel.font) / 2), options.icon ? cy + 4 : cy - 4, { color: LOOK_INK, outlineColor: LOOK_OUTLINE });
}

/** Movement pad with its stick, drawn at the thumb's rest position. */
export function uiTouchPad(options: { readonly size?: number; readonly knob?: { readonly x: number; readonly y: number } }): UiElement {
  const size = options.size ?? 72;
  return new UiElement({ kind: 'touch-pad', label: 'Movement pad', style: { width: uiFixed(size), height: uiFixed(size), shrink: 0 },
    paint(element, { context }) {
      const r = element.rect, radius = Math.floor(size / 2) - 1;
      paintUiTouchPad(context, r);
      paintUiTouchKnob(context, r.x + size / 2 + (options.knob?.x ?? 0) * (radius - 14), r.y + size / 2 + (options.knob?.y ?? 0) * (radius - 14));
    } });
}

/** A round thumb action: a symbol and its keyboard letter. */
export function uiTouchAction(options: { readonly label: string; readonly key?: string; readonly icon?: string; readonly tone?: UiTouchTone; readonly size?: number; readonly cooldown?: number }): UiElement {
  const size = options.size ?? 36;
  return new UiElement({ kind: 'button', label: options.key ? `${options.label} (${options.key})` : options.label, focusable: true, style: { width: uiFixed(size), height: uiFixed(size), shrink: 0 },
    paint(element, { context, art }) {
      if (art) paintUiTouchDisc(context, art, element.rect, { tone: options.tone, icon: options.icon, key: options.key ?? options.label, cooldown: options.cooldown });
    } });
}
