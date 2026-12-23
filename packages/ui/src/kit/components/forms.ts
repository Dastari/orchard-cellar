import { containsPoint } from '../../geometry.js';
import { UI_TONE_FILLS } from '../skin/contrast.js';
import { toggleFrameIndex } from '../../toggle.js';
import { sliderValueAtPosition } from '../../slider.js';
import { boundedStepperValue } from '../../bounded-stepper.js';
import { drawPixelText, fitPixelText, measurePixelText } from '../../pixel-ui.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import type { UiTone, UiControlSize } from '../tokens.js';
import { paintUiSkin, uiElementGround, uiElementTextContrast } from './art.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { UI_TONE_BARS } from './meter.js';
import { UI_BAR_HEIGHT, paintUiBar, paintUiKitIcon } from './parts.js';
import { uiButton, type UiButtonFace } from './button.js';
import { uiFlex } from './layout.js';
import { uiInput } from './input.js';
export interface UiChoiceOptions {
  readonly id?: string; readonly label: string; readonly tone?: UiTone; readonly size?: UiControlSize;
  readonly disabled?: boolean; readonly layout?: UiStyle;
}
/** A small box and its words: the whole line is the control, only the box is drawn as one. */
const markFace = (kind: 'check' | 'dot'): UiButtonFace => (element, { context, art, hovered, focused, disabled }) => {
  const r = element.rect, ground = uiElementGround(element.parent ?? element) ?? UI_GROUNDS.paper, value = element.props['value'], y = r.y + Math.floor((r.height - 12) / 2);
  const on = value === true || value === 'indeterminate', plain = on && (kind === 'dot' || value === 'indeterminate');
  paintUiSkin(context, art.skin.kit, `checkbox.${on && !plain ? 'on' : 'off'}${disabled ? '.disabled' : ''}`, { x: r.x, y, width: 12, height: 12 });
  if (plain) paintUiKitIcon(context, art, kind === 'dot' ? 'dot' : 'minus', r.x + 1, y + 1, '#b9f07a');
  const lit = (hovered || focused) && !disabled, label = fitPixelText(String(element.props['caption'] ?? element.props['label']), Math.max(0, r.width - 17), 1, 'body');
  drawPixelText(context, art.pixel, label, r.x + 17, r.y + Math.floor((r.height - 7) / 2), { color: disabled ? ground.muted : lit ? ground.accent : ground.text });
  if (focused) { context.fillStyle = ground.accent; context.fillRect(r.x + 17, r.y + Math.floor((r.height - 7) / 2) + 9, measurePixelText(label), 1); }
};
export interface UiCheckboxOptions extends UiChoiceOptions { readonly value?: boolean | 'indeterminate'; readonly onChange?: (value: boolean) => void }
export function uiCheckbox(options: UiCheckboxOptions): UiElement {
  const base = uiButton({ ...options, layout: { width: 'fit', ...options.layout }, face: markFace('check'), onPress: () => { const value = element.props['value'] !== true; element.setProps({ value }, false); element.invalidateRoot?.(false); options.onChange?.(value); } });
  const element = new UiElement({ ...base.hooks, kind: 'checkbox', props: { ...base.props, buttonSurface: false, value: options.value ?? false } });
  return element;
}
export interface UiRadioOption { readonly value: string; readonly label: string; readonly disabled?: boolean }
export function uiRadioGroup(options: UiChoiceOptions & { readonly options: readonly UiRadioOption[]; readonly value?: string; readonly onChange?: (value: string) => void }): UiElement {
  const group = uiFlex({ id: options.id, label: options.label, direction: 'row', wrap: true, gap: 4, ...options.layout });
  group.setProps({ value: options.value ?? options.options.find(item => !item.disabled)?.value });
  const choose = (value: string) => { group.setProps({ value }, false); for (const child of group.children) child.setProps({ value: child.props['option'] === value }, false); options.onChange?.(value); };
  for (const option of options.options) {
    const base = uiButton({ label: option.label, face: markFace('dot'), layout: { width: 'fit' }, tone: options.tone, size: options.size, disabled: options.disabled || option.disabled, onPress: () => choose(option.value) });
    group.append(new UiElement({ ...base.hooks, kind: 'radio', focusGroup: group.id, props: { ...base.props, buttonSurface: false, option: option.value, caption: option.label, value: option.value === group.props['value'] },
      onFocus(focused) { if (focused && group.props['value'] !== option.value) choose(option.value); },
    }));
  }
  return group;
}
export function uiSwitch(options: UiChoiceOptions & { readonly value?: boolean; readonly onChange?: (value: boolean) => void; /** Toggle art only; the row supplies the visible label. */ readonly bare?: boolean; /** Green-on / red-off track instead of the neutral one. */ readonly coloured?: boolean }): UiElement {
  let started = -Infinity, elapsed = Infinity, pressed = false;
  const change = (element: UiElement) => { const value = !element.props['value']; started = performance.now(); elapsed = 0; element.setProps({ value }, false); options.onChange?.(value); };
  return new UiElement({ id: options.id, kind: 'switch', label: options.label, focusable: true, disabled: options.disabled, pointerMode: 'capture',
    props: { value: options.value ?? false }, get animated() { return elapsed < 150; },
    style: { width: uiFixed(options.bare ? 32 : measurePixelText(options.label) + 44), height: uiFixed(options.bare ? 16 : 24), ...options.layout },
    onPointer(event, element) { if (event.type === 'down' && event.button === 0) { pressed = true; event.capture(); return true; } if (pressed && (event.type === 'up' || event.type === 'cancel')) { pressed = false; event.release(); if (event.type === 'up' && containsPoint(element.clip, event.point)) change(element); return true; } return false; },
    onKey(event, element) { if (event.key !== ' ' && event.key !== 'Enter') return false; change(element); return true; },
    paint(element, { context, art, now, reducedMotion }) {
      if (!art) return; elapsed = now - started; const r = element.rect;
      if (options.bare) {
        const frame = reducedMotion || elapsed >= 150 ? element.props['value'] ? 3 : 0 : toggleFrameIndex(Boolean(element.props['value']), elapsed);
        paintUiSkin(context, art.skin.toggle, `toggle_switch.colored.${frame}`, { x: r.x + 1, y: r.y + Math.floor((r.height - 14) / 2), width: 30, height: 14 }); return;
      }
      const frame = reducedMotion || elapsed >= 150 ? element.props['value'] ? 3 : 0 : toggleFrameIndex(Boolean(element.props['value']), elapsed);
      paintUiSkin(context, art.skin.toggle, `toggle_switch.colored.${frame}`, { x: r.x + 1, y: r.y + Math.floor((r.height - 14) / 2), width: 30, height: 14 });
      drawPixelText(context, art.pixel, fitPixelText(options.label, Math.max(0, r.width - 40), 1, art.pixel.font), r.x + 36, r.y + Math.floor((r.height - 7) / 2),
        { color: uiElementTextContrast(element).color });
    },
  });
}
export interface UiSliderOptions extends UiChoiceOptions {
  readonly value?: number; readonly min?: number; readonly max?: number; readonly step?: number;
  readonly orientation?: 'horizontal' | 'vertical'; readonly ticks?: number; readonly valueLabel?: boolean; readonly onChange?: (value: number) => void;
  /** For a value that moves the slider itself, like the size of the interface: told once, when it is let go or a key
   * changed it. While it is dragged the `held` prop is set, and the wheel is left to the page. */
  readonly onCommit?: (value: number) => void;
}
export function uiSlider(options: UiSliderOptions): UiElement {
  const min = options.min ?? 0, max = options.max ?? 100, step = options.step ?? 1, vertical = options.orientation === 'vertical';
  if (!(Number.isFinite(min + max + step) && max > min && step > 0)) throw new Error('Slider requires finite ordered bounds and a positive step');
  let dragging = false, pendingTouch = false, before = min;
  const normalized = (value: number) => Math.max(min, Math.min(max, min + Math.round((value - min) / step) * step));
  const change = (element: UiElement, value: number) => { const next = normalized(value); if (next !== element.props['value']) { element.setProps({ value: next }, false); options.onChange?.(next); if (!dragging) options.onCommit?.(next); } };
  const track = (element: UiElement) => { const r = element.rect; return { x: r.x + 8, y: r.y + 8, width: Math.max(1, r.width - 16 - (options.valueLabel && !vertical ? 36 : 0)), height: Math.max(1, r.height - 16) }; };
  const point = (element: UiElement, x: number, y: number) => change(element, min + sliderValueAtPosition(track(element), { x, y }, vertical ? 'vertical' : 'horizontal') * (max - min));
  return new UiElement({ id: options.id, kind: 'slider', label: options.label, focusable: true, disabled: options.disabled, pointerMode: 'capture', props: { value: normalized(options.value ?? min) },
    style: { width: vertical ? uiFixed(32) : 'grow', height: vertical ? uiFixed(120) : uiFixed(32), ...options.layout },
    onPointer(event, element) {
      if (event.type === 'down' && event.button === 0) {
        dragging = true; pendingTouch = event.pointerType === 'touch'; event.capture(); before = Number(element.props['value']); element.setProps({ held: true }, false);
        // Touch-scroll arbitration must decide direction before this control
        // sends a preference/world command. A stationary touch commits on up.
        if (!pendingTouch) point(element, event.point.x, event.point.y);
        return true;
      }
      if (dragging && event.type === 'move') { pendingTouch = false; point(element, event.point.x, event.point.y); return true; }
      if (dragging && (event.type === 'up' || event.type === 'cancel')) {
        const commitTap = pendingTouch && event.type === 'up' && containsPoint(element.clip, event.point);
        if (commitTap) point(element, event.point.x, event.point.y);
        dragging = false; pendingTouch = false; event.release();
        if (options.onCommit && event.type === 'cancel') element.setProps({ value: before }, false);
        element.setProps({ held: false }, false);
        const value = Number(element.props['value']);
        if (value !== before) options.onCommit?.(value);
        return true;
      }
      return false;
    },
    onWheel(event, element) { if (options.onCommit) return false; change(element, Number(element.props['value']) + (event.deltaY < 0 ? step : -step)); return true; },
    onKey(event, element) {
      const value = Number(element.props['value']);
      const next = event.key === 'Home' ? min : event.key === 'End' ? max : event.key === 'PageUp' ? value + step * 10 : event.key === 'PageDown' ? value - step * 10
        // from a value between two steps to the very next one
        : ['ArrowUp', 'ArrowRight'].includes(event.key) ? min + (Math.floor((value - min) / step + 1e-6) + 1) * step : ['ArrowDown', 'ArrowLeft'].includes(event.key) ? min + (Math.ceil((value - min) / step - 1e-6) - 1) * step : undefined;
      if (next === undefined) return false; change(element, next); return true;
    },
    paint(element, { context, art }) {
      if (!art) return; const t = track(element), value = Number(element.props['value']), fraction = (value - min) / (max - min);
      const tone = options.tone ?? 'primary', tokenFill = tone === 'info' || tone === 'neutral';
      const index = ({ success: 0, danger: 1, warning: 2, primary: 3, info: 5, neutral: 5, muted: 5 } as const)[options.tone ?? 'primary'];
      if (vertical) {
        const rect = { x: element.rect.x + Math.floor((element.rect.width - 16) / 2), y: t.y, width: 16, height: t.height };
        paintUiSkin(context, art.skin.slider, `slider_track_vertical.base.${index}`, rect);
        context.save(); context.beginPath(); context.rect(rect.x, rect.y + Math.round(rect.height * (1 - fraction)), rect.width, Math.round(rect.height * fraction)); context.clip();
        paintUiSkin(context, art.skin.slider, `slider_fill_vertical.base.${index}`, rect); context.restore();
        if (tokenFill) { context.fillStyle = UI_TONE_FILLS[tone]; const height = Math.round((rect.height - 4) * fraction); context.fillRect(rect.x + 5, rect.y + rect.height - 2 - height, 6, height); }
        paintUiSkin(context, art.skin.slider, `slider_handle.vertical.${index * 2}`, { x: rect.x, y: Math.round(t.y + t.height * (1 - fraction) - 8), width: 16, height: 16 });
      } else {
        const middle = element.rect.y + Math.floor(element.rect.height / 2);
        paintUiBar(context, art, { x: t.x, y: middle - 2, width: t.width, height: UI_BAR_HEIGHT }, fraction, UI_TONE_BARS[tone]);
        // A small amber plate to pull: the approved button at its smallest.
        const knob = { x: Math.round(t.x + t.width * fraction) - 6, y: middle - 7, width: 12, height: 14 };
        paintUiSkin(context, art.skin.button, `${element.disabled ? 'muted.sm.square.disabled' : `neutral.sm.square.${dragging ? 'pressed' : 'idle'}`}`, knob);
      }
      const ink = uiElementTextContrast(element).color; context.fillStyle = ink;
      const ticks = Math.min(50, Math.max(0, options.ticks ?? 0));
      for (let i = 0; i < ticks; i++) { const f = i / Math.max(1, ticks - 1); if (vertical) context.fillRect(element.rect.x, Math.round(t.y + t.height * f), 3, 1); else context.fillRect(Math.round(t.x + t.width * f), element.rect.y + 24, 1, 3); }
      if (options.valueLabel) drawPixelText(context, art.pixel, String(Number(value.toPrecision(12))), vertical ? element.rect.x : t.x + t.width + 8, vertical ? element.rect.y : element.rect.y + Math.floor((element.rect.height - 7) / 2), { color: ink });
    },
  });
}
export function uiStepper(options: UiSliderOptions): UiElement {
  const min = options.min ?? 0, max = options.max ?? 100, step = options.step ?? 1;
  if (!(Number.isFinite(min + max + step) && max >= min && step > 0)) throw new Error('Stepper requires finite ordered bounds and a positive step');
  let value = Math.max(min, Math.min(max, options.value ?? min));
  const input = uiInput({ label: options.label, value: String(Number(value.toPrecision(12))), tone: options.tone, size: options.size, disabled: options.disabled, onSubmit: text => commit(Number(text)) });
  const commit = (next: number) => { if (!Number.isFinite(next)) return; value = Math.max(min, Math.min(max, next)); input.setProps({ value: String(Number(value.toPrecision(12))) }, false); group.setProps({ value }, false); options.onChange?.(value); };
  const group = uiFlex({ id: options.id, label: options.label, direction: 'row', gap: 4, width: 'grow', ...options.layout });
  group.setProps({ value });
  for (const direction of [-1, 1] as const) {
    const base = uiButton({ label: direction < 0 ? '-' : '+', size: options.size, disabled: options.disabled, tone: options.tone, layout: { width: uiFixed(24) }, onPress: event => commit(boundedStepperValue(value / step, direction, min / step, max / step, { shift: event.shiftKey, control: event.ctrlKey || event.metaKey }) * step) });
    const node = new UiElement({ ...base.hooks, onKey(event, element) {
      if (event.key === 'Enter' || event.key === ' ') { commit(boundedStepperValue(value / step, direction, min / step, max / step, { shift: event.shiftKey, control: event.ctrlKey || event.metaKey }) * step); return true; }
      return base.hooks.onKey?.(event, element) ?? false;
    } });
    if (direction < 0) { group.append(node); group.append(input); } else group.append(node);
  }
  return group;
}
