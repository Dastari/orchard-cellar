import { CanvasTextEditor } from '../runtime/text-editor.js';
import { UiElement } from '../runtime/element.js';
import { uiFixed, type UiStyle } from '../layout/box.js';
import { UI_SIZE_METRICS, type UiControlSize, type UiTone } from '../tokens.js';
import { drawPixelText, pixelTextAdvance, pixelTextPens } from '../../pixel-ui.js';
import { UI_TONE_FILLS } from '../skin/contrast.js';
import { UI_GROUNDS } from '../skin/grounds.js';
import { paintUiSkin, uiOnDeskGlass } from './art.js';
import { paintLookField } from './look-buttons.js';
import { uiIcon } from './media.js';
import { paintUiKitIcon, UI_KIT_ICON_SIZE } from './parts.js';
import { uiGlyphButton } from './window.js';
export interface UiInputOptions {
  readonly id?: string; readonly label: string; readonly value?: string; readonly placeholder?: string;
  /** Retained host model. When supplied it owns value, limits and selection. */
  readonly editor?: CanvasTextEditor;
  /** Native keyboard hint only; the host still owns validation and sanitization. */
  readonly inputMode?: 'none' | 'text' | 'decimal' | 'numeric' | 'tel' | 'search' | 'email' | 'url';
  readonly tone?: UiTone; readonly size?: UiControlSize; readonly disabled?: boolean; readonly readOnly?: boolean;
  readonly error?: string; readonly maxLength?: number; readonly layout?: UiStyle;
  readonly leading?: UiElement; readonly trailing?: UiElement; readonly clearable?: boolean;
  /** A magnifier before the text, for every field that searches. */
  readonly search?: boolean;
  readonly onChange?: (value: string) => void; readonly onSubmit?: (value: string) => void;
}
export interface UiTextAreaOptions extends UiInputOptions { readonly rows?: number; readonly lineCount?: boolean; readonly resizable?: boolean }
interface UiTextLine { readonly text: string; readonly start: number }
/** Lines of whole words by letter widths. Every line knows where it starts in the text, in UTF-16 units. */
export function uiEditLines(value: string, width: number, multiline: boolean): UiTextLine[] {
  if (!multiline) return [{ text: value, start: 0 }];
  const lines: UiTextLine[] = []; let paragraphStart = 0;
  for (const paragraph of value.split('\n')) {
    const pens = pixelTextPens(paragraph), chars = Array.from(paragraph); let start = paragraphStart, first = 0, word = 0;
    const cut = (to: number) => { const text = chars.slice(first, to).join(''); lines.push({ text, start }); start += text.length; first = to; };
    chars.forEach((char, index) => {
      // A space at the end of a line may stand over its edge; the next word begins the next line.
      if (char === ' ') { word = index + 1; return; }
      // Only a word that is longer than the line is cut.
      while (index > first && pens[index + 1]! - pens[first]! > width) cut(word > first ? word : index);
    });
    cut(chars.length); paragraphStart += paragraph.length + 1;
  }
  return lines;
}
/** Where the caret stands in a line, `offset` UTF-16 units after its start. */
const caretAt = (line: string, offset: number) => pixelTextAdvance(line.slice(0, Math.max(0, offset)));
/** The UTF-16 offset nearest to `x` in a line. */
function offsetAt(line: string, x: number): number {
  const pens = pixelTextPens(line); let offset = 0, index = 0;
  for (const char of line) { if (x < (pens[index]! + pens[index + 1]!) / 2) break; offset += char.length; index++; }
  return offset;
}
/** The lip under a carved field makes its face lie this much above the middle of its box; what is written in it goes along. */
const LIP = 1;
/** The magnifier, in the middle of the face like the text beside it. */
const searchSign = (): UiElement => new UiElement({ kind: 'search-sign', style: { width: uiFixed(UI_KIT_ICON_SIZE), alignSelf: 'stretch', shrink: 0 },
  paint(element, { context, art }) { const r = element.rect;
    if (art && !art.missingArt) paintUiKitIcon(context, art, 'search', r.x, r.y + (r.height - UI_KIT_ICON_SIZE) / 2 - LIP - .5, '#5a2c1c'); } });
function field(options: UiTextAreaOptions, multiline: boolean): UiElement {
  const tone = options.error ? 'danger' : options.tone ?? 'neutral', size = options.size ?? 'md', metrics = UI_SIZE_METRICS[size];
  if (options.editor && (options.value !== undefined || options.maxLength !== undefined)) throw new Error('An external UI editor owns its initial value and length limit');
  const editor = options.editor ?? new CanvasTextEditor({ value: options.value, maxLength: options.maxLength, multiline });
  let offsetY = 0, offsetX = 0, dragging = false, focused = false;
  const gutter = multiline && options.lineCount ? 24 : 0;
  const reveal = (element: UiElement) => {
    if (!multiline) return; const state = editor.snapshot();
    const lines = uiEditLines(state.value, element.contentRect.width - gutter - 1, true);
    const line = Math.max(0, lines.findLastIndex(line => line.start <= state.focus)), rows = Math.max(1, Math.floor(element.contentRect.height / 10));
    offsetY = Math.max(0, Math.min(line, Math.max(offsetY, line - rows + 1)));
  };
  const notify = (element: UiElement) => { reveal(element); const value = editor.snapshot().value;
    if (element.props['value'] !== value) { element.setProps({ value }, false); options.onChange?.(value); }
    element.invalidateRoot?.(false);
  };
  const sync = (element: UiElement) => {
    if (options.editor) { const value = editor.snapshot().value; if (element.props['value'] !== value) element.setProps({ value }, false); return; }
    const value = String(element.props['value'] ?? ''); if (value !== editor.snapshot().value) editor.setValue(value);
  };
  const pointIndex = (element: UiElement, x: number, y: number) => {
    const lines = uiEditLines(editor.snapshot().value, element.contentRect.width - gutter - 1, multiline);
    const line = lines[Math.max(0, Math.min(lines.length - 1, Math.floor((y - element.contentRect.y) / 10) + offsetY))]!;
    return line.start + offsetAt(line.text, x - element.contentRect.x - gutter + offsetX);
  };
  const edit = new UiElement({ id: options.id, kind: multiline ? 'text-area' : 'input', label: options.label, focusable: true, disabled: options.disabled,
    pointerMode: 'capture', props: { value: editor.snapshot().value, tone, editable: !options.readOnly, editor, inputMode: options.inputMode ?? 'text' },
    get animated() { return focused; }, paintPhase: (now, reducedMotion) => reducedMotion ? true : Math.floor(now / 530) % 2 === 0, style: { width: 'grow', height: uiFixed(multiline ? Math.max(2, options.rows ?? 4) * 10 + 12 : metrics.controlHeight), padding: 4, ...options.layout },
    onFocus(value, element) { focused = value; if (value) { editor.focus(); reveal(element); } else editor.blur(); element.invalidateRoot?.(false); },
    onPointer(event, element) {
      sync(element);
      if (event.type === 'down' && event.button === 0) { dragging = true; event.capture(); const index = pointIndex(element, event.point.x, event.point.y); editor.setSelection(event.shiftKey ? editor.snapshot().anchor : index, index); notify(element); return true; }
      if (event.type === 'move' && dragging) { editor.setSelection(editor.snapshot().anchor, pointIndex(element, event.point.x, event.point.y)); notify(element); return true; }
      if (dragging && (event.type === 'up' || event.type === 'cancel')) { dragging = false; event.release(); return true; } return false;
    },
    onKey(event, element) {
      sync(element);
      if (event.key === 'Tab' || event.key === 'Escape') return false;
      if (!multiline && event.key === 'Enter') { options.onSubmit?.(editor.snapshot().value); return true; }
      if ((event.ctrlKey || event.metaKey) && ['c', 'x', 'v'].includes(event.key.toLowerCase())) return false;
      if (options.readOnly && !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key) && !((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a')) return false;
      if ((event.ctrlKey || event.metaKey) && (event.key === 'Home' || event.key === 'End')) { const caret = event.key === 'Home' ? 0 : editor.snapshot().value.length; editor.setSelection(event.shiftKey ? editor.snapshot().anchor : caret, caret); notify(element); return true; }
      if (multiline && ['ArrowUp','ArrowDown','PageUp','PageDown'].includes(event.key)) {
        const state = editor.snapshot(), lines = uiEditLines(state.value, element.contentRect.width - gutter - 1, true);
        const index = Math.max(0, lines.findLastIndex(line => line.start <= state.focus)), column = caretAt(lines[index]!.text, state.focus - lines[index]!.start);
        const delta = (event.key.includes('Down') ? 1 : -1) * (event.key.startsWith('Page') ? Math.max(1, Math.floor(element.contentRect.height / 10)) : 1);
        const target = lines[Math.max(0, Math.min(lines.length - 1, index + delta))]!, caret = target.start + offsetAt(target.text, column);
        editor.setSelection(event.shiftKey ? state.anchor : caret, caret); notify(element); return true;
      }
      const handled = editor.handleKeyDown(event); notify(element); return handled || ['ArrowLeft','ArrowRight','Home','End','Backspace','Delete'].includes(event.key) || !event.ctrlKey && !event.metaKey && [...event.key].length === 1;
    },
    onText(text, element) { if (options.readOnly) return false; sync(element); const handled = editor.handleBeforeInput({ inputType: 'insertText', data: text }); notify(element); return handled; },
    onBeforeInput(event, element) { if (options.readOnly) return false; const handled = editor.handleBeforeInput(event); notify(element); return handled || /^(?:insert|delete)/u.test(event.inputType); },
    onComposition(type, data, element) { if (options.readOnly) return false; const handled = type === 'start' ? editor.handleCompositionStart({ data }) : type === 'update' ? editor.handleCompositionUpdate({ data }) : editor.handleCompositionEnd({ data }); notify(element); return handled; },
    onClipboard(type, data, element) {
      const state = editor.snapshot(), selected = state.value.slice(state.caretStart, state.caretEnd);
      if (type === 'paste' && !options.readOnly) editor.handlePaste(data);
      if (type === 'cut' && !options.readOnly) editor.handleBeforeInput({ inputType: 'deleteByCut' });
      notify(element); return type === 'paste' ? '' : selected;
    },
    onWheel(event, element) {
      if (!multiline) return false;
      const lines = uiEditLines(editor.snapshot().value, element.contentRect.width - gutter - 1, true);
      const max = Math.max(0, lines.length - Math.floor(element.contentRect.height / 10));
      const next = Math.max(0, Math.min(max, offsetY + Math.sign(event.deltaY) * 3));
      if (next === offsetY) return false; offsetY = next; element.invalidateRoot?.(false); return true;
    },
    paint(element, { context, art, now, reducedMotion }) {
      if (!art) return; sync(element);
      const onGlass = uiOnDeskGlass(element);
      if (onGlass) { if (!element.props['chromeless']) paintLookField(context, element.rect, { focused, off: options.readOnly }); }
      else if (element.props['quietField']) { const { x, y, width, height } = element.rect; if (focused) { context.fillStyle = '#fff6dd'; context.fillRect(x, y, width, height); } context.fillStyle = focused ? UI_GROUNDS.paper.accent : UI_GROUNDS.paper.line; for (let at = 0; at < width; at += focused ? width : 4) context.fillRect(x + at, y + height - .5, focused ? width : 2, .5); }
      else if (element.props['darkField']) { context.fillStyle = '#0d0b14'; context.fillRect(element.rect.x, element.rect.y, element.rect.width, element.rect.height); context.fillStyle = UI_GROUNDS.glass.line; context.fillRect(element.rect.x, element.rect.y + element.rect.height - 1, element.rect.width, 1); }
      else if (!element.props['chromeless']) paintUiSkin(context, art.skin.frame, 'thin', element.rect);
      const r = element.contentRect, state = editor.snapshot(), room = r.width - gutter - 1;
      const lines = uiEditLines(state.value || options.placeholder || '', room, multiline), rows = Math.max(1, Math.floor(r.height / 10));
      const caretLine = Math.max(0, lines.findLastIndex(line => line.start <= state.focus));
      if (focused && dragging) offsetY = Math.max(0, Math.min(offsetY, lines.length - rows));
      if (!multiline) offsetX = focused ? Math.max(0, Math.ceil(caretAt(state.value, state.focus) - room)) : 0;
      // The amber field carries its own ink whatever the window is made of; a field on glass writes light on dark.
      const glass = onGlass || element.props['darkField'] === true, ink = glass ? UI_GROUNDS.glass.text : '#3f2832', hint = glass ? UI_GROUNDS.glass.muted : '#6e3d2b';
      const lift = !multiline && !glass && (!element.props['chromeless'] || element.parent?.kind === 'input-field') ? LIP : 0;
      context.save(); context.beginPath(); context.rect(r.x, r.y - lift, r.width, r.height + lift); context.clip();
      for (let index = offsetY; index < Math.min(lines.length, offsetY + rows); index++) {
        const line = lines[index]!, left = r.x + gutter - offsetX, y = r.y + (multiline ? (index - offsetY) * 10 : Math.floor((r.height - 7) / 2) - lift);
        if (focused && state.caretEnd > line.start && state.caretStart < line.start + line.text.length) {
          const from = caretAt(line.text, state.caretStart - line.start), to = caretAt(line.text, state.caretEnd - line.start);
          context.fillStyle = UI_TONE_FILLS.info; context.fillRect(left + from, y - 1, to - from, 10);
        }
        if (gutter) drawPixelText(context, art.pixel, String(index + 1), r.x, y, { color: ink });
        drawPixelText(context, art.pixel, line.text, left, y, { color: state.value ? ink : hint });
        if (focused && caretLine === index && (reducedMotion || Math.floor(now / 530) % 2 === 0)) {
          context.fillStyle = ink; context.fillRect(Math.floor(left + caretAt(line.text, state.focus - line.start)), y - 1, 1, 9);
        }
      }
      context.restore();
    },
  });
  edit.setProps({ setValue: (value: string) => { editor.setValue(value); notify(edit); } }, false);
  const leading = options.search ? searchSign() : options.leading;
  if (!leading && !options.trailing && !options.clearable && !(multiline && options.resizable)) return edit;
  // Inline clear sits inside the field chrome and only appears once there is text to clear.
  const clear = uiGlyphButton({ glyph: 'glyph.cross.primary', chrome: 'none', hideWhenDisabled: true, label: `Clear ${options.label}`, onPress: () => { editor.setValue(''); notify(edit); } });
  const single = !multiline;
  if (single) edit.setProps({ chromeless: true }, false);
  // Single-line fields draw one shared chrome around the leading glyph, text and inline clear.
  const wrapper = new UiElement({ kind: 'input-field', style: { display: 'flex', direction: 'row', gap: 2, align: 'center', width: 'grow',
    ...(single ? { height: uiFixed(metrics.controlHeight), padding: { left: 4, right: 4 } } : {}), ...options.layout }, children: [
    ...(leading ? [leading] : []), edit.setStyle(single ? { padding: { left: 0, right: 0, top: 4, bottom: 4 } } : {}),
    ...(options.clearable ? [clear] : []),
    ...(options.trailing ? [options.trailing] : []),
  ], paint(element, { context, art }) {
    const empty = !editor.snapshot().value; if (clear.disabled !== empty) clear.setDisabled(empty);
    if (art && single && !art.missingArt) { if (uiOnDeskGlass(element)) paintLookField(context, element.rect); else paintUiSkin(context, art.skin.frame, 'thin', element.rect); }
  } });
  // The frame around the field can't hold the focus. Whoever asks it to take the focus means the field inside.
  wrapper.requestFocus = () => { edit.requestFocus(); return wrapper; };
  if (multiline && options.resizable) {
    let start: { y: number; height: number } | null = null;
    wrapper.append(new UiElement({ kind: 'textarea-resize', label: `Resize ${options.label}`, focusable: true, pointerMode: 'capture', style: { width: uiFixed(16), height: uiFixed(16) }, children: [uiIcon({ lucide: 'scale' })],
      onKey(event) { if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false; edit.setStyle({ height: uiFixed(Math.max(32, edit.rect.height + (event.key === 'ArrowDown' ? 10 : -10))) }); return true; },
      onPointer(event) { if (event.type === 'down') { start = { y: event.point.y, height: edit.rect.height }; event.capture(); return true; } if (event.type === 'move' && start) { edit.setStyle({ height: uiFixed(Math.max(32, start.height + event.point.y - start.y)) }); return true; } if (start && (event.type === 'up' || event.type === 'cancel')) { start = null; event.release(); return true; } return false; },
    }));
  }
  return wrapper;
}
export function uiInput(options: UiInputOptions): UiElement { return field(options, false); }
export function uiTextArea(options: UiTextAreaOptions): UiElement { return field(options, true); }
