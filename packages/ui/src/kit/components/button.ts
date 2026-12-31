import { drawArt } from '../../art-density.js';
import { containsPoint, type UiPoint } from '../../geometry.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement, type UiPaintSpill } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UI_SIZE_METRICS, type UiControlSize, type UiShape, type UiTone } from '../tokens.js';
import { resolveUiTextContrast } from '../skin/contrast.js';
import { paintUiMissingArt, paintUiSkin, uiElementGround, uiElementTone, uiOnPane, uiSkinFrame } from './art.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { paintLookPlate, LOOK_INK } from './look-buttons.js';
import { paintUiKitIcon, type UiKitIconName } from './parts.js';
/** A button's face never grows past its size, however tall its place: on a phone the rest is room for the finger. */
const FACE_HEIGHT: Readonly<Record<UiControlSize, number>> = { sm: 16, md: 18, lg: 24 };
export interface UiButtonModifiers { readonly button?: number; readonly shiftKey?: boolean; readonly altKey?: boolean; readonly ctrlKey?: boolean; readonly metaKey?: boolean }
export interface UiButtonOptions {
  readonly id?: string; readonly label: string; readonly ariaLabel?: string; readonly tone?: UiTone; readonly size?: UiControlSize;
  readonly shape?: UiShape; readonly disabled?: boolean; readonly loading?: boolean;
  /** A symbol beside the word, in the word's ink. A live `icon` prop replaces it. */
  readonly icon?: UiKitIconName;
  readonly leading?: UiElement; readonly trailing?: UiElement; readonly layout?: UiStyle;
  readonly activateOn?: 'down' | 'up';
  readonly onPress?: (event: UiButtonModifiers) => void; readonly children?: readonly UiElement[];
  /** Press-and-drag source. A release before the threshold still presses. */
  readonly drag?: UiButtonDrag;
  /** Replaces the pack button chrome with bespoke art (HUD plaques, glyph faces); behaviour is unchanged. */
  readonly face?: UiButtonFace;
  /** How far that face may paint outside the button: a ring round it, a seal above it. */
  readonly spill?: UiPaintSpill;
}
export type UiButtonFace = (element: UiElement, paint: UiButtonFacePaint) => void;
export interface UiButtonFacePaint {
  readonly context: CanvasRenderingContext2D; readonly art: NonNullable<Parameters<NonNullable<UiElement['hooks']['paint']>>[1]['art']>;
  readonly hovered: boolean; readonly focused: boolean; readonly pressed: boolean; readonly disabled: boolean;
}
/** Points are arranged logical coordinates, the same space as pointer events. */
export interface UiButtonDrag {
  /** Logical pixels the pointer must travel before the drag becomes active. Default 4. */
  readonly threshold?: number;
  readonly onMove?: (point: UiPoint, active: boolean) => void;
  readonly onDrop?: (point: UiPoint) => void;
  /** Called once after every drop, press, cancel or Escape. */
  readonly onEnd?: () => void;
}
export function uiButton(options: UiButtonOptions): UiElement {
  const tone = options.tone ?? 'neutral', size = options.size ?? 'md', shape = options.shape ?? 'chamfered';
  const metrics = UI_SIZE_METRICS[size]; let pressed = false;
  let origin: UiPoint | undefined, dragging = false;
  const endDrag = () => { if (!origin) return; origin = undefined; dragging = false; options.drag?.onEnd?.(); };
  const activate = (element: UiElement, event: UiButtonModifiers = {}) => { if (!element.disabled && !options.loading) options.onPress?.(event); };
  const leading = options.loading ? new UiElement({ kind: 'button-spinner', animated: true, style: { width: uiFixed(16), height: uiFixed(16) },
    paint(element, { context, art, now, reducedMotion }) { if (art) paintUiSkin(context, art.skin.cursor, `kit_loading_spinner.idle.${reducedMotion ? 0 : Math.floor(now * 12 / 1000) % 8}`, element.rect); } }) : options.leading;
  const adorn = (child: UiElement, side: 'left' | 'right') => new UiElement({ kind: 'button-adornment', style: { position: 'absolute', inset: { [side]: 0, top: 0, bottom: 0 }, width: uiFixed(16), display: 'stack' }, children: [child.setStyle({ width: 'grow', height: 'grow' })] });
  const left = leading ? 20 : 0, right = options.trailing ? 20 : 0;
  const margin = left || right ? 5 : 6;
  // A button that holds content of its own is a line to choose, not a slab: it reads as a card.
  const row = Boolean(options.children?.length);
  const iconRoom = (element: UiElement) => element.props['icon'] ? String(element.props['label']) ? 13 : 10 : 0;
  const start = left ? 24 : margin, end = right ? 24 : margin;
  return new UiElement({ id: options.id, kind: 'button', label: options.ariaLabel ?? options.label, focusable: true,
    disabled: options.disabled || options.loading, pointerMode: 'capture', props: { tone, ...(row ? { row: true } : { buttonSurface: true }), focusChrome: true, label: options.label, icon: options.icon },
    style: { height: uiFixed(metrics.controlHeight), padding: metrics.padding, display: 'stack', ...options.layout }, children: [...(options.children ?? []), ...(leading ? [adorn(leading, 'left')] : []), ...(options.trailing ? [adorn(options.trailing, 'right')] : [])],
    measure(element) {
      const width = measurePixelText(String(element.props['label']), 1, 'bold') + iconRoom(element) + 13 + left + right;
      return { min: { width: metrics.controlHeight, height: metrics.controlHeight }, preferred: { width, height: metrics.controlHeight } };
    },
    ...(options.spill ? { paintSpill: () => options.spill! } : {}),
    onPointer(event, element) {
      const drag = options.drag;
      if (event.type === 'down' && event.button === 0) {
        pressed = true; element.setProps({ pressed: true }, false); event.capture(); element.invalidateRoot?.(false);
        if (drag && !element.disabled) { origin = event.point; dragging = false; drag.onMove?.(event.point, false); }
        if (options.activateOn === 'down') activate(element, event); return true;
      }
      if (event.type === 'move' && pressed && drag && origin) {
        dragging ||= Math.hypot(event.point.x - origin.x, event.point.y - origin.y) > (drag.threshold ?? 4);
        drag.onMove?.(event.point, dragging); return true;
      }
      if (event.type === 'up' && pressed) {
        pressed = false; element.setProps({ pressed: false }, false); event.release(); element.invalidateRoot?.(false);
        if (drag && dragging) drag.onDrop?.(event.point);
        else if (options.activateOn !== 'down' && containsPoint(element.clip, event.point)) activate(element, event);
        endDrag(); return true;
      }
      if (event.type === 'cancel') { pressed = false; element.setProps({ pressed: false }, false); event.release(); element.invalidateRoot?.(false); endDrag(); return true; }
      return pressed;
    },
    onKey(event, element) {
      if (event.key === 'Escape' && origin) { pressed = false; element.setProps({ pressed: false }, false); endDrag(); return true; }
      if (event.key === 'Enter' || event.key === ' ') { activate(element, event); return true; } return false;
    },
    paint(element, { context, art, focused, hovered }) {
      if (!art) return;
      if (options.face) { options.face(element, { context, art, hovered, focused, pressed, disabled: element.disabled }); return; }
      const tone = element.disabled ? 'muted' : uiElementTone(element);
      const state = element.disabled ? 'disabled' : pressed ? 'pressed' : 'idle';
      const height = row ? element.rect.height : Math.min(element.rect.height, FACE_HEIGHT[size]);
      const r = { ...element.rect, y: element.rect.y + Math.floor((element.rect.height - height) / 2), height };
      const chosen = element.props['selected'] === true || tone === 'success';
      // On the glass of the editor only what goes live, and what cannot be taken back, has a colour of its own.
      const plated = !row && uiOnPane(element) && (element.disabled || (tone !== 'success' && tone !== 'danger'));
      if (art.missingArt) paintUiMissingArt(context, r, art);
      else if (row && uiOnPane(element)) paintLookPlate(context, r, { pressed, lit: element.props['selected'] === true || hovered || focused, off: element.disabled });
      else if (row) paintUiSkin(context, art.skin.frame, chosen ? 'warning.idle' : 'primary.idle', r);
      else if (plated) paintLookPlate(context, r, { pressed, lit: element.props['selected'] === true, off: element.disabled });
      else paintUiSkin(context, art.skin.button, `${tone}.${size}.${shape}.${state}`, r);
      const ink = plated ? element.disabled ? '#7a8290' : hovered || focused ? '#ffe9a8' : LOOK_INK : row ? (uiElementGround(element) ?? UI_GROUNDS.paper).text : resolveUiTextContrast(tone, 'label', `button_${state}`).color;
      const label = String(element.props['label']), symbol = element.props['icon'] as UiKitIconName | undefined, room = iconRoom(element);
      const text = fitPixelText(label, Math.max(0, r.width - start - end - room), 1, 'bold');
      // Keep labels centered unless an icon needs that space on one side. A sign alone always stands in the middle.
      const spare = r.width - room - measurePixelText(text, 1, 'bold');
      const offset = text ? Math.max(start, Math.min(Math.floor(spare / 2), spare - end)) : Math.floor(spare / 2);
      const middle = r.y + Math.floor((r.height - 2) / 2) + (state === 'idle' || (plated && !pressed) ? 0 : 1);
      if (symbol) paintUiKitIcon(context, art, symbol, r.x + offset, middle - 5, ink);
      if (text) drawPixelText(context, art.pixel, text, r.x + offset + room, middle - 3, { font: 'bold', color: ink });
      if ((focused || hovered) && !element.disabled && !art.missingArt && !plated) {
        paintUiSkin(context, art.skin.button, `outline.${size}.${shape}.${state}.${focused ? 'white' : 'gold'}`, r);
      }
    },
  });
}
const ROUND_INKS: Readonly<Record<string, string>> = { primary: '#1c0e1b', success: '#fff6e0', danger: '#fff6e0', warning: '#2a0f14' };
const ROUND_TONES: Readonly<Record<string, string>> = { primary: 'peach', success: 'green', danger: 'red', warning: 'gold' };
/** A round button that shows its symbol: 16 on a desktop, 22 under a thumb. */
export const uiRoundFace: UiButtonFace = (element, { context, art, hovered, focused, pressed, disabled }) => {
  const r = element.rect, big = Math.min(r.width, r.height) >= 22, size = big ? 22 : 16, tone = String(element.props['tone'] ?? 'primary');
  const left = r.x + Math.floor((r.width - size) / 2), top = r.y + Math.floor((r.height - size) / 2) - 1, key = `${big ? 'round44' : 'round32'}.${ROUND_TONES[tone] ?? 'peach'}.${disabled ? 'disabled' : pressed ? 'pressed' : 'idle'}`;
  const entry = art.skin.kit[key], source = entry && uiSkinFrame(entry); if (entry && source) drawArt(context, entry.asset.image, source.x, source.y, source.width, source.height, left, top, source.width, source.height);
  const name = element.props['icon'] as UiKitIconName | undefined, down = pressed || disabled ? 1 : 0; if (name) paintUiKitIcon(context, art, name, left + (size - 10) / 2, top + Math.floor((size - 10) / 2) + down, disabled ? '#f1e9da' : ROUND_INKS[tone] ?? '#1c0e1b');
  if ((hovered || focused) && !disabled) { context.strokeStyle = focused ? '#fff6e0' : '#ffd35a'; context.lineWidth = 1; context.beginPath(); context.moveTo(left + 5, top + size + 2.5); context.lineTo(left + size - 5, top + size + 2.5); context.stroke(); }
};
